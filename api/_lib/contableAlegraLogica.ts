// ============================================================================
// Lógica PURA (sin red ni base de datos) del envío de conciliaciones bancarias a Alegra.
// La usa api/_lib/contableAlegra.ts. Reproduce lo que hacían los scripts de contabilidad/04_SCRIPTS_MIGRACION
// (conciliacion_banco_libro.py): saldos, agrupación por día, cuenta contable → categoría de Alegra y ajuste de redondeo.
// ============================================================================

export interface MovExtracto {
  clave: string;
  fecha: string | null;
  descripcion: string;
  debito: number; // salida del banco
  credito: number; // entrada al banco
  saldo: number | null;
  cuenta: string | null; // código PUC ya asignado por una persona
  terceroNit: string | null;
}

/** Lo que se crea en Alegra: un movimiento del extracto, o varios agrupados por día, tipo y cuenta. */
export interface Unidad {
  clave: string;
  fecha: string;
  tipo: "in" | "out";
  monto: number;
  cuenta: string;
  nit: string | null;
  descripcion: string;
  movimientos: number;
}

export interface Categoria {
  id: string;
  code: string;
  name: string;
  use?: string;
  status?: string;
}

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Marca que se escribe en las observaciones del pago para reconocerlo (idempotencia y anulación). */
export const marcaPago = (fuente: string, clave: string): string => `PORTAL ${clave.startsWith(fuente) ? clave : `${fuente.slice(0, 8)} ${clave}`}`;

/** Último día de un mes "yyyy-mm". */
export function ultimoDia(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

export interface SaldosMes {
  entradas: number;
  salidas: number;
  /** Saldo antes del primer movimiento, deducido del primer saldo informado por el extracto. */
  saldoInicial: number | null;
  /** saldoInicial - salidas + entradas. */
  saldoFinal: number | null;
  /** Último saldo que trae el extracto (si lo trae). */
  ultimoSaldo: number | null;
  /** true si el último saldo del extracto coincide con el calculado (tolerancia de 1 centavo). */
  coincide: boolean | null;
}

/** Saldos del mes. Algunas filas del extracto vienen sin saldo (pasó en la Davivienda 7050): se calcula con los movimientos. */
export function saldosMes(movs: MovExtracto[]): SaldosMes {
  let acum = 0;
  let saldoInicial: number | null = null;
  for (const m of movs) {
    acum += m.debito - m.credito;
    if (m.saldo !== null) {
      saldoInicial = r2(m.saldo + acum);
      break;
    }
  }
  const entradas = r2(movs.reduce((s, m) => s + m.credito, 0));
  const salidas = r2(movs.reduce((s, m) => s + m.debito, 0));
  let ultimoSaldo: number | null = null;
  for (let i = movs.length - 1; i >= 0; i--) {
    if (movs[i].saldo !== null) {
      ultimoSaldo = movs[i].saldo;
      break;
    }
  }
  const saldoFinal = saldoInicial === null ? null : r2(saldoInicial - salidas + entradas);
  return { entradas, salidas, saldoInicial, saldoFinal, ultimoSaldo, coincide: saldoFinal === null || ultimoSaldo === null ? null : Math.abs(saldoFinal - ultimoSaldo) < 0.011 };
}

/** Movimientos → unidades a crear. Sin agrupar: una por movimiento. Agrupado: una por (fecha, tipo, cuenta). */
export function unidades(movs: MovExtracto[], agrupar: boolean): Unidad[] {
  const base: Unidad[] = [];
  for (const m of movs) {
    if (!m.fecha || !m.cuenta) continue;
    const monto = m.credito ? r2(m.credito) : r2(m.debito);
    if (!monto) continue;
    base.push({ clave: m.clave, fecha: m.fecha, tipo: m.credito ? "in" : "out", monto, cuenta: m.cuenta, nit: m.terceroNit, descripcion: m.descripcion.trim(), movimientos: 1 });
  }
  if (!agrupar) return base;
  const grupos = new Map<string, Unidad[]>();
  for (const u of base) {
    const k = `${u.fecha}|${u.tipo}|${u.cuenta}`;
    grupos.set(k, [...(grupos.get(k) ?? []), u]);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, xs]) => {
      const nits = new Set(xs.map((x) => x.nit).filter(Boolean));
      const cuenta = new Map<string, number>();
      for (const x of xs) cuenta.set(x.descripcion, (cuenta.get(x.descripcion) ?? 0) + 1);
      const top = [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d, c]) => `${d.slice(0, 40)} x${c}`).join("; ");
      return {
        clave: `G|${k}`,
        fecha: xs[0].fecha,
        tipo: xs[0].tipo,
        monto: r2(xs.reduce((s, x) => s + x.monto, 0)),
        cuenta: xs[0].cuenta,
        nit: nits.size === 1 ? ([...nits][0] as string) : null,
        descripcion: `${xs.length} mov.: ${top}`,
        movimientos: xs.length,
      };
    });
}

