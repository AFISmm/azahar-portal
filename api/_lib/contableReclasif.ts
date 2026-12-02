// ============================================================================
// Gestión Contable → Comprobantes → RECLASIFICAR FACTURAS DE VENTA SINCRONIZADAS (proceso mensual).
// Alegra asienta cada factura de venta con cuentas genéricas (ingreso «Datos iniciales DIAN», INC, IVA, Clientes). El libro por
// factura de la contadora trae las cuentas correctas. Para cada factura SINCRONIZADA (ya existe y está sellada) se publica UN
// comprobante que revierte el asiento automático y pone el del libro. No toca la factura. Es el proceso de los scripts
// reclasificar_sincronizadas_por_factura.py y reclasificar_por_lotes.py, hacia adelante: abr–17 sep 2026 ya se hizo con scripts.
// Se enruta desde api/trazabilidad.ts:
//
//   GET  ?r=reclasif-dias&lote=                  -> días de la hoja importada y su avance
//   GET  ?r=reclasif-estado&lote=&dia=           -> avance, totales, problemas y alertas del día
//   POST ?r=reclasif-preparar {lote, dia, max}   -> lee las facturas en Alegra y arma los comprobantes (NO escribe en Alegra)
//   POST ?r=reclasif-publicar {lote, dia, confirmo}   -> publica UNA factura (se puede llamar en paralelo)
//   POST ?r=reclasif-verificar {lote, dia}       -> relee en Alegra lo publicado (estado, fecha, cuadre, marca)
//   POST ?r=reclasif-anular   {lote, dia, confirmo}   -> anula (nunca borra) uno de los comprobantes publicados por el portal
//
// La hoja se importa en «Comprobantes importados» con el destino «Comprobantes contables»: número = número de la factura,
// fecha, cuenta, débito, crédito, NIT y (opcional) descripción y tercero. PERMISOS: módulo 'contable' con nivel 'editar'.
// REGLAS: preparar solo lee; publicar exige el día completo y sin problemas, reserva cada factura antes de enviarla (idempotente,
// seguro con envíos en paralelo) y nunca anula nada que no haya creado el portal. Los diarios R/D viejos NO se tocan.
// ============================================================================

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sql } from "./db.js";
import { HttpError, requireModulo } from "./auth.js";
import { PRESUPUESTO_MS, alegra, asegurarTablasAlegra, auditar, categorias, cuerpo, param, texto } from "./contableAlegra.js";
import {
  CUENTAS_AUTOMATICAS, analizarFacturaAlegra, cuerpoReclasificacion, r2, resolverCuentaNota, sedeDeFactura,
  type CategoriaArbol, type EntradaReclasificacion, type FacturaAlegra, type LineaLibro,
} from "./contableAlegraLogica.js";

type Ruta = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;

