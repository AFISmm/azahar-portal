// ============================================================================
// DATOS DE EJEMPLO (modo demo) de las pantallas que envían a Alegra y de las listas de archivos importados.
// Todo es inventado y vive en memoria: ninguna acción envía nada a Alegra ni guarda nada. Las pantallas que lo usan
// muestran la insignia DEMO. Con el backend activo (VITE_ENABLE_BACKEND=true) este archivo no se usa.
// ============================================================================

import { ContableError } from "./contableApi"; // las pantallas reconocen este error (409 = reintentar); el ciclo de importación es inocuo: solo se usa al ejecutar
import type {
  CuentaBancariaAlegra, DestinoEnvio, DiaReclasif, EstadoMesAlegra, EstadoReclasif, FilasLote, LoteImportado, MesEnviado, ParametrosNota,
  PlanEnvio, PlanNota, ResultadoLote, ResultadoNota,
} from "./contableApi";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

type Fila = Record<string, string>;

// ---------------------------------------------------------------- archivos importados de ejemplo

const ENC_EXTRACTO = ["Fecha", "Descripción", "Débito", "Crédito", "Saldo"];
const MAPEO_EXTRACTO = { fecha: "Fecha", descripcion: "Descripción", debito: "Débito", credito: "Crédito", saldo: "Saldo" };
const ENC_COMPROBANTE = ["Fecha", "Número", "Cuenta", "Descripción", "NIT", "Débito", "Crédito"];
const MAPEO_COMPROBANTE = { fecha: "Fecha", numero: "Número", cuenta: "Cuenta", descripcion: "Descripción", nit: "NIT", debito: "Débito", credito: "Crédito" };

function extracto(saldoInicial: number, movs: [string, string, number, number][]): Fila[] {
  let saldo = saldoInicial;
  return movs.map(([fecha, desc, deb, cre]) => {
    saldo = r2(saldo - deb + cre);
    return { Fecha: fecha, Descripción: desc, Débito: deb ? String(deb) : "", Crédito: cre ? String(cre) : "", Saldo: String(saldo) };
  });
}

const FILAS_7043 = extracto(3181759.54, [
  ["2026-09-01", "ABONO VENTAS TARJETA (EJEMPLO)", 0, 1_850_000],
  ["2026-09-02", "COBRO PAGO PROVEEDORES", 7_140, 0],
  ["2026-09-02", "PAGO PROVEEDOR EJEMPLO S.A.S.", 1_250_000, 0],
  ["2026-09-03", "ABONO VENTAS TARJETA (EJEMPLO)", 0, 2_100_000],
  ["2026-09-05", "COMISION DATAFONO", 38_500, 0],
  ["2026-09-08", "TRANSFERENCIA RECIBIDA CLIENTE EJEMPLO", 0, 640_000],
  ["2026-09-10", "PAGO SERVICIOS PUBLICOS (EJEMPLO)", 418_900, 0],
  ["2026-09-12", "ABONO VENTAS TARJETA (EJEMPLO)", 0, 2_480_000],
  ["2026-09-15", "PAGO NOMINA QUINCENA (EJEMPLO)", 3_900_000, 0],
  ["2026-09-18", "ABONO VENTAS TARJETA (EJEMPLO)", 0, 1_920_000],
  ["2026-09-24", "GRAVAMEN MOVIMIENTOS FINANCIEROS", 21_300, 0],
  ["2026-09-30", "ABONO VENTAS TARJETA (EJEMPLO)", 0, 2_300_000],
]);

const FILAS_0590 = extracto(1_537_447.3, [
  ["2026-09-01", "PAGO QR CLIENTE EJEMPLO", 0, 27_760],
  ["2026-09-01", "COMISION BANCARIA", 1_500, 0],
  ["2026-09-04", "TRANSFERENCIA PROVEEDOR EJEMPLO", 450_000, 0],
  ["2026-09-09", "PAGO QR CLIENTE EJEMPLO", 0, 45_889],
  ["2026-09-16", "ABONO TECNIPAGOS (EJEMPLO)", 0, 2_879_630],
  ["2026-09-30", "INTERESES GANADOS", 0, 1_049],
]);