// ---------------------------------------------------------------- cuenta contable → categoría de Alegra

/** Códigos que el libro/Siigo trae distintos de los de Alegra (mismos alias de los scripts). */
const ALIAS: Record<string, string> = { "2335350000": "23353501", "220505": "22050501", "23689001": "24120501", "237005": "23700511" };

export interface ResultadoCategoria {
  id: string | null;
  aviso: string | null;
}

/** Busca la categoría de movimiento activa del código PUC. Si hay varias con el mismo código usa la de id más bajo y lo avisa. */
export function resolverCategoria(codigo: string, cats: Categoria[]): ResultadoCategoria {
  let code = String(codigo).trim();
  if (!code) return { id: null, aviso: null };
  code = ALIAS[code] ?? code;
  if (code.length === 10 && /^(23|22|51|52|53)/.test(code)) code = code.slice(0, 8);
  const mov = (c: Categoria) => c.status === "active" && c.use === "movement";
  let c = cats.filter((x) => String(x.code) === code && mov(x));
  if (c.length === 0 && code.length >= 8) {
    c = cats.filter((x) => String(x.code).startsWith(code.slice(0, 6)) && String(x.code).length === 8 && mov(x)).sort((a, b) => (String(a.code) < String(b.code) ? -1 : 1));
    if (c.length > 1) c = c.filter((x) => String(x.code).endsWith("01")).length ? c.filter((x) => String(x.code).endsWith("01")) : c.slice(0, 1);
  }
  if (c.length === 0) return { id: null, aviso: null };
  if (c.length > 1) {
    c = [...c].sort((a, b) => Number(a.id) - Number(b.id));
    return { id: String(c[0].id), aviso: `El código ${code} está repetido en Alegra (${c.length} cuentas); se usa la de id ${c[0].id}.` };
  }
  return { id: String(c[0].id), aviso: null };
}

// ---------------------------------------------------------------- redondeo del saldo inicial

export interface AjusteRedondeo {
  /** Saldo inicial que quedará guardado al pasar la cuenta a 2 decimales (Alegra redondea hacia arriba la mitad). */
  guardado: number;
  /** guardado - real. Positivo: la cuenta queda por encima del banco, se compensa con un egreso. */
  diferencia: number;
  tipo: "in" | "out" | null;
  monto: number;
}

/**
 * Una cuenta con 0 decimales y saldo inicial con centavos no cierra: la pantalla de Alegra usa el saldo redondeado y el
 * servidor el exacto. Se pasa a 2 decimales (Alegra redondea lo guardado) y se compensa con un movimiento de aproximación.
 */
export function ajusteRedondeo(saldoInicialReal: number): AjusteRedondeo {
  const guardado = Math.floor(saldoInicialReal + 0.5);
  const diferencia = r2(guardado - saldoInicialReal);
  return { guardado, diferencia, tipo: diferencia === 0 ? null : diferencia > 0 ? "out" : "in", monto: Math.abs(diferencia) };
}