/** Hasta esta fecha (inclusive) la reclasificación ya se hizo con scripts: el portal no la repite (corte de la contadora: 17-sep-2026). */
const CORTE_SCRIPTS = "2026-09-17";
const LOTE_PREPARAR = 6;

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
      create table if not exists contable_reclasif_facturas (
        lote text not null,
        doc text not null,
        fecha text not null,
        estado text not null default 'preparada',
        factura jsonb,
        entradas jsonb,
        observaciones text,
        sin_tercero integer not null default 0,
        diario_id text,
        verificado boolean not null default false,
        mensaje text,
        creado_por text,
        creado_en timestamptz not null default now(),
        actualizado_en timestamptz not null default now(),
        primary key (lote, doc)
      )`;
    await sql`create index if not exists contable_reclasif_facturas_dia_idx on contable_reclasif_facturas (lote, fecha, estado)`;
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

async function cargarLote(id: string): Promise<Lote> {
  const f = (await sql`select id, nombre_archivo, destino, mapeo from contable_importaciones where id = ${id} limit 1`).rows[0];
  if (!f) throw new HttpError(404, "No existe esa hoja importada.");
  if (f.destino !== "comprobante") throw new HttpError(400, "Esa importación no es de comprobantes contables.");
  const m = f.mapeo as Record<string, string>;
  const faltan = ["fecha", "numero", "cuenta", "debito", "credito"].filter((c) => !m[c]);
  if (faltan.length) throw new HttpError(400, `A la hoja le falta indicar la columna de: ${faltan.join(", ")}. Reimpórtala indicando esas columnas (el número es el de la factura).`);
  return { id: f.id as string, nombre: f.nombre_archivo as string, mapeo: m };
}

const validarDia = (dia: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new HttpError(400, "Elige el día (aaaa-mm-dd).");
  if (dia <= CORTE_SCRIPTS) throw new HttpError(409, `Hasta el ${CORTE_SCRIPTS} la reclasificación ya se hizo con scripts: el portal no la repite para no duplicarla.`);
  return dia;
};

/** Facturas (número) de un día, en el orden de la hoja. */
async function docsDelDia(lote: Lote, dia: string): Promise<string[]> {
  const m = lote.mapeo;
  const { rows } = await sql`select trim(f ->> ${m.numero}) as doc, min(n) as n from contable_importaciones i, jsonb_array_elements(i.filas) with ordinality as t(f, n)
    where i.id = ${lote.id} and substr(coalesce(f ->> ${m.fecha}, ''), 1, 10) = ${dia} and coalesce(trim(f ->> ${m.numero}), '') <> '' group by 1 order by 2`;
  return rows.map((r) => String(r.doc));
}

/** Líneas del libro de varias facturas de un día. */
async function lineasDeDocs(lote: Lote, dia: string, docs: string[]): Promise<Map<string, LineaLibro[]>> {
  const m = lote.mapeo;
  const { rows } = await sql`select f from contable_importaciones i, jsonb_array_elements(i.filas) with ordinality as t(f, n)
    where i.id = ${lote.id} and substr(coalesce(f ->> ${m.fecha}, ''), 1, 10) = ${dia}
      and trim(f ->> ${m.numero}) in (select jsonb_array_elements_text(${JSON.stringify(docs)}::jsonb)) order by n`;
  const salida = new Map<string, LineaLibro[]>();
  for (const r of rows) {
    const f = r.f as Record<string, string>;
    const de = numero(f[m.debito]);
    const cr = numero(f[m.credito]);
    if (de === 0 && cr === 0) continue;
    const doc = String(f[m.numero]).trim();
    const linea: LineaLibro = [String(f[m.cuenta] ?? "").trim(), String(m.descripcion ? (f[m.descripcion] ?? "") : ""), m.nit ? soloDigitos(f[m.nit]) : "", String(m.tercero ? (f[m.tercero] ?? "") : ""), de, cr];
    salida.set(doc, [...(salida.get(doc) ?? []), linea]);
  }
  return salida;
}

// ---------------------------------------------------------------- consultas

const dias: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const lote = await cargarLote(texto(param(req, "lote"), 80));
  const m = lote.mapeo;
  const { rows } = await sql`select substr(coalesce(f ->> ${m.fecha}, ''), 1, 10) as dia, count(distinct trim(f ->> ${m.numero}))::int as facturas
    from contable_importaciones i, jsonb_array_elements(i.filas) f where i.id = ${lote.id} group by 1 order by 1`;
  const avance = (await sql`select fecha, count(*)::int as preparadas, count(*) filter (where estado = 'creado')::int as creadas from contable_reclasif_facturas where lote = ${lote.id} group by fecha`).rows;
  const porDia = new Map(avance.map((a) => [a.fecha as string, a]));
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    corte: CORTE_SCRIPTS,
    dias: rows.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.dia as string)).map((r) => ({ dia: r.dia, facturas: r.facturas, preparadas: porDia.get(r.dia as string)?.preparadas ?? 0, publicadas: porDia.get(r.dia as string)?.creadas ?? 0, yaConScripts: (r.dia as string) <= CORTE_SCRIPTS })),
  });
};

const estado: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const lote = await cargarLote(texto(param(req, "lote"), 80));
  const dia = texto(param(req, "dia"), 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new HttpError(400, "Elige el día (aaaa-mm-dd).");
  const docs = await docsDelDia(lote, dia);
  const cuenta = (await sql`select estado, count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} group by estado`).rows;
  const por = Object.fromEntries(cuenta.map((c) => [c.estado as string, Number(c.n)]));
  const total = docs.length;
  const registradas = Object.values(por).reduce((s, n) => s + n, 0);
  const t = (await sql`select coalesce(sum((factura ->> 'total')::numeric), 0) as total, coalesce(sum((factura ->> 'base')::numeric), 0) as base,
                       coalesce(sum((factura ->> 'inc')::numeric), 0) as inc, coalesce(sum((factura ->> 'iva')::numeric + (factura ->> 'iva19')::numeric), 0) as iva,
                       coalesce(sum(sin_tercero), 0)::int as sin_tercero,
                       count(*) filter (where coalesce(factura ->> 'sello', '') <> 'STAMPED_AND_ACCEPTED')::int as sin_sello
                       from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado <> 'problema'`).rows[0];
  const problemas = (await sql`select doc, mensaje from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado in ('problema', 'error', 'dudoso') order by doc limit 30`).rows;
  const sincronizados = Number((await sql`select count(*)::int as n from contable_alegra_contactos`).rows[0].n);
  const sinCentro = new Set(docs.filter((d) => sedeDeFactura(d).centroCosto === null).map((d) => d.replace(/\d+$/, "")));

  const alertas: { nivel: "roja" | "amarilla"; codigo: string; mensaje: string }[] = [];
  const roja = (codigo: string, mensaje: string) => alertas.push({ nivel: "roja", codigo, mensaje });
  const amarilla = (codigo: string, mensaje: string) => alertas.push({ nivel: "amarilla", codigo, mensaje });
  if (dia <= CORTE_SCRIPTS) roja("ya-con-scripts", `Hasta el ${CORTE_SCRIPTS} la reclasificación ya se hizo con scripts: no se repite.`);
  if (total === 0) roja("sin-facturas", "La hoja no tiene facturas ese día.");
  if (sincronizados === 0) roja("terceros-sin-sincronizar", "Sincroniza primero los terceros de Alegra (pestaña «Publicar nota en Alegra»): sin ellos las líneas saldrían sin tercero.");
  if (por.problema) roja("problemas", `${por.problema} factura(s) con problema (no existen en Alegra, tienen un impuesto raro o el libro no cuadra). Corrígelas antes de publicar.`);
  if (registradas < total) amarilla("faltan-por-preparar", `Faltan ${total - registradas} de ${total} facturas por leer en Alegra.`);
  if (Number(t.sin_sello)) amarilla("sin-sello", `${t.sin_sello} factura(s) no tienen el sello DIAN aceptado.`);
  if (Number(t.sin_tercero)) amarilla("nit-sin-contacto", `${t.sin_tercero} línea(s) del libro tienen un NIT que no existe como contacto en Alegra: se publican sin tercero.`);
  if (sinCentro.size) amarilla("sin-centro-costo", `Prefijos sin sede ni centro de costo conocido: ${[...sinCentro].join(", ")}. Esas facturas se publican sin centro de costo.`);
  amarilla("sin-detector", "El portal no puede ver reclasificaciones hechas antes por otros medios. Si estas facturas ya se reclasificaron con scripts, NO las publiques otra vez.");
  amarilla("cuentas-automaticas", `Se asume que el asiento automático de Alegra usa las cuentas ${Object.values(CUENTAS_AUTOMATICAS).join(", ")} (ingreso genérico, INC, IVA, Clientes). Si cambió, la reversa quedaría mal.`);

  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    dia,
    facturas: total,
    porEstado: por,
    preparadas: registradas,
    completo: registradas >= total && total > 0,
    totales: { total: Number(t.total), base: Number(t.base), inc: Number(t.inc), iva: Number(t.iva) },
    problemas: problemas.map((p) => ({ doc: p.doc, mensaje: p.mensaje })),
    alertas,
    bloqueado: alertas.some((a) => a.nivel === "roja"),
  });
};

// ---------------------------------------------------------------- escrituras

/** Lee en Alegra las facturas pendientes del día y arma sus comprobantes. NO escribe en Alegra. */
const preparar: Ruta = async (req, res) => {
  const { empleadoId } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  const lote = await cargarLote(texto(b.lote, 80));
  const dia = validarDia(texto(b.dia, 10));
  const max = Math.min(10, Math.max(1, Math.round(Number(b.max)) || LOTE_PREPARAR));

  const docs = await docsDelDia(lote, dia);
  const reintentar = b.reintentar === true; // por defecto las facturas con problema no se vuelven a leer en cada llamada
  const hechas = new Set((await sql`select doc from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and (${reintentar} = false or estado <> 'problema')`).rows.map((r) => String(r.doc)));
  const pendientes = docs.filter((d) => !hechas.has(d)).slice(0, max);
  if (pendientes.length === 0) return res.status(200).json({ ok: true, preparadas: docs.length, total: docs.length, fin: true });

  const cats = (await categorias()) as CategoriaArbol[];
  const libros = await lineasDeDocs(lote, dia, pendientes);
  const nits = new Set<string>();
  for (const ls of libros.values()) for (const l of ls) if (l[2]) nits.add(l[2]);
  const contactos = new Map<string, string>();
  if (nits.size) for (const r of (await sql`select nit, contacto_id from contable_alegra_contactos where nit in (select jsonb_array_elements_text(${JSON.stringify([...nits])}::jsonb))`).rows) contactos.set(r.nit as string, r.contacto_id as string);
  const cacheCuentas = new Map<string, string | null>();
  const ctx = {
    cuentaPorCodigo: (c: string) => {
      if (!cacheCuentas.has(c)) cacheCuentas.set(c, resolverCuentaNota(c, cats).id);
      return cacheCuentas.get(c) ?? null;
    },
    contactoPorNit: (n: string) => contactos.get(soloDigitos(n)) ?? null,
  };

  const inicio = Date.now();
  await Promise.all(
    pendientes.map(async (doc) => {
      let factura: FacturaAlegra | null = null;
      let error: string | null = null;
      let entradas: EntradaReclasificacion[] = [];
      let observaciones = "";
      let sinTercero = 0;
      const lineas = libros.get(doc) ?? [];
      if (lineas.length === 0) error = "la factura no tiene líneas en la hoja";
      else {
        const r = await alegra<Record<string, unknown>[]>("GET", `/invoices?numberTemplate_fullNumber=${encodeURIComponent(doc)}&limit=30`);
        if (r.status !== 200 || !Array.isArray(r.datos)) error = `no se pudo leer en Alegra (${r.status})`;
        else {
          const exactas = r.datos.filter((x) => ((x.numberTemplate as { fullNumber?: string } | undefined)?.fullNumber) === doc); // la búsqueda es parcial: solo la exacta
          if (exactas.length !== 1) error = exactas.length === 0 ? "no existe como factura en Alegra (no sincronizada)" : "hay más de una factura con ese número";
          else {
            const a = analizarFacturaAlegra(exactas[0]);
            if (!a.factura) error = a.error;
            else if (a.factura.estado === "void") error = "la factura está anulada en Alegra";
            else {
              factura = a.factura;
              const c = cuerpoReclasificacion(doc, dia, factura, lineas, ctx);
              if (c.error) error = c.error;
              else {
                entradas = c.entradas;
                observaciones = c.observaciones;
                sinTercero = lineas.filter((l) => l[2] && !contactos.has(l[2])).length;
              }
            }
          }
        }
      }
      const ok = !error;
      await sql`insert into contable_reclasif_facturas (lote, doc, fecha, estado, factura, entradas, observaciones, sin_tercero, mensaje, creado_por)
                values (${lote.id}, ${doc}, ${dia}, ${ok ? "preparada" : "problema"}, ${factura ? JSON.stringify(factura) : null}::jsonb, ${ok ? JSON.stringify(entradas) : null}::jsonb, ${observaciones || null}, ${sinTercero}, ${error}, ${empleadoId})
                on conflict (lote, doc) do update set estado = excluded.estado, factura = excluded.factura, entradas = excluded.entradas, observaciones = excluded.observaciones,
                  sin_tercero = excluded.sin_tercero, mensaje = excluded.mensaje, actualizado_en = now()
                where contable_reclasif_facturas.estado in ('problema', 'preparada')`;
    }),
  );
  const registradas = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia}`).rows[0].n);
  return res.status(200).json({ ok: true, preparadas: registradas, total: docs.length, fin: registradas >= docs.length, demoraMs: Date.now() - inicio });
};

