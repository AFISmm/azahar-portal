// ============================================================================
// Gestión Contable → Comprobantes → PUBLICAR NOTAS CONTABLES EN ALEGRA.
// Toma una hoja importada (destino «Comprobantes contables»: fecha, número, cuenta, débito, crédito, NIT) y la publica en
// Alegra como comprobantes contables: cada comprobante de la hoja se parte en trozos cuadrados (Alegra no recibe miles de
// líneas de una vez) y se publica un trozo por llamada. Es el proceso de los scripts de contabilidad/04_SCRIPTS_MIGRACION
// (publicar_notas_ajuste_hojas.py), con sus reglas por diseño. Se enruta desde api/trazabilidad.ts:
//
//   GET  ?r=notas-plan&lote=&lineas=150        -> revisión de la hoja: cuentas, cuadre, terceros, trozos
//   GET  ?r=notas-estado&lote=                 -> avance de la publicación
//   GET  ?r=alegra-contactos-estado            -> cuántos terceros de Alegra están sincronizados
//   POST ?r=alegra-contactos-sincronizar {inicio}   (lee los contactos de Alegra de a páginas; reanudable)
//   POST ?r=notas-publicar {lote, fecha, marca, lineas, confirmo}   (UN comprobante por llamada)
//   POST ?r=notas-anular   {lote, confirmo}    (anula, nunca borra, lo publicado por el portal; uno por llamada)
//
// PERMISOS: módulo 'contable' con nivel 'editar'. Cada escritura queda en contable_alegra_auditoria.
// REGLAS: un comprobante por llamada (Alegra tarda 2–6 s por comprobante y Vercel Hobby corta a los 10 s); una sola
// publicación a la vez por hoja; cada trozo se reserva en la base ANTES de enviarlo (idempotente); nunca se borra.
// ============================================================================

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sql } from "./db.js";
import { HttpError, requireModulo } from "./auth.js";
import { PRESUPUESTO_MS, alegra, asegurarTablasAlegra, auditar, categorias, cuerpo, param, texto } from "./contableAlegra.js";
import { comprobantesDeLineas, r2, resolverCuentaNota, trozosCuadrados, type CategoriaArbol, type EntradaDiario, type LineaNota } from "./contableAlegraLogica.js";

type Ruta = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;

const LINEAS_POR_TROZO = 150;
const DECIMALES = 2;

// ---------------------------------------------------------------- base de datos

let tablasListas: Promise<void> | null = null;

function asegurarTablas(): Promise<void> {
  tablasListas ??= (async () => {
    await asegurarTablasAlegra();
    await sql`
      create table if not exists contable_alegra_contactos (
        nit text primary key,
        contacto_id text not null,
        nombre text,
        actualizado_en timestamptz not null default now()
      )`;
    await sql`
      create table if not exists contable_notas_cargas (
        lote text primary key,
        fecha text not null,
        marca text not null,
        lineas integer not null,
        total_trozos integer,
        bloqueado_hasta timestamptz,
        creado_por text,
        actualizado_en timestamptz not null default now()
      )`;
    await sql`
      create table if not exists contable_notas_trozos (
        lote text not null,
        num text not null,
        parte integer not null,
        de integer not null,
        estado text not null default 'enviando',
        diario_id text,
        lineas integer,
        sin_tercero integer not null default 0,
        mensaje text,
        creado_por text,
        creado_en timestamptz not null default now(),
        actualizado_en timestamptz not null default now(),
        primary key (lote, num, parte)
      )`;
  })().catch((e) => {
    tablasListas = null;
    throw e;
  });
  return tablasListas;
}

// ---------------------------------------------------------------- lectura de la hoja

interface Lote {
  id: string;
  nombre: string;
  mapeo: Record<string, string>;
}