const lineasNota = (num: number, lineas: [string, string, string, number, number][]): Fila[] =>
  lineas.map(([cuenta, desc, nit, deb, cre]) => ({ Fecha: "2026-12-31", Número: String(num), Cuenta: cuenta, Descripción: desc, NIT: nit, Débito: String(deb), Crédito: String(cre) }));

const FILAS_NOTA: Fila[] = [
  ...lineasNota(1, [
    ["11050501", "Ajuste saldo inicial (ejemplo)", "", 5_413_000, 0],
    ["13050501", "Ajuste clientes (ejemplo)", "900000001", 1_200_000, 0],
    ["22050501", "Ajuste proveedores (ejemplo)", "900000002", 0, 3_100_000],
    ["29959505", "Cuenta puente de ajuste (ejemplo)", "", 0, 3_513_000],
  ]),
  ...lineasNota(2, [
    ["23359505", "Ajuste costos por pagar (ejemplo)", "900000003", 980_000, 0],
    ["53059505", "Gastos bancarios (ejemplo)", "", 20_000, 0],
    ["29959505", "Cuenta puente de ajuste (ejemplo)", "", 0, 1_000_000],
  ]),
  ...lineasNota(3, [
    ["13551803", "Retención ICA (ejemplo)", "860002964", 74_100, 0],
    ["11050502", "Caja tarjetas (ejemplo)", "", 0, 74_100],
  ]),
];

/** Libro por factura de ejemplo: 11 facturas de dos días de octubre. Cada una: Caja tarjetas Db; ingreso e INC Cr. */
function libroFacturas(): Fila[] {
  const dias: [string, string, number][] = [["2026-10-05", "93PS4000", 6], ["2026-10-06", "DRPS5000", 5]];
  const filas: Fila[] = [];
  for (const [fecha, pref, n] of dias) {
    for (let i = 1; i <= n; i++) {
      const total = 32_000 + i * 6_500;
      const inc = Math.round((total / 1.08) * 0.08);
      const doc = `${pref}${String(i).padStart(2, "0")}`;
      const base = { Fecha: fecha, Número: doc, NIT: "222222222222" };
      filas.push({ ...base, Cuenta: "11050502", Descripción: "PAGOS CON TARJETA (ejemplo)", Débito: String(total), Crédito: "0" });
      filas.push({ ...base, Cuenta: "41401501", Descripción: "COMBOS 8% (ejemplo)", Débito: "0", Crédito: String(total - inc) });
      filas.push({ ...base, Cuenta: "24650501", Descripción: "IMPUESTO AL CONSUMO (ejemplo)", Débito: "0", Crédito: String(inc) });
    }
  }
  return filas;
}
const FILAS_LIBRO = libroFacturas();

const lote = (id: string, nombre: string, destino: LoteImportado["destino"], encabezados: string[], mapeo: Record<string, string>, filas: number, cuentaBanco: string | null = null): LoteImportado => ({
  id, nombreArchivo: nombre, formato: "xlsx", destino, sugeridoIa: destino, confianza: 0.95, filas, cuentaBanco, encabezados, mapeo, creadoPor: "Usuario DEMO", creadoEn: "2026-12-01T15:00:00.000Z",
});

const FILAS_COMPRAS: Fila[] = [
  { Fecha: "2026-09-02", Factura: "FC-1001", Proveedor: "PROVEEDOR EJEMPLO S.A.S.", NIT: "900000002", Total: "1250000", Retefuente: "31250" },
  { Fecha: "2026-09-10", Factura: "FC-1002", Proveedor: "SERVICIOS EJEMPLO LTDA", NIT: "900000004", Total: "418900", Retefuente: "0" },
];
const FILAS_VENTAS: Fila[] = [
  { Fecha: "2026-10-05", Factura: "93PS400001", Cliente: "CONSUMIDOR FINAL (ejemplo)", NIT: "222222222222", Total: "39000" },
  { Fecha: "2026-10-05", Factura: "93PS400002", Cliente: "CONSUMIDOR FINAL (ejemplo)", NIT: "222222222222", Total: "45500" },
];
const FILAS_TERCEROS: Fila[] = [
  { NIT: "900000001", Nombre: "CLIENTE EJEMPLO S.A.S.", Tipo: "cliente", Correo: "cliente@ejemplo.test" },
  { NIT: "900000002", Nombre: "PROVEEDOR EJEMPLO S.A.S.", Tipo: "proveedor", Correo: "proveedor@ejemplo.test" },
  { NIT: "900000003", Nombre: "TRANSPORTES EJEMPLO LTDA", Tipo: "proveedor", Correo: "" },
];
const FILAS_CATALOGO: Fila[] = [
  { Nombre: "Café de origen 250 g (ejemplo)", SKU: "CAF-250", Precio: "28000", IVA: "5%" },
  { Nombre: "Tote Bag Colombia (ejemplo)", SKU: "TOTE-01", Precio: "45000", IVA: "19%" },
];