export const tieneCentavos = (n: number): boolean => Math.abs(n - Math.round(n)) > 0.004;

// ---------------------------------------------------------------- notas contables por hoja (publicar_notas_ajuste_hojas.py)

export interface CategoriaArbol extends Categoria {
  idParent?: string | null;
}

export interface LineaNota {
  numero: string;
  codigo: string;
  nit: string;
  descripcion: string;
  debit: number;
  credit: number;
}

export interface EntradaDiario {
  id: string;
  debit: number;
  credit: number;
  nit: string;
}

/** Alias de código que traen las hojas de Siigo y que en Alegra son otra cuenta (los mismos de los scripts). */
const ALIAS_NOTAS: Record<string, string> = {
  "2335950101": "23359501", "171028": "17102801", "515520": "51552001", "529910": "52991001", "61": "61010501", "3605": "36050501",
  "246505": "24650501", "510548": "51054805", "521599": "52159901", "53050502": "53059505", "237005": "23700511", "220505": "22050501", "23689001": "24120501",
};
/** Cuentas que Alegra tiene repetidas y NO deben usarse (la 6291 es una Caja general duplicada). */
const RECHAZADAS = new Set(["6291"]);

const norm = (s: string): string => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/\s+/).filter(Boolean).join(" ");

export interface ResultadoCuentaNota {
  id: string | null;
  error: string | null;
  aviso: string | null;
}

/**
 * Cuenta de Alegra para un código de la hoja: la cuenta de movimiento; si es acumulativa, su subcuenta de movimiento
 * del mismo nombre (o la única). Si el código está repetido usa la primera del listado de Alegra y lo avisa.
 */
export function resolverCuentaNota(codigo: string, cats: CategoriaArbol[]): ResultadoCuentaNota {
  const code = ALIAS_NOTAS[codigo] ?? codigo;
  const c = cats.filter((x) => x.status === "active" && String(x.code) === code && !RECHAZADAS.has(String(x.id)));
  if (c.length === 0) return { id: null, error: "cuenta no existe o inactiva", aviso: null };
  const aviso = c.length > 1 ? `El código ${code} está repetido en Alegra (${c.length} cuentas); se usa la de id ${c[0].id}.` : null;
  const cuenta = c[0];
  if (cuenta.use === "movement") return { id: String(cuenta.id), error: null, aviso };
  const hijos = cats.filter((x) => String(x.idParent ?? "") === String(cuenta.id) && x.use === "movement" && x.status === "active");
  let h = hijos.filter((x) => norm(x.name) === norm(cuenta.name));
  if (h.length === 0) {
    h = hijos;
    if (h.length !== 1) return { id: null, error: `acumulativa sin subcuenta única (${h.length})`, aviso: null };
  }
  return { id: String([...h].sort((a, b) => (String(a.code) < String(b.code) ? -1 : 1))[0].id), error: null, aviso };
}

/** Parte un comprobante en trozos cuadrados (débitos = créditos) de unas `n` líneas: Alegra no recibe miles de líneas de una vez. */
export function trozosCuadrados(entradas: EntradaDiario[], n: number, decimales = 2): EntradaDiario[][] {
  const redondear = (x: number) => Math.round((x + Number.EPSILON * Math.sign(x)) * 10 ** decimales) / 10 ** decimales;
  const debitos = entradas.filter((e) => e.debit > 0).map((e) => ({ ...e }));
  const creditos = entradas.filter((e) => e.credit > 0).map((e) => ({ ...e }));
  const eps = 10 ** -decimales / 2;
  const salida: EntradaDiario[][] = [];
  while (debitos.length || creditos.length) {
    const actual: EntradaDiario[] = [];
    let neto = 0;
    while (debitos.length || creditos.length) {
      if (Math.abs(neto) < eps && actual.length >= n) break;
      let cola: EntradaDiario[];
      let campo: "debit" | "credit";
      let otro: "debit" | "credit";
      if (neto <= eps && debitos.length) { cola = debitos; campo = "debit"; otro = "credit"; }
      else if (neto > eps && creditos.length) { cola = creditos; campo = "credit"; otro = "debit"; }
      else if (neto < -eps && debitos.length) { cola = debitos; campo = "debit"; otro = "credit"; }
      else throw new Error("No se puede cuadrar el trozo");
      const e = { ...(cola.shift() as EntradaDiario) };
      if (Math.abs(neto) > eps && Math.abs(neto) < e[campo]) {
        const resto = { ...e };
        resto[campo] = redondear(e[campo] - Math.abs(neto));
        e[campo] = redondear(Math.abs(neto));
        cola.unshift(resto);
      }
      e[otro] = 0;
      actual.push(e);
      neto = redondear(neto + e.debit - e.credit);
    }
    salida.push(actual);
  }
  return salida;
}

