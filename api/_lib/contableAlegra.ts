// ============================================================================
// Gestión Contable → Conciliación bancaria → ENVIAR A ALEGRA.
// Crea en Alegra los ingresos/egresos de un mes de una cuenta bancaria a partir de un extracto importado (con la cuenta
// contable que una persona asignó a cada movimiento) y deja el borrador de la conciliación mensual. Es el mismo proceso
// que se hizo con scripts (contabilidad/04_SCRIPTS_MIGRACION/conciliacion_banco_libro.py), con sus reglas por diseño.
// Se enruta desde api/trazabilidad.ts (límite de 12 funciones de Vercel Hobby):
//
//   GET  ?r=alegra-cuentas-bancarias                           -> cuentas bancarias de Alegra
//   GET  ?r=alegra-plan&fuente=&mes=2026-04&cuenta=&agrupar=1   -> revisión del mes: alertas rojas (bloquean) y amarillas
//   GET  ?r=alegra-estado[&fuente=]                            -> estado de cada cuenta y mes
//   GET  ?r=alegra-borrador-estado&fuente=&mes=                -> estado del borrador en Alegra
//   POST ?r=alegra-crear-pagos      {fuente, mes, cuenta, agrupar, confirmo, max}   (un lote pequeño por llamada)
//   POST ?r=alegra-ajuste-redondeo  {fuente, mes, cuenta, confirmo}
//   POST ?r=alegra-borrador         {fuente, mes, cuenta, saldoBancario, confirmo, reemplazar}
//   POST ?r=alegra-anular-pagos     {fuente, mes, confirmo}    (solo los creados por el portal; nunca borra)
//   POST ?r=alegra-marcar-cierre    {fuente, mes, cerrado}
//
// PERMISOS: módulo 'contable' con nivel 'editar' en todas (escriben o leen Alegra). Cada escritura queda en
// contable_alegra_auditoria. Credenciales: ALEGRA_EMAIL y ALEGRA_TOKEN en las variables de Vercel.
//
// REGLAS DE ALEGRA que esto respeta (aprendidas en la conciliación abr-sep 2026):
//  - Alegra guarda UN solo borrador de conciliación por cuenta: crear uno reemplaza al anterior.
//  - Los pagos se crean de uno en uno y nunca dos cargas a la vez sobre la misma cuenta (bloqueo + reserva por movimiento).
//  - Un pago incluido en un borrador no se puede anular por API.
//  - Cuenta con 0 decimales y saldo inicial con centavos: no cierra hasta pasarla a 2 decimales y compensar el redondeo.
// ============================================================================

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sql } from "./db.js";
import { HttpError, requireModulo } from "./auth.js";
import { leerMovimientos } from "./contableImportar.js";
import {
  ajusteRedondeo, marcaPago, mesIso, r2, resolverCategoria, saldosMes, tieneCentavos, ultimoDia, unidades,
  type Categoria, type MovExtracto, type Unidad,
} from "./contableAlegraLogica.js";

type Ruta = (req: VercelRequest, res: VercelResponse) => Promise<unknown>;

const BASE = "https://api.alegra.com/api/v1";
const PRESUPUESTO_MS = 7000; // una función de Vercel Hobby dura ~10 s: se corta antes de agotarla
const MAX_LOTE = 6;
const CUENTA_AJUSTE_EGRESO = "53954001"; // Ajustes por aproximaciones en cálculos (gasto)
const CUENTA_AJUSTE_INGRESO = "42958101"; // Ajustes por aproximaciones en cálculos (ingreso)

// ---------------------------------------------------------------- base de datos

let tablasListas: Promise<void> | null = null;

function asegurarTablas(): Promise<void> {
  tablasListas ??= (async () => {
    await sql`
      create table if not exists contable_alegra_cargas (
        fuente text not null,
        mes text not null,
        cuenta_alegra text not null,
        agrupar boolean not null default false,
        estado text not null default 'abierta',
        bloqueado_hasta timestamptz,
        conciliacion_id text,
        saldo_bancario numeric,
        creado_por text,
        actualizado_por text,
        actualizado_en timestamptz not null default now(),
        primary key (fuente, mes)
      )`;
    await sql`
      create table if not exists contable_alegra_pagos (
        fuente text not null,
        clave text not null,
        mes text not null,
        tipo text,
        monto numeric,
        estado text not null default 'enviando',
        pago_id text,
        sin_tercero boolean not null default false,
        mensaje text,
        creado_por text,
        creado_en timestamptz not null default now(),
        actualizado_en timestamptz not null default now(),
        primary key (fuente, clave)
      )`;
    await sql`create index if not exists contable_alegra_pagos_mes_idx on contable_alegra_pagos (fuente, mes)`;
    await sql`
      create table if not exists contable_alegra_auditoria (
        id bigserial primary key,
        en timestamptz not null default now(),
        por text,
        accion text not null,
        fuente text,
        mes text,
        detalle jsonb
      )`;
  })().catch((e) => {
    tablasListas = null;
    throw e;
  });
  return tablasListas;
}