const numero = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/[^0-9.,-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const soloDigitos = (s: unknown): string => String(s ?? "").replace(/\D/g, "");
const normalizarNumero = (v: unknown): string => {
  const t = String(v ?? "").trim();
  return /^\d+(\.0+)?$/.test(t) ? String(parseInt(t, 10)) : t || "1";
};

async function cargarLote(id: string): Promise<Lote> {
  const f = (await sql`select id, nombre_archivo, destino, mapeo from contable_importaciones where id = ${id} limit 1`).rows[0];
  if (!f) throw new HttpError(404, "No existe esa hoja importada.");
  if (f.destino !== "comprobante") throw new HttpError(400, "Esa importación no es de comprobantes contables.");
  const m = f.mapeo as Record<string, string>;
  const faltan = ["fecha", "cuenta", "debito", "credito"].filter((c) => !m[c]);
  if (faltan.length) throw new HttpError(400, `A la hoja le falta indicar la columna de: ${faltan.join(", ")}. Reimpórtala indicando esas columnas.`);
  return { id: f.id as string, nombre: f.nombre_archivo as string, mapeo: m };
}

/** Líneas de la hoja (todas, o solo las de un comprobante). Ignora las líneas en cero. */
async function leerLineas(lote: Lote, soloNumero?: string): Promise<{ lineas: LineaNota[]; fechas: Map<string, number> }> {
  const m = lote.mapeo;
  const col = m.numero ?? "";
  const filtro = soloNumero ?? "";
  // El número se normaliza igual que en JavaScript ('1.0' = '1'); con soloNumero solo se traen las filas de ese comprobante.
  const { rows } = await sql`select f from contable_importaciones i, jsonb_array_elements(i.filas) with ordinality as t(f, n)
    where i.id = ${lote.id} and (${filtro} = '' or regexp_replace(coalesce(nullif(trim(f ->> ${col}), ''), '1'), '\\.0+$', '') = ${filtro})
    order by n limit 60000`;
  const lineas: LineaNota[] = [];
  const fechas = new Map<string, number>();
  for (const r of rows) {
    const f = r.f as Record<string, string>;
    const debit = r2(numero(f[m.debito]));
    const credit = r2(numero(f[m.credito]));
    if (debit === 0 && credit === 0) continue;
    const num = m.numero ? normalizarNumero(f[m.numero]) : "1";
    const fecha = String(f[m.fecha] ?? "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) fechas.set(fecha, (fechas.get(fecha) ?? 0) + 1);
    lineas.push({ numero: num, codigo: String(f[m.cuenta] ?? "").trim(), nit: m.nit ? soloDigitos(f[m.nit]) : "", descripcion: String(m.descripcion ? (f[m.descripcion] ?? "") : "").trim(), debit, credit });
  }
  return { lineas, fechas };
}

function aEntradas(lineas: LineaNota[], cats: CategoriaArbol[]): { entradas: EntradaDiario[]; problemas: Map<string, { error: string; n: number }>; avisos: Set<string> } {
  const problemas = new Map<string, { error: string; n: number }>();
  const avisos = new Set<string>();
  const entradas: EntradaDiario[] = [];
  const cache = new Map<string, ReturnType<typeof resolverCuentaNota>>();
  for (const l of lineas) {
    let r = cache.get(l.codigo);
    if (!r) {
      r = resolverCuentaNota(l.codigo, cats);
      cache.set(l.codigo, r);
    }
    if (!r.id) {
      const p = problemas.get(l.codigo) ?? { error: r.error ?? "sin cuenta", n: 0 };
      p.n++;
      problemas.set(l.codigo, p);
      continue;
    }
    if (r.aviso) avisos.add(r.aviso);
    entradas.push({ id: r.id, debit: l.debit, credit: l.credit, nit: l.nit });
  }
  return { entradas, problemas, avisos };
}

// ---------------------------------------------------------------- terceros de Alegra

const contactosEstado: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const r = (await sql`select count(*)::int as n, max(actualizado_en) as ultima from contable_alegra_contactos`).rows[0];
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({ ok: true, sincronizados: Number(r.n), ultima: r.ultima });
};

/** Lee los contactos de Alegra de a páginas de 30 y guarda NIT → id. Reanudable con `inicio`. */
const contactosSincronizar: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  let inicio = Math.max(0, Math.floor(Number(b.inicio) || 0));
  const t0 = Date.now();
  let leidos = 0;
  let fin = false;
  while (Date.now() - t0 < PRESUPUESTO_MS - 2500) {
    const r = await alegra<{ id: string; identification?: string | null; name?: string }[]>("GET", `/contacts?start=${inicio}&limit=30`);
    if (r.status !== 200 || !Array.isArray(r.datos)) throw new HttpError(502, `Alegra no entregó los contactos (${r.status}).`);
    if (r.datos.length === 0) {
      fin = true;
      break;
    }
    const unicos = new Map<string, { n: string; i: string; m: string }>(); // dos contactos con el mismo NIT en una página romperían el insert
    for (const c of r.datos) {
      const n = soloDigitos(c.identification);
      if (n && !unicos.has(n)) unicos.set(n, { n, i: String(c.id), m: String(c.name ?? "").slice(0, 200) });
    }
    const filas = [...unicos.values()];
    if (filas.length) {
      await sql`insert into contable_alegra_contactos (nit, contacto_id, nombre, actualizado_en)
                select x ->> 'n', x ->> 'i', x ->> 'm', now() from jsonb_array_elements(${JSON.stringify(filas)}::jsonb) x
                on conflict (nit) do update set contacto_id = excluded.contacto_id, nombre = excluded.nombre, actualizado_en = now()`;
    }
    leidos += r.datos.length;
    inicio += r.datos.length;
    if (r.datos.length < 30) {
      fin = true;
      break;
    }
  }
  const total = Number((await sql`select count(*)::int as n from contable_alegra_contactos`).rows[0].n);
  return res.status(200).json({ ok: true, siguiente: inicio, leidos, fin, sincronizados: total });
};