/** Agrupa las líneas de la hoja por número de comprobante y comprueba que cada uno cuadre. */
export function comprobantesDeLineas(lineas: LineaNota[], decimales = 2): { numero: string; lineas: LineaNota[]; debitos: number; creditos: number; cuadra: boolean }[] {
  const mapa = new Map<string, LineaNota[]>();
  for (const l of lineas) mapa.set(l.numero, [...(mapa.get(l.numero) ?? []), l]);
  return [...mapa.entries()].map(([numero, ls]) => {
    const debitos = r2(ls.reduce((s, l) => s + l.debit, 0));
    const creditos = r2(ls.reduce((s, l) => s + l.credit, 0));
    return { numero, lineas: ls, debitos, creditos, cuadra: Math.abs(debitos - creditos) < 10 ** -decimales * 5 };
  });
}

// ---------------------------------------------------------------- reclasificación de facturas sincronizadas (reclasificar_sincronizadas_por_factura.py)

/**
 * Cuentas (ids de Alegra de ESTA compañía) del asiento automático que Alegra genera al sellar una factura de venta:
 * ingreso genérico del ítem «Datos iniciales DIAN», INC, IVA generado y Clientes. La reclasificación revierte ese asiento.
 * Si Alegra cambia el asiento de los ítems, estas cuentas deben revisarse (la pantalla las valida contra el plan de cuentas).
 */
export const CUENTAS_AUTOMATICAS = { ingreso: "9164", inc: "8436", iva: "10081", iva19: "10081", clientes: "9621" } as const;
/** id de impuesto de Alegra → de qué clave de la factura sale su monto. */
const IMPUESTOS_FACTURA: Record<string, "inc" | "iva" | "iva19"> = { "12": "inc", "3": "iva", "4": "iva19" };

/** Prefijo de la factura → sede y centro de costo de Alegra (los del script). BLC y TOS se asumen INSTITUCIONAL. */
export const SEDES_FACTURA: { prefijo: string; sede: string; centroCosto: string }[] = [
  { prefijo: "93PS", sede: "TIENDA 93", centroCosto: "1" },
  { prefijo: "DRPS", sede: "EL DORADO", centroCosto: "6" },
  { prefijo: "NGPS", sede: "NOGAL", centroCosto: "9" },
  { prefijo: "TOGO", sede: "AZAHAR TO-GÓ", centroCosto: "7" },
  { prefijo: "BLC", sede: "INSTITUCIONAL", centroCosto: "10" },
  { prefijo: "TOS", sede: "INSTITUCIONAL", centroCosto: "10" },
];

export function sedeDeFactura(doc: string): { sede: string; centroCosto: string | null } {
  const f = SEDES_FACTURA.find((s) => doc.toUpperCase().startsWith(s.prefijo));
  return f ? { sede: f.sede, centroCosto: f.centroCosto } : { sede: "OTRA SEDE", centroCosto: null };
}