async function auditar(por: string, accion: string, fuente: string, mes: string, detalle: unknown): Promise<void> {
  await sql`insert into contable_alegra_auditoria (por, accion, fuente, mes, detalle) values (${por}, ${accion}, ${fuente}, ${mes}, ${JSON.stringify(detalle ?? {})}::jsonb)`;
}

// ---------------------------------------------------------------- utilidades de petición

const param = (req: VercelRequest, n: string): string => {
  const v = req.query[n];
  return ((Array.isArray(v) ? v[0] : v) ?? "").toString();
};

function cuerpo(req: VercelRequest): Record<string, unknown> {
  const b = req.body as unknown;
  if (typeof b === "object" && b !== null && !Array.isArray(b)) return b as Record<string, unknown>;
  throw new HttpError(400, "Cuerpo inválido.");
}

const texto = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Datos comunes de la petición: quién, y qué extracto, mes y cuenta de Alegra. */
function objetivo(origen: Record<string, unknown> | ((n: string) => string)) {
  const leer = (n: string): string => (typeof origen === "function" ? origen(n) : texto(origen[n], 100));
  const fuente = texto(leer("fuente"), 80);
  const mes = mesIso(texto(leer("mes"), 30));
  const cuenta = texto(leer("cuenta"), 20);
  if (!fuente) throw new HttpError(400, "Falta elegir el extracto.");
  if (!mes) throw new HttpError(400, "Falta elegir el mes (formato 2026-04).");
  return { fuente, mes, cuenta };
}

function exigirCuenta(cuenta: string): void {
  if (!/^\d+$/.test(cuenta)) throw new HttpError(400, "Elige la cuenta bancaria de Alegra.");
}

function exigirConfirmacion(b: Record<string, unknown>): void {
  if (b.confirmo !== true) throw new HttpError(400, "Falta la confirmación de la persona que envía a Alegra.");
}

const aMov = (m: Awaited<ReturnType<typeof leerMovimientos>>[number]): MovExtracto => ({
  clave: m.clave, fecha: m.fecha, descripcion: m.descripcion, debito: m.debito, credito: m.credito, saldo: m.saldo, cuenta: m.cuenta, terceroNit: m.terceroNit,
});

async function movimientosDelMes(fuente: string, mes: string): Promise<MovExtracto[]> {
  return (await leerMovimientos(fuente, mes)).filter((m) => (m.fecha ?? "").startsWith(mes)).map(aMov);
}

// ---------------------------------------------------------------- cliente de Alegra

interface RespuestaAlegra<T = unknown> {
  status: number; // 0 = sin respuesta (no se sabe si Alegra lo recibió)
  datos: T;
  texto: string;
}