export const LOTES_DEMO: LoteImportado[] = [
  lote("demo-extracto-7043", "Extracto Davivienda 7043 sep 2026 (DEMO).xlsx", "extracto", ENC_EXTRACTO, MAPEO_EXTRACTO, FILAS_7043.length, "Davivienda 7043 (DEMO)"),
  lote("demo-extracto-0590", "Extracto Bancolombia 0590 sep 2026 (DEMO).xlsx", "extracto", ENC_EXTRACTO, MAPEO_EXTRACTO, FILAS_0590.length, "Bancolombia 0590 (DEMO)"),
  lote("demo-nota-ajuste", "Nota de ajuste 2025 (DEMO).xlsx", "comprobante", ENC_COMPROBANTE, MAPEO_COMPROBANTE, FILAS_NOTA.length),
  lote("demo-libro-facturas", "Libro por factura oct 2026 (DEMO).xlsx", "comprobante", ENC_COMPROBANTE, MAPEO_COMPROBANTE, FILAS_LIBRO.length),
  lote("demo-compras", "Facturas de compra sep 2026 (DEMO).xlsx", "factura-compra", ["Fecha", "Factura", "Proveedor", "NIT", "Total", "Retefuente"], { fecha: "Fecha", numero: "Factura", tercero: "Proveedor", nit: "NIT", total: "Total", retefuente: "Retefuente" }, FILAS_COMPRAS.length),
  lote("demo-ventas", "Facturas de venta oct 2026 (DEMO).xlsx", "factura-venta", ["Fecha", "Factura", "Cliente", "NIT", "Total"], { fecha: "Fecha", numero: "Factura", tercero: "Cliente", nit: "NIT", total: "Total" }, FILAS_VENTAS.length),
  lote("demo-terceros", "Terceros nuevos (DEMO).xlsx", "tercero", ["NIT", "Nombre", "Tipo", "Correo"], { nit: "NIT", nombre: "Nombre", tipo: "Tipo", correo: "Correo" }, FILAS_TERCEROS.length),
  lote("demo-catalogo", "Catálogo de productos (DEMO).xlsx", "catalogo", ["Nombre", "SKU", "Precio", "IVA"], { nombre: "Nombre", sku: "SKU", precio: "Precio", iva: "IVA" }, FILAS_CATALOGO.length),
];

const FILAS_POR_LOTE: Record<string, Fila[]> = {
  "demo-extracto-7043": FILAS_7043,
  "demo-extracto-0590": FILAS_0590,
  "demo-nota-ajuste": FILAS_NOTA,
  "demo-libro-facturas": FILAS_LIBRO,
  "demo-compras": FILAS_COMPRAS,
  "demo-ventas": FILAS_VENTAS,
  "demo-terceros": FILAS_TERCEROS,
  "demo-catalogo": FILAS_CATALOGO,
};

export const importacionesDemo = (destino?: string): LoteImportado[] => LOTES_DEMO.filter((l) => !destino || l.destino === destino);