// ---------------------------------------------------------------- consultas

interface PlanNota {
  numero: string;
  lineas: number;
  debitos: number;
  creditos: number;
  cuadra: boolean;
  trozos: number;
}

async function construirPlan(lote: Lote, lineasPorTrozo: number) {
  const [{ lineas, fechas }, cats] = await Promise.all([leerLineas(lote), categorias()]);
  const catsArbol = cats as CategoriaArbol[];
  const comps = comprobantesDeLineas(lineas, DECIMALES);
  const problemas = new Map<string, { error: string; n: number }>();
  const avisos = new Set<string>();
  const nits = new Set<string>();
  const planes: PlanNota[] = [];
  let totalTrozos = 0;
  for (const c of comps) {
    const a = aEntradas(c.lineas, catsArbol);
    for (const [k, v] of a.problemas) {
      const p = problemas.get(k) ?? { error: v.error, n: 0 };
      p.n += v.n;
      problemas.set(k, p);
    }
    for (const x of a.avisos) avisos.add(x);
    for (const l of c.lineas) if (l.nit) nits.add(l.nit);
    let trozos = 0;
    let cuadra = c.cuadra;
    if (a.problemas.size === 0 && c.cuadra) {
      try {
        trozos = trozosCuadrados(a.entradas, lineasPorTrozo, DECIMALES).length;
      } catch {
        cuadra = false; // no se pudo partir en trozos que cuadren
      }
    }
    totalTrozos += trozos;
    planes.push({ numero: c.numero, lineas: c.lineas.length, debitos: c.debitos, creditos: c.creditos, cuadra, trozos });
  }
  const fechaFrecuente = [...fechas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { lineas, comps: planes, problemas, avisos, nits, totalTrozos, fechaFrecuente, fechasDistintas: fechas.size };
}

const plan: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const lote = await cargarLote(texto(param(req, "lote"), 80));
  const lineasPorTrozo = Math.min(400, Math.max(20, Math.round(Number(param(req, "lineas"))) || LINEAS_POR_TROZO));
  const p = await construirPlan(lote, lineasPorTrozo);
  const alertas: { nivel: "roja" | "amarilla"; codigo: string; mensaje: string }[] = [];
  const roja = (codigo: string, mensaje: string) => alertas.push({ nivel: "roja", codigo, mensaje });
  const amarilla = (codigo: string, mensaje: string) => alertas.push({ nivel: "amarilla", codigo, mensaje });

  if (p.lineas.length === 0) roja("sin-lineas", "La hoja no tiene líneas con valor.");
  const descuadrados = p.comps.filter((c) => !c.cuadra);
  if (descuadrados.length) roja("descuadre", `${descuadrados.length} comprobante(s) no cuadran (débitos distintos de créditos): ${descuadrados.slice(0, 5).map((c) => `${c.numero} (dif ${r2(c.debitos - c.creditos)})`).join(", ")}.`);
  if (p.problemas.size) roja("cuentas", `Cuentas que no se pueden usar en Alegra: ${[...p.problemas.entries()].slice(0, 10).map(([k, v]) => `${k} (${v.error}, ${v.n} líneas)`).join("; ")}.`);
  for (const a of p.avisos) amarilla("cuenta-repetida", a);

  // terceros: con la lista sincronizada de Alegra
  const sincronizados = Number((await sql`select count(*)::int as n from contable_alegra_contactos`).rows[0].n);
  let sinContacto = 0;
  const ejemplos: string[] = [];
  if (p.nits.size) {
    const lista = [...p.nits];
    const hallados = new Set<string>();
    for (let i = 0; i < lista.length; i += 2000) {
      const r = await sql`select nit from contable_alegra_contactos where nit in (select jsonb_array_elements_text(${JSON.stringify(lista.slice(i, i + 2000))}::jsonb))`;
      for (const x of r.rows) hallados.add(x.nit as string);
    }
    for (const n of lista) if (!hallados.has(n)) {
      sinContacto++;
      if (ejemplos.length < 6) ejemplos.push(n);
    }
    if (sincronizados === 0) roja("terceros-sin-sincronizar", "La hoja trae NIT y todavía no se han sincronizado los terceros de Alegra. Sincronízalos primero; si no, las líneas saldrían sin tercero.");
    else if (sinContacto) amarilla("nit-sin-contacto", `${sinContacto} NIT de la hoja no existen como contacto en Alegra (ej. ${ejemplos.join(", ")}): esas líneas se publican sin tercero.`);
  }
  if (p.fechasDistintas > 1) amarilla("fechas-distintas", `La hoja trae ${p.fechasDistintas} fechas distintas; todo se publica con la fecha que elijas abajo.`);
  amarilla("periodo", "Si el período de la fecha está cerrado en Alegra, Alegra rechaza el comprobante (hay que reabrirlo en Alegra antes).");
  amarilla("sin-detector", "El portal no puede ver comprobantes publicados antes por otros medios. Si esta hoja ya se publicó con scripts, NO la publiques otra vez.");

  const carga = (await sql`select fecha, marca, lineas, total_trozos from contable_notas_cargas where lote = ${lote.id}`).rows[0];
  const hechos = Number((await sql`select count(*)::int as n from contable_notas_trozos where lote = ${lote.id} and estado = 'creado'`).rows[0].n);
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    hoja: { id: lote.id, nombre: lote.nombre },
    resumen: {
      lineas: p.lineas.length,
      comprobantes: p.comps.length,
      debitos: r2(p.comps.reduce((s, c) => s + c.debitos, 0)),
      creditos: r2(p.comps.reduce((s, c) => s + c.creditos, 0)),
      nitDistintos: p.nits.size,
      nitSinContacto: sinContacto,
      trozos: p.totalTrozos,
      trozosCreados: hechos,
      fechaSugerida: p.fechaFrecuente,
      lineasPorTrozo,
      carga: carga ? { fecha: carga.fecha, marca: carga.marca, lineas: carga.lineas } : null,
    },
    comprobantes: p.comps.slice(0, 200),
    alertas,
    bloqueado: alertas.some((a) => a.nivel === "roja"),
  });
};