function credenciales(): string {
  const email = process.env.ALEGRA_EMAIL;
  const token = process.env.ALEGRA_TOKEN;
  if (!email || !token) throw new HttpError(503, "El servidor no tiene las credenciales de Alegra (ALEGRA_EMAIL y ALEGRA_TOKEN en Vercel).");
  return `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Las lecturas se reintentan; las escrituras NO (un reintento ciego puede duplicar un pago). */
async function alegra<T = unknown>(metodo: "GET" | "POST" | "PUT", ruta: string, datos?: unknown, tiempoMs = 8000): Promise<RespuestaAlegra<T>> {
  const auth = credenciales();
  const intentos = metodo === "GET" ? 3 : 1;
  let ultima: RespuestaAlegra<T> = { status: 0, datos: null as T, texto: "" };
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" },
        body: datos === undefined ? undefined : JSON.stringify(datos),
        signal: AbortSignal.timeout(tiempoMs),
      });
      const t = await r.text();
      let d: unknown = null;
      try {
        d = t ? JSON.parse(t) : null;
      } catch {
        d = null;
      }
      ultima = { status: r.status, datos: d as T, texto: t };
      if (r.status !== 429 && r.status < 500) return ultima;
    } catch {
      ultima = { status: 0, datos: null as T, texto: "sin respuesta" };
    }
    if (i < intentos - 1) await dormir(700);
  }
  return ultima;
}

let cacheCategorias: { en: number; datos: Categoria[] } | null = null;

async function categorias(): Promise<Categoria[]> {
  if (cacheCategorias && Date.now() - cacheCategorias.en < 10 * 60_000) return cacheCategorias.datos;
  const r = await alegra<Categoria[]>("GET", "/categories?format=plain");
  if (r.status !== 200 || !Array.isArray(r.datos)) throw new HttpError(502, "No se pudo leer el plan de cuentas de Alegra.");
  cacheCategorias = { en: Date.now(), datos: r.datos };
  return r.datos;
}

interface CuentaBancaria {
  id: string;
  name: string;
  number?: string | null;
  type: string;
  status?: string;
  initialBalance: number;
  initialBalanceDate: string;
  decimalPrecision: string;
}

async function cuentaBancaria(id: string): Promise<CuentaBancaria> {
  const r = await alegra<CuentaBancaria>("GET", `/bank-accounts/${id}`);
  if (r.status === 404) throw new HttpError(404, "Esa cuenta bancaria no existe en Alegra.");
  if (r.status !== 200 || !r.datos) throw new HttpError(502, "No se pudo leer la cuenta bancaria de Alegra.");
  return r.datos;
}

/** Contacto de Alegra por NIT (solo coincidencia exacta). */
async function contactoPorNit(nit: string, cache: Map<string, string | null>): Promise<string | null> {
  if (cache.has(nit)) return cache.get(nit) ?? null;
  const r = await alegra<{ id: string; identification?: string }[]>("GET", `/contacts?identification=${encodeURIComponent(nit)}&limit=5`);
  const id = Array.isArray(r.datos) ? (r.datos.find((c) => String(c.identification ?? "").replace(/\D/g, "") === nit.replace(/\D/g, ""))?.id ?? null) : null;
  cache.set(nit, id ? String(id) : null);
  return id ? String(id) : null;
}

/** Busca un pago reciente con la marca (para saber si Alegra sí creó uno cuya respuesta no llegó). */
async function buscarPagoPorMarca(marca: string): Promise<string | null> {
  for (let inicio = 0; inicio <= 120; inicio += 30) {
    const r = await alegra<{ id: string; observations?: string; status?: string }[]>("GET", `/payments?start=${inicio}&limit=30&order_direction=DESC`);
    if (!Array.isArray(r.datos) || r.datos.length === 0) return null;
    const hallado = r.datos.find((p) => p.status !== "void" && (p.observations ?? "").includes(`${marca} - `)); // un pago anulado con la misma marca NO cuenta
    if (hallado) return String(hallado.id);
  }
  return null;
}

// ---------------------------------------------------------------- consultas

const cuentasBancarias: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  const r = await alegra<CuentaBancaria[]>("GET", "/bank-accounts");
  if (r.status !== 200 || !Array.isArray(r.datos)) throw new HttpError(502, "No se pudieron leer las cuentas bancarias de Alegra.");
  const cuentas = r.datos
    .filter((c) => (c.type === "bank" || c.type === "credit-card") && c.status !== "inactive" && (c.number || c.initialBalance))
    .map((c) => ({ id: String(c.id), nombre: c.name, numero: c.number ?? null, tipo: c.type, saldoInicial: c.initialBalance, fechaSaldoInicial: c.initialBalanceDate, decimales: c.decimalPrecision }));
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({ ok: true, cuentas });
};

interface Alerta {
  nivel: "roja" | "amarilla";
  codigo: string;
  mensaje: string;
}

const plan: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const { fuente, mes, cuenta } = objetivo((n) => param(req, n));
  exigirCuenta(cuenta);
  const agrupar = param(req, "agrupar") === "1";

  const [movs, cats, banco] = await Promise.all([movimientosDelMes(fuente, mes), categorias(), cuentaBancaria(cuenta)]);
  const alertas: Alerta[] = [];
  const roja = (codigo: string, mensaje: string) => alertas.push({ nivel: "roja", codigo, mensaje });
  const amarilla = (codigo: string, mensaje: string) => alertas.push({ nivel: "amarilla", codigo, mensaje });

  if (movs.length === 0) roja("sin-movimientos", "El extracto no tiene movimientos con fecha en ese mes.");
  const sinFecha = movs.filter((m) => !m.fecha).length;
  if (sinFecha) roja("sin-fecha", `${sinFecha} movimiento(s) no tienen fecha válida.`);
  const dobles = movs.filter((m) => m.debito > 0 && m.credito > 0).length;
  if (dobles) roja("debito-y-credito", `${dobles} movimiento(s) traen débito y crédito a la vez: revísalos en el extracto.`);

  const sinCuenta = movs.filter((m) => !m.cuenta);
  if (sinCuenta.length) roja("sin-cuenta", `${sinCuenta.length} movimiento(s) no tienen cuenta contable asignada. Asígnalas en «Conciliar (cuentas y terceros)»; el portal no las completa solo.`);

  const codigos = [...new Set(movs.map((m) => m.cuenta).filter((c): c is string => !!c))];
  const inexistentes: string[] = [];
  const duplicadas: string[] = [];
  for (const c of codigos) {
    const r = resolverCategoria(c, cats);
    if (!r.id) inexistentes.push(c);
    else if (r.aviso) duplicadas.push(r.aviso);
  }
  if (inexistentes.length) roja("cuenta-inexistente", `Estas cuentas no existen en Alegra o no son de movimiento: ${inexistentes.join(", ")}.`);
  for (const a of duplicadas) amarilla("cuenta-repetida", a);

  const saldos = saldosMes(movs);
  if (saldos.coincide === false) roja("saldo-no-cuadra", `El saldo final del extracto (${saldos.ultimoSaldo}) no coincide con saldo inicial − salidas + entradas (${saldos.saldoFinal}). Revisa el extracto.`);
  if (saldos.saldoInicial === null) amarilla("sin-saldo", "El extracto no trae columna de saldo: no se puede verificar que el mes cuadre.");

  // precisión de la cuenta y centavos en el saldo inicial
  const ajuste = saldos.saldoInicial !== null && banco.decimalPrecision === "0" && tieneCentavos(saldos.saldoInicial) ? ajusteRedondeo(saldos.saldoInicial) : null;
  if (ajuste) {
    amarilla(
      "precision-cero",
      `La cuenta tiene 0 decimales y el saldo inicial del extracto es ${saldos.saldoInicial}. Así no cierra la conciliación. Se puede pasar a 2 decimales (el saldo inicial en Alegra queda en ${ajuste.guardado}) y compensar con un ${ajuste.tipo === "out" ? "egreso" : "ingreso"} de ${ajuste.monto}.`,
    );
  }

  const us = unidades(movs, agrupar);
  if (!agrupar && us.length > 2000) amarilla("muchos-movimientos", `Son ${us.length} movimientos: a ~0,4 por segundo tomaría más de ${Math.round(us.length / 0.4 / 3600)} h. Considera agrupar por día y cuenta.`);

  // estado de lo ya enviado, del borrador existente y de otros meses de la misma cuenta
  const carga = (await sql`select estado, cuenta_alegra, agrupar, conciliacion_id from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  const hechos = Number((await sql`select count(*)::int as n from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and clave <> 'AJUSTE-REDONDEO' and estado = 'creado'`).rows[0].n);
  if (carga && String(carga.cuenta_alegra) !== cuenta && hechos > 0) roja("otra-cuenta", `Este mes ya se empezó a cargar en la cuenta de Alegra ${carga.cuenta_alegra}.`);
  if (carga && Boolean(carga.agrupar) !== agrupar && hechos > 0) roja("otro-modo", `Este mes ya se empezó a cargar ${carga.agrupar ? "agrupado" : "fila por fila"}; no se puede cambiar el modo a la mitad.`);
  if (hechos > 0) amarilla("ya-cargado", `Ya hay ${hechos} movimiento(s) de este mes creados por el portal: se continúa donde quedó.`);
  const otroBorrador = (await sql`select mes, estado from contable_alegra_cargas where cuenta_alegra = ${cuenta} and mes <> ${mes} and estado = 'borrador'`).rows;
  if (otroBorrador.length) amarilla("borrador-abierto", `Alegra guarda un solo borrador por cuenta: el de ${otroBorrador[0].mes} aún no está marcado como cerrado y crear este lo reemplazaría.`);
  amarilla("sin-detector", "El portal no puede ver pagos cargados antes por otros medios (scripts u otra persona). Si este mes ya se cargó así, NO lo cargues otra vez: se duplicaría.");

  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    resumen: {
      movimientos: movs.length,
      aEnviar: us.length,
      yaCreados: hechos,
      entradas: saldos.entradas,
      salidas: saldos.salidas,
      saldoInicial: saldos.saldoInicial,
      saldoFinal: saldos.saldoFinal,
      cuenta: { id: String(banco.id), nombre: banco.name, decimales: banco.decimalPrecision, saldoInicial: banco.initialBalance },
      estado: carga?.estado ?? null,
      conciliacionId: carga?.conciliacion_id ?? null,
    },
    ajusteRedondeo: ajuste,
    alertas,
    bloqueado: alertas.some((a) => a.nivel === "roja"),
  });
};