export function filasDeLoteDemo(id: string, pagina: number, q: string, desde: string, hasta: string): FilasLote {
  const l = LOTES_DEMO.find((x) => x.id === id);
  if (!l) throw new ContableError(404, "No existe esa importación de ejemplo.");
  const fechaCol = l.mapeo.fecha;
  const filtradas = (FILAS_POR_LOTE[id] ?? []).filter(
    (f) => (!q || JSON.stringify(f).toLowerCase().includes(q.toLowerCase())) && (!fechaCol || ((!desde || f[fechaCol] >= desde) && (!hasta || f[fechaCol] <= hasta))),
  );
  const tam = 50;
  return {
    importacion: { id: l.id, nombreArchivo: l.nombreArchivo, destino: l.destino, encabezados: l.encabezados, mapeo: l.mapeo, filas: l.filas },
    total: filtradas.length,
    pagina,
    paginas: Math.max(1, Math.ceil(filtradas.length / tam)),
    filas: filtradas.slice((pagina - 1) * tam, pagina * tam).map((f, i) => ({ ...f, n: (pagina - 1) * tam + i + 1 }) as unknown as FilasLote["filas"][number]),
  };
}

// ---------------------------------------------------------------- Enviar a Alegra (conciliación)

const cuentasEstado: Record<string, CuentaBancariaAlegra> = {
  "11": { id: "11", nombre: "BANCOLOMBIA 0590 (DEMO)", numero: "4000000590", tipo: "bank", saldoInicial: 1_537_447.3, fechaSaldoInicial: "2026-03-31", decimales: "2" },
  "13": { id: "13", nombre: "DAVIVIENDA 7043 (DEMO)", numero: "006169997043", tipo: "bank", saldoInicial: 3_181_759.54, fechaSaldoInicial: "2026-03-31", decimales: "0" },
  "16": { id: "16", nombre: "BANCO BOGOTA 0012 (DEMO)", numero: "981250012", tipo: "bank", saldoInicial: 22_670_717, fechaSaldoInicial: "2026-03-31", decimales: "2" },
};

interface MesDemo extends MesEnviado {
  total: number;
}
const mesesEnvio = new Map<string, MesDemo>();
const claveMes = (fuente: string, mes: string) => `${fuente}|${mes}`;
const semilla = (fuente: string, mes: string, cuenta: string, creados: number, estado: EstadoMesAlegra, saldo: number) =>
  mesesEnvio.set(claveMes(fuente, mes), { fuente, mes, cuenta, agrupar: false, estado, conciliacionId: estado === "cerrada" ? "DEMO-1" : null, saldoBancario: saldo, creados, total: creados, actualizado: "2026-12-01T15:00:00.000Z" });
semilla("demo-extracto-7043", "2026-07", "13", 55, "cerrada", 77_094.2);
semilla("demo-extracto-7043", "2026-08", "13", 37, "cerrada", 3_181_759.54);

const extractoDe = (fuente: string): Fila[] => (fuente === "demo-extracto-7043" ? FILAS_7043 : FILAS_0590);