const estado: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const lote = texto(param(req, "lote"), 80);
  const carga = (await sql`select fecha, marca, lineas, total_trozos from contable_notas_cargas where lote = ${lote}`).rows[0];
  const filas = (await sql`select num, count(*) filter (where estado = 'creado')::int as creados, max(de)::int as de, sum(lineas) filter (where estado = 'creado')::int as lineas
                           from contable_notas_trozos where lote = ${lote} group by num order by min(creado_en)`).rows;
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    carga: carga ? { fecha: carga.fecha, marca: carga.marca, lineas: carga.lineas, totalTrozos: carga.total_trozos } : null,
    comprobantes: filas.map((f) => ({ numero: f.num, creados: f.creados, de: f.de, lineas: f.lineas ?? 0 })),
  });
};

// ---------------------------------------------------------------- escrituras

/** Busca un comprobante reciente con la marca (para saber si Alegra sí lo creó aunque no llegó la respuesta). */
async function buscarDiarioPorMarca(marca: string): Promise<string | null> {
  for (let inicio = 0; inicio <= 90; inicio += 30) {
    const r = await alegra<{ id: string; observations?: string; status?: string }[]>("GET", `/journals?start=${inicio}&limit=30&order_direction=DESC`);
    if (!Array.isArray(r.datos) || r.datos.length === 0) return null;
    const hallado = r.datos.find((j) => j.status !== "void" && (j.observations ?? "").includes(`${marca} - `)); // uno anulado con la misma marca NO cuenta
    if (hallado) return String(hallado.id);
  }
  return null;
}