/** Busca un comprobante reciente con la marca de la factura (para saber si Alegra sí lo creó aunque no llegó la respuesta). */
async function buscarDiarioPorMarca(doc: string): Promise<string | null> {
  for (let inicio = 0; inicio <= 120; inicio += 30) {
    const r = await alegra<{ id: string; observations?: string; status?: string }[]>("GET", `/journals?start=${inicio}&limit=30&order_direction=DESC`);
    if (!Array.isArray(r.datos) || r.datos.length === 0) return null;
    const hallado = r.datos.find((j) => j.status !== "void" && (j.observations ?? "").includes(`Reclasificación factura venta ${doc} - `)); // uno anulado NO cuenta
    if (hallado) return String(hallado.id);
  }
  return null;
}

/** Publica UNA factura. Seguro con llamadas en paralelo: cada factura se reclama de forma atómica antes de enviarla. */
const publicar: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const bd = cuerpo(req);
  if (bd.confirmo !== true) throw new HttpError(400, "Falta la confirmación de la persona que publica en Alegra.");
  const lote = await cargarLote(texto(bd.lote, 80));
  const dia = validarDia(texto(bd.dia, 10));
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;

  // el día debe estar completo y sin problemas (como el script: «no se publica nada si no cuadra»)
  const docs = await docsDelDia(lote, dia);
  const e = (await sql`select count(*)::int as n, count(*) filter (where estado = 'problema')::int as problemas from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia}`).rows[0];
  if (Number(e.n) < docs.length) throw new HttpError(409, `Faltan ${docs.length - Number(e.n)} facturas por leer en Alegra. Termina «Preparar el día» antes de publicar.`);
  if (Number(e.problemas) > 0) throw new HttpError(409, `Hay ${e.problemas} factura(s) con problema. Corrígelas antes de publicar.`);

  const reclamada = (
    await sql`with c as (select lote, doc, estado as previo from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia}
                  and (estado in ('preparada', 'error', 'anulado') or (estado in ('enviando', 'dudoso') and actualizado_en < now() - interval '120 seconds'))
                  order by doc limit 1 for update skip locked)
              update contable_reclasif_facturas f set estado = 'enviando', actualizado_en = now() from c where f.lote = c.lote and f.doc = c.doc
              returning f.doc, f.entradas, f.observaciones, c.previo`
  ).rows[0];
  const hechas = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado'`).rows[0].n);
  if (!reclamada) {
    const enCurso = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'enviando'`).rows[0].n);
    return res.status(200).json({ ok: true, completo: enCurso === 0 && hechas >= docs.length, creadas: hechas, total: docs.length, enCurso, errores: [] });
  }
  const doc = String(reclamada.doc);
  // si quedó a medias en un intento anterior, primero se busca si Alegra sí lo creó
  if (reclamada.previo !== "preparada") {
    const existente = await buscarDiarioPorMarca(doc);
    if (existente) {
      await sql`update contable_reclasif_facturas set estado = 'creado', diario_id = ${existente}, mensaje = null, actualizado_en = now() where lote = ${lote.id} and doc = ${doc}`;
      return res.status(200).json({ ok: true, completo: false, creadas: hechas + 1, total: docs.length, doc, recuperado: true, errores: [] });
    }
  }
  const entradas = reclamada.entradas as EntradaReclasificacion[];
  const r = await alegra<{ id?: string }>("POST", "/journals", { date: dia, observations: String(reclamada.observaciones), entries: entradas }, 9000);
  let diarioId: string | null = r.status === 200 || r.status === 201 ? (String(r.datos?.id ?? "") || null) : null;
  if (!diarioId && (r.status === 0 || r.status >= 500)) diarioId = await buscarDiarioPorMarca(doc); // respuesta dudosa
  if (!diarioId) {
    const dudoso = r.status === 0 || r.status >= 500;
    const msg = dudoso
      ? "Alegra no respondió y no se pudo confirmar si creó el comprobante; el portal lo buscará antes de reintentar."
      : r.texto.includes("LED2058")
        ? "Alegra rechazó el comprobante: el período de esa fecha está cerrado. Reábrelo en Alegra y reintenta."
        : `Alegra respondió ${r.status}: ${r.texto.slice(0, 200)}`;
    await sql`update contable_reclasif_facturas set estado = ${dudoso ? "dudoso" : "error"}, mensaje = ${msg}, actualizado_en = now() where lote = ${lote.id} and doc = ${doc}`;
    await auditar(quien, "reclasif-publicar-error", lote.id, dia, { doc, mensaje: msg });
    return res.status(200).json({ ok: true, completo: false, creadas: hechas, total: docs.length, doc, errores: [{ clave: doc, mensaje: msg }], espera: dudoso });
  }
  await sql`update contable_reclasif_facturas set estado = 'creado', diario_id = ${diarioId}, mensaje = null, actualizado_en = now() where lote = ${lote.id} and doc = ${doc}`;
  await auditar(quien, "reclasif-publicar", lote.id, dia, { doc, diarioId });
  const total = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado'`).rows[0].n);
  return res.status(200).json({ ok: true, completo: total >= docs.length, creadas: total, total: docs.length, doc, errores: [] });
};