export const alegraDemo = {
  cuentasBancarias: async (): Promise<CuentaBancariaAlegra[]> => Object.values(cuentasEstado),

  estado: async (): Promise<MesEnviado[]> => [...mesesEnvio.values()].sort((a, b) => (a.mes < b.mes ? -1 : 1)),

  plan: async (d: DestinoEnvio, agrupar: boolean): Promise<PlanEnvio> => {
    await esperar(300);
    const cuenta = cuentasEstado[d.cuenta];
    if (!cuenta) throw new ContableError(404, "Esa cuenta bancaria no existe en la demostración.");
    const movs = extractoDe(d.fuente).filter((f) => f.Fecha.startsWith(d.mes));
    const entradas = r2(movs.reduce((s, f) => s + Number(f.Crédito || 0), 0));
    const salidas = r2(movs.reduce((s, f) => s + Number(f.Débito || 0), 0));
    const primero = movs[0];
    const saldoInicial = primero ? r2(Number(primero.Saldo) + Number(primero.Débito || 0) - Number(primero.Crédito || 0)) : null;
    const saldoFinal = saldoInicial === null ? null : r2(saldoInicial - salidas + entradas);
    const grupos = new Set(movs.map((f) => `${f.Fecha}|${f.Crédito ? "in" : "out"}`)).size;
    const aEnviar = agrupar ? grupos : movs.length;
    const m = mesesEnvio.get(claveMes(d.fuente, d.mes));
    const alertas: PlanEnvio["alertas"] = [];
    if (movs.length === 0) alertas.push({ nivel: "roja", codigo: "sin-movimientos", mensaje: "El extracto no tiene movimientos con fecha en ese mes. (En esta demostración el ejemplo trae movimientos de 2026-09.)" });
    const ajuste = saldoInicial !== null && cuenta.decimales === "0" && Math.abs(saldoInicial - Math.round(saldoInicial)) > 0.004 ? { guardado: Math.floor(saldoInicial + 0.5), diferencia: r2(Math.floor(saldoInicial + 0.5) - saldoInicial), tipo: (Math.floor(saldoInicial + 0.5) > saldoInicial ? "out" : "in") as "in" | "out", monto: Math.abs(r2(Math.floor(saldoInicial + 0.5) - saldoInicial)) } : null;
    if (ajuste) alertas.push({ nivel: "amarilla", codigo: "precision-cero", mensaje: `La cuenta tiene 0 decimales y el saldo inicial del extracto es ${saldoInicial}. Así no cierra la conciliación. Se puede pasar a 2 decimales (el saldo inicial en Alegra queda en ${ajuste.guardado}) y compensar con un ${ajuste.tipo === "out" ? "egreso" : "ingreso"} de ${ajuste.monto}.` });
    alertas.push({ nivel: "amarilla", codigo: "sin-detector", mensaje: "El portal no puede ver pagos cargados antes por otros medios (scripts u otra persona). Si este mes ya se cargó así, NO lo cargues otra vez: se duplicaría." });
    return {
      resumen: {
        movimientos: movs.length, aEnviar, yaCreados: m?.creados ?? 0, entradas, salidas, saldoInicial, saldoFinal,
        cuenta: { id: cuenta.id, nombre: cuenta.nombre, decimales: cuenta.decimales, saldoInicial: cuenta.saldoInicial },
        estado: m?.estado ?? null, conciliacionId: m?.conciliacionId ?? null,
      },
      ajusteRedondeo: ajuste,
      alertas,
      bloqueado: alertas.some((a) => a.nivel === "roja"),
    };
  },

  crearPagos: async (d: DestinoEnvio, agrupar: boolean, max = 3): Promise<ResultadoLote> => {
    await esperar(450);
    const p = await alegraDemo.plan(d, agrupar);
    const total = p.resumen.aEnviar;
    const previo = mesesEnvio.get(claveMes(d.fuente, d.mes));
    const creados = Math.min(total, (previo?.creados ?? 0) + Math.max(1, max));
    mesesEnvio.set(claveMes(d.fuente, d.mes), {
      fuente: d.fuente, mes: d.mes, cuenta: d.cuenta, agrupar, estado: creados >= total ? "cargada" : "abierta", conciliacionId: null, saldoBancario: null, creados, total, actualizado: new Date().toISOString(),
    });
    return { total, creados, pendientes: total - creados, sinTercero: 1, errores: [], espera: false, completo: creados >= total };
  },

  ajusteRedondeo: async (d: DestinoEnvio) => {
    await esperar(500);
    const c = cuentasEstado[d.cuenta];
    if (c) c.decimales = "2";
    return { ajuste: { tipo: "out" as const, monto: 0.2, pagoId: "DEMO-7990" }, saldoInicialEnAlegra: Math.floor((c?.saldoInicial ?? 0) + 0.5) };
  },

  crearBorrador: async (d: DestinoEnvio, saldoBancario: number) => {
    await esperar(600);
    const m = mesesEnvio.get(claveMes(d.fuente, d.mes));
    if (!m) throw new ContableError(404, "Este mes todavía no se cargó.");
    mesesEnvio.set(claveMes(d.fuente, d.mes), { ...m, estado: "borrador", conciliacionId: "DEMO-2", saldoBancario, actualizado: new Date().toISOString() });
    return { conciliacionId: "DEMO-2", pagos: m.creados };
  },

  borradorEstado: async (fuente: string, mes: string) => {
    const m = mesesEnvio.get(claveMes(fuente, mes));
    return { conciliacionId: m?.conciliacionId ?? "DEMO-2", estadoAlegra: "draft" as string | null, fecha: `${mes}-30` };
  },

  anularPagos: async (fuente: string, mes: string) => {
    await esperar(250);
    mesesEnvio.delete(claveMes(fuente, mes));
    return { anulados: 1, quedan: 0, errores: [] as { clave: string; mensaje: string }[] };
  },

  marcarCierre: async (fuente: string, mes: string, cerrado: boolean) => {
    const m = mesesEnvio.get(claveMes(fuente, mes));
    if (!m) throw new ContableError(404, "Este mes no está en la demostración.");
    mesesEnvio.set(claveMes(fuente, mes), { ...m, estado: cerrado ? "cerrada" : "borrador" });
    return {};
  },
};