const publicar: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  if (b.confirmo !== true) throw new HttpError(400, "Falta la confirmación de la persona que publica en Alegra.");
  const lote = await cargarLote(texto(b.lote, 80));
  const fecha = texto(b.fecha, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new HttpError(400, "Elige la fecha de los comprobantes (aaaa-mm-dd).");
  const marca0 = texto(b.marca, 60).replace(/[^\w .-]/g, "");
  if (marca0.length < 3) throw new HttpError(400, "Escribe una marca para reconocer estos comprobantes en Alegra (por ejemplo NOTA-AJUSTE-2025).");
  const lineasPorTrozo = Math.min(400, Math.max(20, Math.round(Number(b.lineas)) || LINEAS_POR_TROZO));
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;
  const inicio = Date.now();

  await sql`insert into contable_notas_cargas (lote, fecha, marca, lineas, creado_por) values (${lote.id}, ${fecha}, ${marca0}, ${lineasPorTrozo}, ${empleadoId}) on conflict (lote) do nothing`;
  const carga = (await sql`select fecha, marca, lineas, total_trozos from contable_notas_cargas where lote = ${lote.id}`).rows[0];
  if (carga.fecha !== fecha || carga.marca !== marca0 || Number(carga.lineas) !== lineasPorTrozo) {
    const ya = Number((await sql`select count(*)::int as n from contable_notas_trozos where lote = ${lote.id} and estado <> 'anulado'`).rows[0].n);
    if (ya > 0) throw new HttpError(409, `Esta hoja ya se empezó a publicar con fecha ${carga.fecha}, marca «${carga.marca}» y ${carga.lineas} líneas por trozo; no se puede cambiar a la mitad.`);
    await sql`update contable_notas_cargas set fecha = ${fecha}, marca = ${marca0}, lineas = ${lineasPorTrozo} where lote = ${lote.id}`;
  }
  const tomado = (await sql`update contable_notas_cargas set bloqueado_hasta = now() + interval '40 seconds'
                            where lote = ${lote.id} and (bloqueado_hasta is null or bloqueado_hasta < now()) returning lote`).rows;
  if (tomado.length === 0) throw new HttpError(409, "Otra publicación de esta hoja está en curso. Espera unos segundos.");
  try {
    const cats = (await categorias()) as CategoriaArbol[];
    // total de trozos de la hoja (se calcula una vez)
    let total = carga.total_trozos === null ? null : Number(carga.total_trozos);
    if (total === null) {
      const p = await construirPlan(lote, lineasPorTrozo);
      if (p.problemas.size || p.comps.some((c) => !c.cuadra)) throw new HttpError(409, "La hoja tiene cuentas inválidas o comprobantes descuadrados. Revísala antes de publicar.");
      total = p.totalTrozos;
      await sql`update contable_notas_cargas set total_trozos = ${total} where lote = ${lote.id}`;
    }

    // siguiente comprobante con trozos pendientes
    const { rows: numeros } = await sql`select num, min(n) as n from (
        select regexp_replace(coalesce(nullif(trim(f ->> ${lote.mapeo.numero ?? ""}), ''), '1'), '\\.0+$', '') as num, n from contable_importaciones i, jsonb_array_elements(i.filas) with ordinality as t(f, n) where i.id = ${lote.id}) q
      group by num`;
    const orden = numeros.map((r) => ({ num: String(r.num), n: Number(r.n) })).sort((a, b) => a.n - b.n).map((x) => x.num);
    const completos = new Set(
      (await sql`select num from contable_notas_trozos where lote = ${lote.id} group by num having count(*) filter (where estado = 'creado') = max(de)`).rows.map((r) => r.num as string),
    );
    const pendientes = orden.filter((n) => !completos.has(n));
    const creados = Number((await sql`select count(*)::int as n from contable_notas_trozos where lote = ${lote.id} and estado = 'creado'`).rows[0].n);
    if (pendientes.length === 0) return res.status(200).json({ ok: true, completo: true, creados, total, errores: [] });

    let num = "";
    let lineas: LineaNota[] = [];
    for (const candidato of pendientes) {
      const l = (await leerLineas(lote, candidato)).lineas;
      if (l.length > 0) {
        // un número que solo tiene líneas en cero (o filas en blanco) no genera comprobante: se omite
        num = candidato;
        lineas = l;
        break;
      }
    }
    if (!num) return res.status(200).json({ ok: true, completo: true, creados, total, errores: [] });
    const { entradas, problemas } = aEntradas(lineas, cats);
    if (problemas.size) throw new HttpError(409, `El comprobante ${num} tiene cuentas inválidas.`);
    const trozos = trozosCuadrados(entradas, lineasPorTrozo, DECIMALES);
    if (trozos.length === 0) throw new HttpError(409, `El comprobante ${num} no tiene líneas utilizables.`);
    const hechos = new Map((await sql`select parte, estado, actualizado_en from contable_notas_trozos where lote = ${lote.id} and num = ${num}`).rows.map((r) => [Number(r.parte), r]));
    const parte = trozos.findIndex((_, i) => hechos.get(i + 1)?.estado !== "creado") + 1;
    const trozo = trozos[parte - 1];
    const marca = `${marca0} comp ${num} parte ${parte} de ${trozos.length}`;

    // reserva del trozo: dos peticiones nunca publican el mismo
    const previo = hechos.get(parte);
    const reservado = (
      await sql`insert into contable_notas_trozos (lote, num, parte, de, lineas, creado_por) values (${lote.id}, ${num}, ${parte}, ${trozos.length}, ${trozo.length}, ${empleadoId})
                on conflict (lote, num, parte) do nothing returning parte`
    ).rows.length > 0;
    if (!reservado) {
      const reciente = previo && Date.now() - new Date(previo.actualizado_en as string).getTime() < 120_000;
      if (previo?.estado === "enviando" && reciente) throw new HttpError(409, "Ese comprobante se está enviando en este momento.");
      const existente = await buscarDiarioPorMarca(marca); // quedó a medias: ¿Alegra sí lo creó?
      if (existente) {
        await sql`update contable_notas_trozos set estado = 'creado', diario_id = ${existente}, mensaje = null, actualizado_en = now() where lote = ${lote.id} and num = ${num} and parte = ${parte}`;
        return res.status(200).json({ ok: true, completo: false, creados: creados + 1, total, comprobante: num, parte, de: trozos.length, recuperado: true, errores: [] });
      }
      await sql`update contable_notas_trozos set estado = 'enviando', de = ${trozos.length}, lineas = ${trozo.length}, mensaje = null, actualizado_en = now() where lote = ${lote.id} and num = ${num} and parte = ${parte}`;
    }

    // terceros: solo los NIT de este trozo
    const nits = [...new Set(trozo.map((e) => e.nit).filter(Boolean))];
    const ids = new Map<string, string>();
    if (nits.length) for (const r of (await sql`select nit, contacto_id from contable_alegra_contactos where nit in (select jsonb_array_elements_text(${JSON.stringify(nits)}::jsonb))`).rows) ids.set(r.nit as string, r.contacto_id as string);
    let sinTercero = 0;
    const entries = trozo.map((e) => {
      const x: Record<string, unknown> = { id: e.id, debit: e.debit, credit: e.credit };
      if (e.nit) {
        const c = ids.get(e.nit);
        if (c) x.client = { id: c };
        else sinTercero++;
      }
      return x;
    });
    const desc = lineas.find((l) => l.descripcion)?.descripcion ?? "Nota contable";
    const r = await alegra<{ id?: string }>("POST", "/journals", { date: fecha, observations: `${marca} - ${desc.slice(0, 120)} - cargado desde el portal`, entries }, 9000);
    let diarioId: string | null = r.status === 200 || r.status === 201 ? (String(r.datos?.id ?? "") || null) : null;
    if (!diarioId && (r.status === 0 || r.status >= 500)) diarioId = await buscarDiarioPorMarca(marca); // respuesta dudosa
    if (!diarioId) {
      const dudoso = r.status === 0 || r.status >= 500;
      const msg = dudoso
        ? "Alegra tardó o no respondió y no se pudo confirmar si creó el comprobante. Antes de reintentar, el portal volverá a buscarlo en Alegra."
        : r.texto.includes("LED2058")
          ? "Alegra rechazó el comprobante porque el período de esa fecha está cerrado. Reábrelo en Alegra y vuelve a intentar."
          : `Alegra respondió ${r.status}: ${r.texto.slice(0, 200)}`;
      await sql`update contable_notas_trozos set estado = ${dudoso ? "dudoso" : "error"}, mensaje = ${msg}, actualizado_en = now() where lote = ${lote.id} and num = ${num} and parte = ${parte}`;
      await auditar(quien, "notas-publicar-error", lote.id, num, { parte, mensaje: msg });
      return res.status(200).json({ ok: true, completo: false, creados, total, comprobante: num, parte, de: trozos.length, errores: [{ clave: `${num}-${parte}`, mensaje: msg }], espera: dudoso });
    }
    await sql`update contable_notas_trozos set estado = 'creado', diario_id = ${diarioId}, sin_tercero = ${sinTercero}, mensaje = null, actualizado_en = now() where lote = ${lote.id} and num = ${num} and parte = ${parte}`;
    await auditar(quien, "notas-publicar", lote.id, num, { parte, de: trozos.length, lineas: trozo.length, diarioId, sinTercero, fecha, marca: marca0, demoraMs: Date.now() - inicio });
    const sinTerceroTotal = Number((await sql`select coalesce(sum(sin_tercero), 0)::int as n from contable_notas_trozos where lote = ${lote.id}`).rows[0].n);
    return res.status(200).json({ ok: true, completo: creados + 1 >= total, creados: creados + 1, total, comprobante: num, parte, de: trozos.length, sinTercero: sinTerceroTotal, errores: [] });
  } finally {
    await sql`update contable_notas_cargas set bloqueado_hasta = now() where lote = ${lote.id}`;
  }
};