const estado: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const fuente = texto(param(req, "fuente"), 80);
  const { rows } = fuente
    ? await sql`select c.fuente, c.mes, c.cuenta_alegra, c.agrupar, c.estado, c.conciliacion_id, c.saldo_bancario, c.actualizado_en,
                       (select count(*)::int from contable_alegra_pagos p where p.fuente = c.fuente and p.mes = c.mes and p.estado = 'creado') as creados
                from contable_alegra_cargas c where c.fuente = ${fuente} order by c.mes`
    : await sql`select c.fuente, c.mes, c.cuenta_alegra, c.agrupar, c.estado, c.conciliacion_id, c.saldo_bancario, c.actualizado_en,
                       (select count(*)::int from contable_alegra_pagos p where p.fuente = c.fuente and p.mes = c.mes and p.estado = 'creado') as creados
                from contable_alegra_cargas c order by c.cuenta_alegra, c.mes limit 500`;
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    meses: rows.map((r) => ({
      fuente: r.fuente, mes: r.mes, cuenta: r.cuenta_alegra, agrupar: r.agrupar, estado: r.estado, conciliacionId: r.conciliacion_id,
      saldoBancario: r.saldo_bancario === null ? null : Number(r.saldo_bancario), creados: r.creados, actualizado: r.actualizado_en,
    })),
  });
};