// ---------------------------------------------------------------- Publicar nota en Alegra

let tercerosSincronizados = 0;
const notasEstado = new Map<string, { creados: number; fecha: string; marca: string; lineas: number }>();

function comprobantesDe(id: string): { numero: string; lineas: number; debitos: number; creditos: number }[] {
  const mapa = new Map<string, { lineas: number; debitos: number; creditos: number }>();
  for (const f of FILAS_POR_LOTE[id] ?? []) {
    const m = mapa.get(f.Número) ?? { lineas: 0, debitos: 0, creditos: 0 };
    m.lineas++;
    m.debitos = r2(m.debitos + Number(f.Débito || 0));
    m.creditos = r2(m.creditos + Number(f.Crédito || 0));
    mapa.set(f.Número, m);
  }
  return [...mapa.entries()].map(([numero, v]) => ({ numero, ...v }));
}

export const notasDemo = {
  contactosEstado: async () => ({ sincronizados: tercerosSincronizados, ultima: tercerosSincronizados ? "2026-12-02T14:00:00.000Z" : null }),

  sincronizarContactos: async (inicio: number) => {
    await esperar(350);
    const siguiente = inicio + 60;
    tercerosSincronizados = Math.min(240, siguiente);
    return { siguiente, leidos: 60, fin: siguiente >= 240, sincronizados: tercerosSincronizados };
  },

  plan: async (id: string, lineasPorTrozo: number): Promise<PlanNota> => {
    await esperar(300);
    const l = LOTES_DEMO.find((x) => x.id === id);
    if (!l || l.destino !== "comprobante") throw new ContableError(404, "Esa hoja de ejemplo no existe.");
    const comps = comprobantesDe(id).map((c) => ({ ...c, cuadra: Math.abs(c.debitos - c.creditos) < 0.05, trozos: Math.ceil(c.lineas / lineasPorTrozo) }));
    const nits = new Set((FILAS_POR_LOTE[id] ?? []).map((f) => f.NIT).filter(Boolean));
    const st = notasEstado.get(id);
    const fechas = new Set((FILAS_POR_LOTE[id] ?? []).map((f) => f.Fecha));
    const alertas: PlanNota["alertas"] = [];
    if (nits.size && tercerosSincronizados === 0) alertas.push({ nivel: "roja", codigo: "terceros-sin-sincronizar", mensaje: "La hoja trae NIT y todavía no se han sincronizado los terceros de Alegra. Sincronízalos primero; si no, las líneas saldrían sin tercero." });
    else if (nits.size) alertas.push({ nivel: "amarilla", codigo: "nit-sin-contacto", mensaje: "1 NIT de la hoja no existe como contacto en Alegra (ej. 900000003): esas líneas se publican sin tercero." });
    if (fechas.size > 1) alertas.push({ nivel: "amarilla", codigo: "fechas-distintas", mensaje: `La hoja trae ${fechas.size} fechas distintas; todo se publica con la fecha que elijas abajo.` });
    alertas.push({ nivel: "amarilla", codigo: "periodo", mensaje: "Si el período de la fecha está cerrado en Alegra, Alegra rechaza el comprobante (hay que reabrirlo en Alegra antes)." });
    alertas.push({ nivel: "amarilla", codigo: "sin-detector", mensaje: "El portal no puede ver comprobantes publicados antes por otros medios. Si esta hoja ya se publicó con scripts, NO la publiques otra vez." });
    const trozos = comps.reduce((s, c) => s + c.trozos, 0);
    return {
      hoja: { id, nombre: l.nombreArchivo },
      resumen: {
        lineas: (FILAS_POR_LOTE[id] ?? []).length, comprobantes: comps.length, debitos: r2(comps.reduce((s, c) => s + c.debitos, 0)), creditos: r2(comps.reduce((s, c) => s + c.creditos, 0)),
        nitDistintos: nits.size, nitSinContacto: tercerosSincronizados ? 1 : 0, trozos, trozosCreados: st?.creados ?? 0,
        fechaSugerida: [...fechas][0] ?? null, lineasPorTrozo, carga: st ? { fecha: st.fecha, marca: st.marca, lineas: st.lineas } : null,
      },
      comprobantes: comps,
      alertas,
      bloqueado: alertas.some((a) => a.nivel === "roja"),
    };
  },

  publicar: async (p: ParametrosNota): Promise<ResultadoNota> => {
    await esperar(500);
    const plan = await notasDemo.plan(p.lote, p.lineas);
    const total = plan.resumen.trozos;
    const creados = Math.min(total, (notasEstado.get(p.lote)?.creados ?? 0) + 1);
    notasEstado.set(p.lote, { creados, fecha: p.fecha, marca: p.marca, lineas: p.lineas });
    return { completo: creados >= total, creados, total, comprobante: String(creados), parte: 1, de: 1, sinTercero: 2, errores: [] };
  },

  anular: async (lote: string) => {
    await esperar(300);
    const st = notasEstado.get(lote);
    if (!st || st.creados === 0) return { anulados: 0, quedan: 0, errores: [] as { clave: string; mensaje: string }[] };
    const creados = st.creados - 1;
    if (creados === 0) notasEstado.delete(lote);
    else notasEstado.set(lote, { ...st, creados });
    return { anulados: 1, quedan: creados, errores: [] as { clave: string; mensaje: string }[] };
  },
};