/** Relee en Alegra lo publicado: abierto, fecha del día, débitos = créditos y la marca de la factura. */
const verificar: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const bd = cuerpo(req);
  const lote = await cargarLote(texto(bd.lote, 80));
  const dia = texto(bd.dia, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new HttpError(400, "Elige el día (aaaa-mm-dd).");
  const inicio = Date.now();
  const lista = (await sql`select doc, diario_id from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado' and not verificado and diario_id is not null and coalesce(mensaje, '') not like 'MAL%' order by doc limit 6`).rows;
  const malos: { doc: string; mensaje: string }[] = [];
  let verificados = 0;
  for (const f of lista) {
    if (Date.now() - inicio > PRESUPUESTO_MS - 1500) break;
    const r = await alegra<{ status?: string; date?: string; observations?: string; entries?: { debit?: number; credit?: number }[] }>("GET", `/journals/${f.diario_id}`);
    if (r.status !== 200 || !r.datos) {
      malos.push({ doc: String(f.doc), mensaje: `no se pudo leer el comprobante ${f.diario_id} (${r.status})` });
      continue;
    }
    const d = r2((r.datos.entries ?? []).reduce((s, e) => s + Number(e.debit ?? 0), 0));
    const c = r2((r.datos.entries ?? []).reduce((s, e) => s + Number(e.credit ?? 0), 0));
    if (r.datos.status !== "open" || r.datos.date !== dia || Math.abs(d - c) > 0.01 || !(r.datos.observations ?? "").includes(String(f.doc))) {
      const msg = `MAL: estado ${r.datos.status}, fecha ${r.datos.date}, débitos ${d}, créditos ${c}`;
      malos.push({ doc: String(f.doc), mensaje: msg });
      await sql`update contable_reclasif_facturas set mensaje = ${msg}, actualizado_en = now() where lote = ${lote.id} and doc = ${f.doc}`;
    } else {
      await sql`update contable_reclasif_facturas set verificado = true, actualizado_en = now() where lote = ${lote.id} and doc = ${f.doc}`;
      verificados++;
    }
  }
  const pendientes = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado' and not verificado and coalesce(mensaje, '') not like 'MAL%'`).rows[0].n);
  return res.status(200).json({ ok: true, verificados, pendientes, malos });
};