const borradorEstado: Ruta = async (req, res) => {
  await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const { fuente, mes } = objetivo((n) => param(req, n));
  const carga = (await sql`select conciliacion_id from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  if (!carga?.conciliacion_id) throw new HttpError(404, "Este mes todavía no tiene borrador creado por el portal.");
  const r = await alegra<{ status?: string; date?: string; realBalance?: number | string }>("GET", `/conciliations/${carga.conciliacion_id}`);
  if (r.status !== 200 || !r.datos) throw new HttpError(502, "No se pudo consultar la conciliación en Alegra.");
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({ ok: true, conciliacionId: carga.conciliacion_id, estadoAlegra: r.datos.status ?? null, fecha: r.datos.date ?? null });
};

// ---------------------------------------------------------------- escrituras

interface Fila {
  estado: string;
  actualizado_en: string;
}

/** Crea un lote pequeño de pagos. Cada movimiento se RESERVA en la base antes de enviarlo, así dos peticiones nunca crean el mismo. */
const crearPagos: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  exigirConfirmacion(b);
  const { fuente, mes, cuenta } = objetivo(b);
  exigirCuenta(cuenta);
  const agrupar = b.agrupar === true;
  const max = Math.min(MAX_LOTE, Math.max(1, Math.round(Number(b.max)) || 3));
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;
  const inicio = Date.now();

  const movs = await movimientosDelMes(fuente, mes);
  if (movs.some((m) => !m.cuenta)) throw new HttpError(409, "Hay movimientos sin cuenta contable asignada. Revisa el mes antes de enviar.");
  const us = unidades(movs, agrupar);
  if (us.length === 0) throw new HttpError(400, "No hay movimientos para enviar.");
  const cats = await categorias();

  await sql`insert into contable_alegra_cargas (fuente, mes, cuenta_alegra, agrupar, creado_por, actualizado_por)
            values (${fuente}, ${mes}, ${cuenta}, ${agrupar}, ${empleadoId}, ${empleadoId}) on conflict (fuente, mes) do nothing`;
  const yaHay = Number((await sql`select count(*)::int as n from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and clave <> 'AJUSTE-REDONDEO' and estado <> 'anulado'`).rows[0].n);
  if (yaHay === 0) await sql`update contable_alegra_cargas set cuenta_alegra = ${cuenta}, agrupar = ${agrupar} where fuente = ${fuente} and mes = ${mes} and estado in ('abierta', 'cargada')`; // sin pagos vivos se puede cambiar de cuenta o modo
  const carga = (await sql`select cuenta_alegra, agrupar, estado from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  if (yaHay > 0 && (String(carga.cuenta_alegra) !== cuenta || Boolean(carga.agrupar) !== agrupar)) throw new HttpError(409, "Este mes ya se empezó a cargar con otra cuenta o modo; no se puede cambiar a la mitad.");
  if (carga.estado === "borrador" || carga.estado === "cerrada") throw new HttpError(409, "Este mes ya tiene borrador de conciliación: no se agregan más pagos.");

  // bloqueo del mes y de la cuenta de Alegra: nunca dos cargas a la vez
  const tomado = (await sql`update contable_alegra_cargas set bloqueado_hasta = now() + interval '40 seconds'
                            where fuente = ${fuente} and mes = ${mes} and (bloqueado_hasta is null or bloqueado_hasta < now()) returning mes`).rows;
  if (tomado.length === 0) throw new HttpError(409, "Otra carga de este mes está en curso. Espera unos segundos.");
  try {
    const ocupada = (await sql`select mes from contable_alegra_cargas where cuenta_alegra = ${cuenta} and not (fuente = ${fuente} and mes = ${mes}) and bloqueado_hasta > now() limit 1`).rows[0];
    if (ocupada) throw new HttpError(409, `Otra carga sobre esta cuenta de Alegra está en curso (${ocupada.mes}). Espera unos segundos.`);

    const hechosRows = (await sql`select clave, estado, actualizado_en from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes}`).rows as unknown as (Fila & { clave: string })[];
    const porClave = new Map(hechosRows.map((r) => [r.clave, r]));
    const pendientes = us.filter((u) => porClave.get(u.clave)?.estado !== "creado");
    const contactos = new Map<string, string | null>();
    const errores: { clave: string; mensaje: string }[] = [];
    let creadosAhora = 0;
    let espera = false;

    for (const u of pendientes.slice(0, max)) {
      if (Date.now() - inicio > PRESUPUESTO_MS) break;
      const previo = porClave.get(u.clave);
      const marca = marcaPago(fuente, u.clave);
      // reserva: si otra petición ya la tomó, no se envía
      const reservada = (
        await sql`insert into contable_alegra_pagos (fuente, clave, mes, tipo, monto, estado, creado_por) values (${fuente}, ${u.clave}, ${mes}, ${u.tipo}, ${u.monto}, 'enviando', ${empleadoId})
                  on conflict (fuente, clave) do nothing returning clave`
      ).rows.length > 0;
      if (!reservada) {
        if (previo?.estado === "enviando" && Date.now() - new Date(previo.actualizado_en).getTime() < 90_000) continue; // otra petición lo está enviando
        const existente = await buscarPagoPorMarca(marca); // quedó a medias: ¿Alegra sí lo creó?
        if (existente) {
          await sql`update contable_alegra_pagos set estado = 'creado', pago_id = ${existente}, actualizado_en = now() where fuente = ${fuente} and clave = ${u.clave}`;
          creadosAhora++;
          continue;
        }
        await sql`update contable_alegra_pagos set estado = 'enviando', mensaje = null, actualizado_en = now() where fuente = ${fuente} and clave = ${u.clave}`;
      }

      const cat = resolverCategoria(u.cuenta, cats);
      if (!cat.id) {
        await sql`update contable_alegra_pagos set estado = 'error', mensaje = ${`La cuenta ${u.cuenta} no existe en Alegra`}, actualizado_en = now() where fuente = ${fuente} and clave = ${u.clave}`;
        errores.push({ clave: u.clave, mensaje: `La cuenta ${u.cuenta} no existe en Alegra.` });
        break;
      }
      let cliente: string | null = null;
      if (u.nit) cliente = await contactoPorNit(u.nit, contactos);
      const cuerpoPago: Record<string, unknown> = {
        date: u.fecha,
        bankAccount: { id: cuenta },
        type: u.tipo,
        paymentMethod: "transfer",
        observations: `${marca} - ${u.descripcion.slice(0, 150)} - cargado desde el portal`,
        categories: [{ id: cat.id, price: u.monto, quantity: 1 }],
      };
      if (cliente) cuerpoPago.client = { id: cliente };
      let r = await alegra<{ id?: string }>("POST", "/payments", cuerpoPago);
      let sinTercero = !cliente && !!u.nit;
      if (r.status === 400 && r.texto.replace(/\s/g, "").includes('"code":2013') && cliente) {
        delete cuerpoPago.client; // el contacto ya no existe: se carga sin tercero
        sinTercero = true;
        r = await alegra<{ id?: string }>("POST", "/payments", cuerpoPago);
      }
      let pagoId: string | null = r.status === 200 || r.status === 201 ? String(r.datos?.id ?? "") || null : null;
      if (!pagoId && (r.status === 0 || r.status >= 500)) pagoId = await buscarPagoPorMarca(marca); // respuesta dudosa
      if (!pagoId) {
        const msg = r.status === 429 ? "Alegra pidió esperar (demasiadas peticiones)." : `Alegra respondió ${r.status}: ${r.texto.slice(0, 200)}`;
        await sql`update contable_alegra_pagos set estado = 'error', mensaje = ${msg}, actualizado_en = now() where fuente = ${fuente} and clave = ${u.clave}`;
        errores.push({ clave: u.clave, mensaje: msg });
        espera = r.status === 429 || r.status === 0 || r.status >= 500;
        break;
      }
      await sql`update contable_alegra_pagos set estado = 'creado', pago_id = ${pagoId}, sin_tercero = ${sinTercero}, mensaje = null, actualizado_en = now() where fuente = ${fuente} and clave = ${u.clave}`;
      creadosAhora++;
    }

    const creados = Number((await sql`select count(*)::int as n from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and clave <> 'AJUSTE-REDONDEO' and estado = 'creado'`).rows[0].n);
    const sinTercero = Number((await sql`select count(*)::int as n from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and sin_tercero`).rows[0].n);
    const completo = creados >= us.length;
    await sql`update contable_alegra_cargas set estado = ${completo ? "cargada" : "abierta"}, actualizado_por = ${empleadoId}, actualizado_en = now() where fuente = ${fuente} and mes = ${mes}`;
    if (creadosAhora || errores.length) await auditar(quien, "crear-pagos", fuente, mes, { cuenta, agrupar, creadosAhora, errores });
    return res.status(200).json({ ok: true, total: us.length, creados, pendientes: us.length - creados, sinTercero, errores, espera, completo });
  } finally {
    await sql`update contable_alegra_cargas set bloqueado_hasta = now() where fuente = ${fuente} and mes = ${mes}`;
  }
};

/** Pasa la cuenta de Alegra a 2 decimales y compensa el redondeo del saldo inicial (ver ajusteRedondeo). Solo con confirmación explícita. */
const ajusteRedondeoRuta: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  exigirConfirmacion(b);
  const { fuente, mes, cuenta } = objetivo(b);
  exigirCuenta(cuenta);
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;

  const movs = await movimientosDelMes(fuente, mes);
  const saldoInicial = saldosMes(movs).saldoInicial;
  if (saldoInicial === null) throw new HttpError(400, "El extracto no trae saldos: no se puede calcular el saldo inicial.");
  const previoAjuste = (await sql`select estado from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and clave = 'AJUSTE-REDONDEO'`).rows[0];
  if (previoAjuste?.estado === "creado") throw new HttpError(409, "El ajuste de redondeo de este mes ya se creó.");
  const banco = await cuentaBancaria(cuenta);
  // Si un intento anterior ya pasó la cuenta a 2 decimales y falló al crear el pago, se continúa sin volver a cambiar la cuenta.
  const continuando = !!previoAjuste && banco.decimalPrecision === "2";
  if (!continuando && (banco.decimalPrecision !== "0" || !tieneCentavos(saldoInicial))) throw new HttpError(400, "Esta cuenta no necesita el ajuste de redondeo (ya tiene decimales o el saldo inicial no tiene centavos).");
  const cats = await categorias();
  const esperado = ajusteRedondeo(saldoInicial);
  const cat = resolverCategoria(esperado.tipo === "out" ? CUENTA_AJUSTE_EGRESO : CUENTA_AJUSTE_INGRESO, cats);
  if (!cat.id) throw new HttpError(409, `No existe en Alegra la cuenta de ajuste ${esperado.tipo === "out" ? CUENTA_AJUSTE_EGRESO : CUENTA_AJUSTE_INGRESO}.`);

  if (!continuando) {
    await auditar(quien, "respaldo-cuenta-bancaria", fuente, mes, banco); // copia de la cuenta antes de cambiarla
    const put = await alegra("PUT", `/bank-accounts/${cuenta}`, { name: banco.name, decimalPrecision: "2" });
    if (put.status !== 200) throw new HttpError(502, `Alegra no aceptó el cambio de decimales (${put.status}).`);
  }
  const despues = continuando ? banco : await cuentaBancaria(cuenta);
  const diferencia = r2(despues.initialBalance - saldoInicial);
  if (diferencia === 0) return res.status(200).json({ ok: true, ajuste: null, saldoInicialEnAlegra: despues.initialBalance });
  const tipo = diferencia > 0 ? "out" : "in";
  const catReal = resolverCategoria(tipo === "out" ? CUENTA_AJUSTE_EGRESO : CUENTA_AJUSTE_INGRESO, cats);
  if (!catReal.id) throw new HttpError(409, "No existe en Alegra la cuenta de ajuste necesaria.");
  const marca = marcaPago(fuente, "AJUSTE-REDONDEO");
  await sql`insert into contable_alegra_pagos (fuente, clave, mes, tipo, monto, estado, creado_por) values (${fuente}, 'AJUSTE-REDONDEO', ${mes}, ${tipo}, ${Math.abs(diferencia)}, 'enviando', ${empleadoId})
            on conflict (fuente, clave) do update set tipo = excluded.tipo, monto = excluded.monto, estado = 'enviando', actualizado_en = now()`;
  const r = await alegra<{ id?: string }>("POST", "/payments", {
    date: ultimoDia(mes), bankAccount: { id: cuenta }, type: tipo, paymentMethod: "transfer",
    observations: `${marca} - ajuste por aproximación del saldo inicial ${saldoInicial} - aprobado por ${quien}`,
    categories: [{ id: catReal.id, price: Math.abs(diferencia), quantity: 1 }],
  });
  const pagoId = r.status === 200 || r.status === 201 ? String(r.datos?.id ?? "") : (await buscarPagoPorMarca(marca)) ?? "";
  if (!pagoId) throw new HttpError(502, `La cuenta ya quedó con 2 decimales pero Alegra no creó el ajuste (${r.status}). Vuelve a intentar o créalo a mano: ${tipo === "out" ? "egreso" : "ingreso"} de ${Math.abs(diferencia)}.`);
  await sql`update contable_alegra_pagos set estado = 'creado', pago_id = ${pagoId}, actualizado_en = now() where fuente = ${fuente} and clave = 'AJUSTE-REDONDEO'`;
  await auditar(quien, "ajuste-redondeo", fuente, mes, { cuenta, saldoInicialEnAlegra: despues.initialBalance, saldoInicialReal: saldoInicial, tipo, monto: Math.abs(diferencia), pagoId });
  return res.status(200).json({ ok: true, ajuste: { tipo, monto: Math.abs(diferencia), pagoId }, saldoInicialEnAlegra: despues.initialBalance });
};