// ---------------------------------------------------------------- Reclasificar facturas

const DIAS_RECLASIF: { dia: string; facturas: number; yaConScripts: boolean; conProblema: boolean }[] = [
  { dia: "2026-09-16", facturas: 41, yaConScripts: true, conProblema: false },
  { dia: "2026-10-05", facturas: 6, yaConScripts: false, conProblema: false },
  { dia: "2026-10-06", facturas: 5, yaConScripts: false, conProblema: true },
];
const reclasifEstado = new Map<string, { preparadas: number; creadas: number; verificadas: number; problemaResuelto: boolean }>();
const claveDia = (lote: string, dia: string) => `${lote}|${dia}`;
const diaInfo = (dia: string) => {
  const d = DIAS_RECLASIF.find((x) => x.dia === dia);
  if (!d) throw new ContableError(404, "Ese día no está en la hoja de ejemplo.");
  return d;
};
const estadoDia = (lote: string, dia: string) => reclasifEstado.get(claveDia(lote, dia)) ?? { preparadas: 0, creadas: 0, verificadas: 0, problemaResuelto: false };

export const reclasifDemo = {
  dias: async (lote: string): Promise<{ corte: string; dias: DiaReclasif[] }> => ({
    corte: "2026-09-17",
    dias: DIAS_RECLASIF.map((d) => ({ dia: d.dia, facturas: d.facturas, preparadas: estadoDia(lote, d.dia).preparadas, publicadas: estadoDia(lote, d.dia).creadas, yaConScripts: d.yaConScripts })),
  }),

  estado: async (lote: string, dia: string): Promise<EstadoReclasif> => {
    await esperar(200);
    const d = diaInfo(dia);
    const e = estadoDia(lote, dia);
    const problemas = d.conProblema && !e.problemaResuelto && e.preparadas >= d.facturas ? 1 : 0;
    const leidas = e.preparadas;
    const alertas: EstadoReclasif["alertas"] = [];
    if (d.yaConScripts) alertas.push({ nivel: "roja", codigo: "ya-con-scripts", mensaje: "Hasta el 2026-09-17 la reclasificación ya se hizo con scripts: no se repite." });
    if (problemas) alertas.push({ nivel: "roja", codigo: "problemas", mensaje: "1 factura(s) con problema (no existen en Alegra, tienen un impuesto raro o el libro no cuadra). Corrígelas antes de publicar." });
    if (leidas < d.facturas) alertas.push({ nivel: "amarilla", codigo: "faltan-por-preparar", mensaje: `Faltan ${d.facturas - leidas} de ${d.facturas} facturas por leer en Alegra.` });
    alertas.push({ nivel: "amarilla", codigo: "sin-detector", mensaje: "El portal no puede ver reclasificaciones hechas antes por otros medios. Si estas facturas ya se reclasificaron con scripts, NO las publiques otra vez." });
    alertas.push({ nivel: "amarilla", codigo: "cuentas-automaticas", mensaje: "Se asume que el asiento automático de Alegra usa las cuentas 9164, 8436, 10081, 9621 (ingreso genérico, INC, IVA, Clientes). Si cambió, la reversa quedaría mal." });
    const por: Record<string, number> = {};
    if (problemas) por.problema = problemas;
    const preparadasOk = leidas - problemas - e.creadas;
    if (preparadasOk > 0) por.preparada = preparadasOk;
    if (e.creadas > 0) por.creado = e.creadas;
    const ok = Math.max(0, leidas - problemas);
    return {
      dia, facturas: d.facturas, porEstado: por, preparadas: leidas, completo: leidas >= d.facturas,
      totales: { total: ok * 45_000, base: Math.round(ok * 45_000 / 1.08), inc: Math.round(ok * 45_000 - ok * 45_000 / 1.08), iva: 0 },
      problemas: problemas ? [{ doc: "DRPS500005", mensaje: "no existe como factura en Alegra (no sincronizada)" }] : [],
      alertas, bloqueado: alertas.some((a) => a.nivel === "roja"),
    };
  },

  preparar: async (lote: string, dia: string, reintentar: boolean) => {
    await esperar(450);
    const d = diaInfo(dia);
    if (d.yaConScripts) throw new ContableError(409, "Hasta el 2026-09-17 la reclasificación ya se hizo con scripts: el portal no la repite para no duplicarla.");
    const e = estadoDia(lote, dia);
    const preparadas = Math.min(d.facturas, e.preparadas + 3);
    reclasifEstado.set(claveDia(lote, dia), { ...e, preparadas, problemaResuelto: e.problemaResuelto || (reintentar && preparadas >= d.facturas) });
    return { preparadas, total: d.facturas, fin: preparadas >= d.facturas };
  },

  publicar: async (lote: string, dia: string): Promise<{ completo: boolean; creadas: number; total: number; enCurso?: number; errores: { clave: string; mensaje: string }[]; espera?: boolean }> => {
    await esperar(350);
    const d = diaInfo(dia);
    const e = estadoDia(lote, dia);
    if (e.preparadas < d.facturas) throw new ContableError(409, `Faltan ${d.facturas - e.preparadas} facturas por leer en Alegra. Termina «Preparar el día» antes de publicar.`);
    if (d.conProblema && !e.problemaResuelto) throw new ContableError(409, "Hay 1 factura(s) con problema. Corrígelas antes de publicar.");
    const creadas = Math.min(d.facturas, e.creadas + 1);
    reclasifEstado.set(claveDia(lote, dia), { ...e, creadas });
    return { completo: creadas >= d.facturas, creadas, total: d.facturas, enCurso: 0, errores: [] as { clave: string; mensaje: string }[] };
  },

  verificar: async (lote: string, dia: string) => {
    await esperar(300);
    const e = estadoDia(lote, dia);
    reclasifEstado.set(claveDia(lote, dia), { ...e, verificadas: e.creadas });
    return { verificados: e.creadas - e.verificadas, pendientes: 0, malos: [] as { doc: string; mensaje: string }[] };
  },

  anular: async (lote: string, dia: string) => {
    await esperar(250);
    const e = estadoDia(lote, dia);
    if (e.creadas === 0) return { anulados: 0, quedan: 0, errores: [] as { clave: string; mensaje: string }[] };
    reclasifEstado.set(claveDia(lote, dia), { ...e, creadas: e.creadas - 1, verificadas: Math.min(e.verificadas, e.creadas - 1) });
    return { anulados: 1, quedan: e.creadas - 1, errores: [] as { clave: string; mensaje: string }[] };
  },
};