/** Redondeo al entero más cercano con empate al par, como round() de Python (los scripts usaban round). */
export function redondearPar(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

export interface FacturaAlegra {
  id: string;
  cliente: string;
  total: number;
  base: number;
  inc: number;
  iva: number;
  iva19: number;
  estado: string;
  sello: string | null;
}

/** Lo que el asiento automático de Alegra asentó para una factura (base, impuestos y total), a partir del JSON de la factura. */
export function analizarFacturaAlegra(j: Record<string, unknown>): { factura: FacturaAlegra | null; error: string | null } {
  const items = (j.items as { tax?: { id?: unknown; amount?: unknown }[] }[] | undefined) ?? [];
  const s: Record<"inc" | "iva" | "iva19", number> = { inc: 0, iva: 0, iva19: 0 };
  for (const it of items) {
    for (const t of it.tax ?? []) {
      const clave = IMPUESTOS_FACTURA[String(t.id)];
      const monto = Number(t.amount ?? 0);
      if (!clave) {
        if (Math.abs(monto) < 0.005) continue; // impuesto de monto 0 (p. ej. IVA Excluido): no genera asiento
        return { factura: null, error: `tiene un impuesto que no se sabe reclasificar (id ${String(t.id)})` };
      }
      s[clave] += monto;
    }
  }
  const imp = { inc: redondearPar(s.inc), iva: redondearPar(s.iva), iva19: redondearPar(s.iva19) };
  const total = redondearPar(Number(j.total));
  const base = redondearPar(Number(j.subtotal));
  const d = total - base - (imp.inc + imp.iva + imp.iva19);
  if (d) {
    if (Math.abs(d) > 3) return { factura: null, error: `el total no cuadra con base e impuestos (diferencia ${d})` };
    const mayor = (["inc", "iva", "iva19"] as const).reduce((a, b) => (imp[b] > imp[a] ? b : a));
    imp[mayor] += d; // el redondeo se asigna al impuesto mayor, como el total de Alegra
  }
  const cliente = (j.client as { id?: unknown } | undefined)?.id;
  if (cliente === undefined) return { factura: null, error: "la factura no tiene cliente" };
  return { factura: { id: String(j.id), cliente: String(cliente), total, base, inc: imp.inc, iva: imp.iva, iva19: imp.iva19, estado: String(j.status ?? ""), sello: ((j.stamp as { legalStatus?: string } | undefined)?.legalStatus) ?? null }, error: null };
}

export type LineaLibro = [cuenta: string, nombre: string, nit: string, nombreTercero: string, debito: number, credito: number];

export interface EntradaReclasificacion {
  id: string;
  debit: number;
  credit: number;
  description: string;
  client?: { id: string };
  costCenter?: { id: string };
}

export interface ContextoReclasificacion {
  /** código PUC → id de cuenta de movimiento en Alegra (null si no existe). */
  cuentaPorCodigo: (codigo: string) => string | null;
  /** NIT (solo dígitos) → id de contacto en Alegra. */
  contactoPorNit: (nit: string) => string | null;
}

/**
 * Comprobante de reclasificación de UNA factura: revierte el asiento automático de Alegra (base, impuestos y Clientes) y
 * asienta el del libro por factura (cuentas exactas). Las líneas de la misma cuenta y tercero se compensan. No toca la factura.
 * Devuelve null si el libro no cuadra (más de 5 pesos) o si una cuenta del libro no existe en Alegra.
 */
export function cuerpoReclasificacion(
  doc: string,
  fecha: string,
  inv: FacturaAlegra,
  lineas: LineaLibro[],
  ctx: ContextoReclasificacion,
): { fecha: string; observaciones: string; entradas: EntradaReclasificacion[]; error: string | null } {
  const { sede, centroCosto } = sedeDeFactura(doc);
  const ent = new Map<string, { cuenta: string; cliente: string | null; de: number; cr: number; desc: string }>();
  const suma = (cuenta: string, de: number, cr: number, cliente: string | null, desc: string) => {
    const k = `${cuenta}|${cliente ?? ""}`;
    const x = ent.get(k) ?? { cuenta, cliente, de: 0, cr: 0, desc };
    x.de += de;
    x.cr += cr;
    ent.set(k, x);
  };
  const cli = inv.cliente;
  suma(CUENTAS_AUTOMATICAS.ingreso, inv.base, 0, cli, "Reversa ingreso asiento automatico Alegra");
  if (inv.inc) suma(CUENTAS_AUTOMATICAS.inc, inv.inc, 0, cli, "Reversa INC asiento automatico Alegra");
  if (inv.iva) suma(CUENTAS_AUTOMATICAS.iva, inv.iva, 0, cli, "Reversa IVA asiento automatico Alegra");
  if (inv.iva19) suma(CUENTAS_AUTOMATICAS.iva19, inv.iva19, 0, cli, "Reversa IVA 19% asiento automatico Alegra");
  suma(CUENTAS_AUTOMATICAS.clientes, 0, inv.total, cli, "Reversa Clientes asiento automatico Alegra");

  const ag = new Map<string, { cuenta: string; nit: string; de: number; cr: number; nombre: string }>();
  for (const [cuenta, nombre, nit, , de, cr] of lineas) {
    const k = `${cuenta}|${nit}`;
    const x = ag.get(k) ?? { cuenta, nit, de: 0, cr: 0, nombre };
    x.de += de;
    x.cr += cr;
    ag.set(k, x);
  }
  const libro: { id: string; de: number; cr: number; cid: string | null; nombre: string }[] = [];
  for (const x of ag.values()) {
    const de = redondearPar(x.de);
    const cr = redondearPar(x.cr);
    if (de === 0 && cr === 0) continue;
    const id = ctx.cuentaPorCodigo(x.cuenta);
    if (!id) return { fecha, observaciones: "", entradas: [], error: `la cuenta ${x.cuenta} del libro no existe en Alegra` };
    libro.push({ id, de, cr, cid: ctx.contactoPorNit(x.nit), nombre: x.nombre });
  }
  const dif = libro.reduce((s, l) => s + l.de, 0) - libro.reduce((s, l) => s + l.cr, 0);
  if (dif) {
    if (Math.abs(dif) > 5) return { fecha, observaciones: "", entradas: [], error: `el libro de la factura no cuadra (diferencia ${dif})` };
    const l = dif > 0 ? libro.reduce((a, b) => (b.cr > a.cr ? b : a)) : libro.reduce((a, b) => (b.de > a.de ? b : a));
    if (dif > 0) l.cr += dif;
    else l.de -= dif;
  }
  for (const l of libro) suma(l.id, l.de, l.cr, l.cid, l.nombre);
  const entradas: EntradaReclasificacion[] = [];
  for (const x of ent.values()) {
    const n = x.de - x.cr;
    if (n === 0) continue; // líneas que se anulan entre sí (p. ej. Clientes de la reversa contra Clientes del libro)
    const e: EntradaReclasificacion = { id: x.cuenta, debit: n > 0 ? n : 0, credit: n < 0 ? -n : 0, description: x.desc };
    if (x.cliente) e.client = { id: x.cliente };
    if (centroCosto) e.costCenter = { id: centroCosto };
    entradas.push(e);
  }
  return { fecha, observaciones: `Reclasificación factura venta ${doc} - ${sede} (libro CTB 2026; no modifica la factura sellada)`, entradas, error: null };
}

/** Acepta "2026-04" o "Abril 2026" y devuelve "2026-04" (o "" si no se reconoce). */
export function mesIso(mes: string): string {
  if (/^\d{4}-\d{2}$/.test(mes)) return mes;
  const N = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const m = mes.trim().toLowerCase().match(/^([a-záéíóú]+)\s+(\d{4})$/);
  const i = m ? N.indexOf(m[1].replace("setiembre", "septiembre")) : -1;
  return m && i >= 0 ? `${m[2]}-${String(i + 1).padStart(2, "0")}` : "";
}