/** Crea (o reemplaza) el borrador de la conciliación del mes con los pagos cargados. */
const crearBorrador: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  exigirConfirmacion(b);
  const { fuente, mes, cuenta } = objetivo(b);
  exigirCuenta(cuenta);
  const saldo = Number(b.saldoBancario);
  if (!Number.isFinite(saldo)) throw new HttpError(400, "Falta el saldo bancario del extracto al cierre del mes.");
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;

  const carga = (await sql`select cuenta_alegra, agrupar, estado from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  if (!carga) throw new HttpError(404, "Este mes todavía no se cargó.");
  if (String(carga.cuenta_alegra) !== cuenta) throw new HttpError(409, "La cuenta no coincide con la que se usó al cargar el mes.");
  const movs = await movimientosDelMes(fuente, mes);
  const esperadas = unidades(movs, Boolean(carga.agrupar)).length;
  const ids = (await sql`select pago_id, clave from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and estado = 'creado' and pago_id is not null`).rows;
  const delMes = ids.filter((r) => r.clave !== "AJUSTE-REDONDEO").length;
  if (delMes < esperadas) throw new HttpError(409, `Faltan ${esperadas - delMes} movimiento(s) por cargar antes de crear el borrador.`);
  const otro = (await sql`select mes from contable_alegra_cargas where cuenta_alegra = ${cuenta} and mes <> ${mes} and estado = 'borrador' limit 1`).rows[0];
  if (otro && b.reemplazar !== true) throw new HttpError(409, `Alegra guarda un solo borrador por cuenta y el de ${otro.mes} no está marcado como cerrado. Cierra ese mes o confirma que quieres reemplazarlo.`);

  const r = await alegra<{ id?: string; status?: string }>("POST", "/conciliations", {
    date: ultimoDia(mes), account: { id: cuenta }, realBalance: r2(saldo), status: "draft", transactions: ids.map((x) => String(x.pago_id)),
  });
  if (r.status !== 200 && r.status !== 201) throw new HttpError(502, `Alegra no creó el borrador (${r.status}): ${r.texto.slice(0, 200)}`);
  const idConc = String(r.datos?.id ?? "");
  if (otro) await sql`update contable_alegra_cargas set estado = 'cargada' where cuenta_alegra = ${cuenta} and mes <> ${mes} and estado = 'borrador'`;
  await sql`update contable_alegra_cargas set estado = 'borrador', conciliacion_id = ${idConc}, saldo_bancario = ${r2(saldo)}, actualizado_por = ${empleadoId}, actualizado_en = now() where fuente = ${fuente} and mes = ${mes}`;
  await auditar(quien, "crear-borrador", fuente, mes, { cuenta, saldoBancario: r2(saldo), conciliacionId: idConc, pagos: ids.length, reemplazo: otro?.mes ?? null });
  return res.status(200).json({ ok: true, conciliacionId: idConc, pagos: ids.length });
};

/** Anula (nunca borra) los pagos creados por el portal para ese mes. No aplica si la conciliación ya está cerrada. */
const anularPagos: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  exigirConfirmacion(b);
  const { fuente, mes } = objetivo(b);
  const quien = (empleado as { nombre?: string }).nombre ?? empleadoId;
  const carga = (await sql`select estado from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  if (!carga) throw new HttpError(404, "Este mes no tiene pagos creados por el portal.");
  if (carga.estado === "cerrada") throw new HttpError(409, "La conciliación de este mes está cerrada: no se anulan pagos desde el portal.");
  const inicio = Date.now();
  const lista = (await sql`select clave, pago_id from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and estado = 'creado' and pago_id is not null order by creado_en limit ${MAX_LOTE}`).rows;
  let anulados = 0;
  const errores: { clave: string; mensaje: string }[] = [];
  for (const p of lista) {
    if (Date.now() - inicio > PRESUPUESTO_MS) break;
    const r = await alegra("POST", `/payments/${p.pago_id}/void`);
    if (r.status === 200 || r.status === 201) {
      await sql`update contable_alegra_pagos set estado = 'anulado', actualizado_en = now() where fuente = ${fuente} and clave = ${p.clave}`;
      anulados++;
    } else {
      const msg = r.texto.includes("4062") ? "Alegra no la deja anular porque está dentro de un borrador de conciliación: anúlala desde Alegra." : `Alegra respondió ${r.status}.`;
      await sql`update contable_alegra_pagos set mensaje = ${msg}, actualizado_en = now() where fuente = ${fuente} and clave = ${p.clave}`;
      errores.push({ clave: p.clave, mensaje: msg });
      break;
    }
  }
  const quedan = Number((await sql`select count(*)::int as n from contable_alegra_pagos where fuente = ${fuente} and mes = ${mes} and estado = 'creado'`).rows[0].n);
  if (anulados > 0) await sql`update contable_alegra_cargas set estado = 'abierta', conciliacion_id = null, actualizado_por = ${empleadoId}, actualizado_en = now() where fuente = ${fuente} and mes = ${mes}`;
  await auditar(quien, "anular-pagos", fuente, mes, { anulados, errores });
  return res.status(200).json({ ok: true, anulados, quedan, errores });
};