/** Anula (nunca borra) un comprobante publicado por el portal. Uno por llamada: Alegra tarda varios segundos en anular. */
const anular: Ruta = async (req, res) => {
  const { empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  if (b.confirmo !== true) throw new HttpError(400, "Falta la confirmación de la persona que anula.");
  const lote = texto(b.lote, 80);
  const quien = (empleado as { nombre?: string }).nombre ?? "usuario del portal";
  const p = (await sql`select num, parte, diario_id from contable_notas_trozos where lote = ${lote} and estado = 'creado' and diario_id is not null order by creado_en limit 1`).rows[0];
  if (!p) return res.status(200).json({ ok: true, anulados: 0, quedan: 0, errores: [] });
  const r = await alegra("PUT", `/journals/${p.diario_id}`, { status: "void" }, 9000);
  const errores: { clave: string; mensaje: string }[] = [];
  let anulados = 0;
  if (r.status === 200 || r.status === 201) {
    await sql`update contable_notas_trozos set estado = 'anulado', actualizado_en = now() where lote = ${lote} and num = ${p.num} and parte = ${p.parte}`;
    anulados = 1;
    await auditar(quien, "notas-anular", lote, String(p.num), { parte: p.parte, diarioId: p.diario_id });
  } else {
    errores.push({ clave: `${p.num}-${p.parte}`, mensaje: `Alegra respondió ${r.status} al anular el comprobante ${p.diario_id}: ${r.texto.slice(0, 150)}` });
  }
  const quedan = Number((await sql`select count(*)::int as n from contable_notas_trozos where lote = ${lote} and estado = 'creado'`).rows[0].n);
  if (anulados && quedan === 0) await sql`delete from contable_notas_cargas where lote = ${lote}`; // se puede volver a publicar la hoja desde cero
  return res.status(200).json({ ok: true, anulados, quedan, errores });
};

export const NOTAS_GET: Record<string, Ruta> = {
  "notas-plan": plan,
  "notas-estado": estado,
  "alegra-contactos-estado": contactosEstado,
};

export const NOTAS_POST: Record<string, Ruta> = {
  "notas-publicar": publicar,
  "notas-anular": anular,
  "alegra-contactos-sincronizar": contactosSincronizar,
};