/** Anula (nunca borra) UN comprobante publicado por el portal. Los diarios R/D viejos no se tocan. */
const anular: Ruta = async (req, res) => {
  const { empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const bd = cuerpo(req);
  if (bd.confirmo !== true) throw new HttpError(400, "Falta la confirmación de la persona que anula.");
  const lote = await cargarLote(texto(bd.lote, 80));
  const dia = texto(bd.dia, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new HttpError(400, "Elige el día (aaaa-mm-dd).");
  const quien = (empleado as { nombre?: string }).nombre ?? "usuario del portal";
  const p = (await sql`select doc, diario_id from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado' and diario_id is not null order by doc limit 1`).rows[0];
  if (!p) return res.status(200).json({ ok: true, anulados: 0, quedan: 0, errores: [] });
  const r = await alegra("PUT", `/journals/${p.diario_id}`, { status: "void" }, 9000);
  const errores: { clave: string; mensaje: string }[] = [];
  let anulados = 0;
  if (r.status === 200 || r.status === 201) {
    await sql`update contable_reclasif_facturas set estado = 'anulado', actualizado_en = now() where lote = ${lote.id} and doc = ${p.doc}`;
    anulados = 1;
    await auditar(quien, "reclasif-anular", lote.id, dia, { doc: p.doc, diarioId: p.diario_id });
  } else errores.push({ clave: String(p.doc), mensaje: `Alegra respondió ${r.status} al anular el comprobante ${p.diario_id}: ${r.texto.slice(0, 150)}` });
  const quedan = Number((await sql`select count(*)::int as n from contable_reclasif_facturas where lote = ${lote.id} and fecha = ${dia} and estado = 'creado'`).rows[0].n);
  return res.status(200).json({ ok: true, anulados, quedan, errores });
};

export const RECLASIF_GET: Record<string, Ruta> = {
  "reclasif-dias": dias,
  "reclasif-estado": estado,
};

export const RECLASIF_POST: Record<string, Ruta> = {
  "reclasif-preparar": preparar,
  "reclasif-publicar": publicar,
  "reclasif-verificar": verificar,
  "reclasif-anular": anular,
};