const marcarCierre: Ruta = async (req, res) => {
  const { empleadoId, empleado } = await requireModulo(req, "contable", "editar");
  await asegurarTablas();
  const b = cuerpo(req);
  const { fuente, mes } = objetivo(b);
  const cerrado = b.cerrado === true;
  const carga = (await sql`select estado from contable_alegra_cargas where fuente = ${fuente} and mes = ${mes}`).rows[0];
  if (!carga) throw new HttpError(404, "Este mes no está en el portal.");
  if (cerrado && carga.estado !== "borrador") throw new HttpError(409, "Solo se marca como cerrado un mes que tiene borrador.");
  if (!cerrado && carga.estado !== "cerrada") throw new HttpError(409, "Solo se reabre la marca de un mes que está marcado como cerrado.");
  await sql`update contable_alegra_cargas set estado = ${cerrado ? "cerrada" : "borrador"}, actualizado_por = ${empleadoId}, actualizado_en = now() where fuente = ${fuente} and mes = ${mes}`;
  await auditar((empleado as { nombre?: string }).nombre ?? empleadoId, cerrado ? "marcar-cerrada" : "reabrir-marca", fuente, mes, {});
  return res.status(200).json({ ok: true });
};

export const ALEGRA_GET: Record<string, Ruta> = {
  "alegra-cuentas-bancarias": cuentasBancarias,
  "alegra-plan": plan,
  "alegra-estado": estado,
  "alegra-borrador-estado": borradorEstado,
};

export const ALEGRA_POST: Record<string, Ruta> = {
  "alegra-crear-pagos": crearPagos,
  "alegra-ajuste-redondeo": ajusteRedondeoRuta,
  "alegra-borrador": crearBorrador,
  "alegra-anular-pagos": anularPagos,
  "alegra-marcar-cierre": marcarCierre,
};

export type { Unidad };

// Lo reutiliza api/_lib/contableNotas.ts (notas contables por hoja).
export { alegra, auditar, categorias, cuerpo, param, texto, PRESUPUESTO_MS, asegurarTablas as asegurarTablasAlegra };
