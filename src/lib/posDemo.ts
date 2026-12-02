// POS en modo demo: catálogo y pedidos de EJEMPLO en memoria. Nada se envía ni se guarda; se reinicia al
// recargar la página. Replica las reglas de api/_lib/pos.ts (totales, modificadores, cocina, pagos).
import {
  PosError,
  type CatalogoPos,
  type EstadoCocinaPos,
  type LineaPos,
  type PagoInput,
  type PagoPos,
  type PedidoPos,
  type ProductoPos,
  type TotalesPos,
} from "./posApi";

const TASA = 0.08;
const pausa = () => new Promise((r) => setTimeout(r, 120));
const copia = <T,>(x: T): T => structuredClone(x);
const hace = (min: number) => new Date(Date.now() - min * 60000).toISOString();

const mod = (id: string, nombre: string, precioDelta = 0) => ({ id, nombre, precioDelta, disponible: true, tipo: "opcion" });

const TAMANO = { id: "g-tam", nombre: "Tamaño", min: 1, max: 1, obligatorio: true, modificadores: [mod("m-12", "12 oz"), mod("m-16", "16 oz", 1500)] };
const LECHE = { id: "g-leche", nombre: "Leche", min: 0, max: 1, obligatorio: false, modificadores: [mod("m-ent", "Entera"), mod("m-del", "Deslactosada"), mod("m-avena", "Avena", 2000)] };
const EXTRAS = { id: "g-extra", nombre: "Extras", min: 0, max: 2, obligatorio: false, modificadores: [mod("m-shot", "Shot extra de espresso", 2500), mod("m-vain", "Jarabe de vainilla", 1500)] };

const prod = (id: string, categoriaId: string, nombre: string, descripcion: string, precioBase: number, grupos: ProductoPos["grupos"] = [], disponible = true): ProductoPos => ({
  id, categoriaId, nombre, descripcion, precioBase, gravable: true, disponible, grupos,
});

const CATALOGO: CatalogoPos = {
  config: { tasaImpuesto: TASA, flujoPedido: "pagarDespues" },
  categorias: [
    { id: "c-cafe", nombre: "Café" },
    { id: "c-frio", nombre: "Bebidas frías" },
    { id: "c-panaderia", nombre: "Panadería" },
  ],
  productos: [
    prod("p-americano", "c-cafe", "Americano", "Espresso largo con agua caliente.", 6500, [TAMANO, EXTRAS]),
    prod("p-capuchino", "c-cafe", "Capuchino", "Espresso con leche texturizada y espuma.", 9000, [TAMANO, LECHE, EXTRAS]),
    prod("p-latte", "c-cafe", "Latte", "Espresso suave con mucha leche.", 9500, [TAMANO, LECHE, EXTRAS]),
    prod("p-espresso", "c-cafe", "Espresso", "Doble, de origen Azahar.", 5500),
    prod("p-frappe", "c-frio", "Frappé de café", "Café frío licuado con hielo y crema.", 13500, [TAMANO, LECHE]),
    prod("p-coldbrew", "c-frio", "Cold brew", "Café de extracción en frío, 12 horas.", 11000, [TAMANO]),
    prod("p-limonada", "c-frio", "Limonada de coco", "Cremosa y bien fría.", 10500, [], false),
    prod("p-croissant", "c-panaderia", "Croissant de mantequilla", "Horneado cada mañana.", 7500),
    prod("p-pandebono", "c-panaderia", "Pan de bono", "Con queso, recién salido.", 3500),
    prod("p-brownie", "c-panaderia", "Brownie de chocolate", "Con nueces.", 8000),
  ],
};

let seq = 0;
const nuevoId = (p: string) => `${p}-demo-${++seq}`;

function totales(p: PedidoPos & { descuentoTotal: number }): TotalesPos {
  const vivas = p.lineas.filter((l) => !l.anulada);
  const subtotal = vivas.reduce((s, l) => s + l.subtotalLinea, 0);
  const descuento = Math.min(Math.max(p.descuentoTotal, 0), subtotal);
  const baseGravable = subtotal > 0 ? subtotal - descuento : 0; // todo el catálogo demo es gravable
  const impuesto = Math.round(baseGravable * TASA);
  const aprobados = p.pagos.filter((x) => x.estado === "aprobado");
  const propina = aprobados.reduce((s, x) => s + x.propina, 0);
  const pagado = aprobados.reduce((s, x) => s + x.monto, 0);
  const mercancia = subtotal - descuento + impuesto;
  return { subtotal, descuento, impuesto, propina, total: mercancia + propina, pagado, saldoPendiente: mercancia - pagado };
}

type PedidoInterno = PedidoPos & { descuentoTotal: number };

const productos = new Map<string, ProductoPos>(CATALOGO.productos.map((p) => [p.id, { ...p }]));
let pedidosDemo: PedidoInterno[] = [];
let numero = 0;

function linea(productoId: string, cantidad: number, modIds: string[], notas = "", estadoCocina: EstadoCocinaPos = "recibido"): LineaPos {
  const p = productos.get(productoId)!;
  const mods = p.grupos.flatMap((g) => g.modificadores).filter((m) => modIds.includes(m.id));
  const unitario = p.precioBase + mods.reduce((s, m) => s + m.precioDelta, 0);
  return {
    id: nuevoId("l"), productoId, descripcion: p.nombre, cantidad, precioUnitario: unitario, subtotalLinea: unitario * cantidad, notas, estadoCocina, anulada: false,
    modificadores: mods.map((m) => ({ id: m.id, descripcion: m.nombre, precioDelta: m.precioDelta, tipo: m.tipo })),
  };
}

function pedido(estado: PedidoPos["estado"], lineas: LineaPos[], extra: Partial<PedidoInterno> = {}): PedidoInterno {
  const p: PedidoInterno = {
    id: nuevoId("ped"), numero: ++numero, nombreCliente: null, canal: "mostrador", paraLlevar: false, estado, descuentoMotivo: null,
    empleadoNombre: "Equipo Azahar (demo)", creadoEn: hace(30), enviadoCocinaEn: null, listoEn: null, cobradoEn: null, lineas, pagos: [],
    totales: { subtotal: 0, descuento: 0, impuesto: 0, total: 0, propina: 0, pagado: 0, saldoPendiente: 0 }, descuentoTotal: 0, ...extra,
  };
  return recalcular(p);
}

function recalcular(p: PedidoInterno): PedidoInterno {
  p.totales = totales(p);
  return p;
}

function pagoDemo(monto: number, metodo: "efectivo" | "tarjeta", minutos: number): PagoPos {
  return {
    id: nuevoId("pg"), metodo, monto, propina: 0, franquicia: metodo === "tarjeta" ? "VISA" : null, tipoTarjeta: metodo === "tarjeta" ? "debito" : null,
    ultimos4: metodo === "tarjeta" ? "4242" : null, recibido: metodo === "efectivo" ? monto : null, estado: "aprobado", creadoEn: hace(minutos),
  };
}

function cobrar(p: PedidoInterno, metodo: "efectivo" | "tarjeta", minutos: number): PedidoInterno {
  p.pagos.push(pagoDemo(p.totales.saldoPendiente, metodo, minutos));
  p.cobradoEn = hace(minutos);
  return recalcular(p);
}

function sembrar() {
  seq = 0;
  numero = 0;
  for (const p of CATALOGO.productos) productos.set(p.id, { ...p });
  pedidosDemo = [
    // Historial: ventas ya cobradas y entregadas, una cancelada.
    cobrar(pedido("entregado", [linea("p-capuchino", 2, ["m-12", "m-ent"]), linea("p-croissant", 1, [])], { creadoEn: hace(240), enviadoCocinaEn: hace(238), listoEn: hace(232) }), "efectivo", 236),
    cobrar(pedido("entregado", [linea("p-frappe", 1, ["m-16", "m-avena"]), linea("p-brownie", 1, [])], { nombreCliente: "Mesa 4", creadoEn: hace(180), enviadoCocinaEn: hace(178), listoEn: hace(170) }), "tarjeta", 176),
    cobrar(pedido("entregado", [linea("p-americano", 1, ["m-12"]), linea("p-pandebono", 3, [])], { paraLlevar: true, creadoEn: hace(120), enviadoCocinaEn: hace(119), listoEn: hace(114) }), "efectivo", 118),
    pedido("cancelado", [linea("p-latte", 1, ["m-16", "m-del"])], { descuentoMotivo: null, creadoEn: hace(100) }),
    // Cocina: uno recién enviado y otro en preparación.
    pedido("enviadoCocina", [linea("p-latte", 1, ["m-12", "m-avena", "m-vain"], "Bien caliente"), linea("p-croissant", 2, [])], { nombreCliente: "Laura", creadoEn: hace(7), enviadoCocinaEn: hace(6) }),
    pedido("enPreparacion", [linea("p-coldbrew", 2, ["m-16"], "", "preparando"), linea("p-brownie", 1, [], "Sin nueces")], { paraLlevar: true, creadoEn: hace(12), enviadoCocinaEn: hace(11) }),
    // Caja: un pedido abierto, sin enviar.
    pedido("abierto", [linea("p-americano", 1, ["m-16", "m-shot"])], { nombreCliente: "Carlos", creadoEn: hace(2) }),
  ];
}
sembrar();

const buscar = (id: string): PedidoInterno => {
  const p = pedidosDemo.find((x) => x.id === id);
  if (!p) throw new PosError(404, "Pedido no encontrado.");
  return p;
};
const modificable = (id: string): PedidoInterno => {
  const p = buscar(id);
  if (p.estado !== "abierto") throw new PosError(409, "El pedido ya fue enviado a cocina o cerrado: no se puede modificar.");
  return p;
};
const salida = (p: PedidoInterno): PedidoPos => {
  const { descuentoTotal: _d, ...resto } = copia(p);
  return resto;
};

const CERRADOS = ["entregado", "cobrado", "cancelado"];

export const posDemo = {
  async catalogo(): Promise<CatalogoPos> {
    await pausa();
    return { ...copia(CATALOGO), productos: [...productos.values()].map(copia) };
  },
  async pedidos(scope: "abiertos" | "cocina" | "historial"): Promise<PedidoPos[]> {
    await pausa();
    const lista = pedidosDemo.filter((p) => {
      if (scope === "abiertos") return !CERRADOS.includes(p.estado);
      if (scope === "cocina") return ["enviadoCocina", "enPreparacion", "listo"].includes(p.estado);
      return CERRADOS.includes(p.estado);
    });
    return (scope === "historial" ? [...lista].reverse() : lista).map(salida);
  },
  async crearPedido(nombreCliente?: string): Promise<PedidoPos> {
    await pausa();
    const p = pedido("abierto", [], { nombreCliente: nombreCliente?.trim() || null, creadoEn: hace(0) });
    pedidosDemo.push(p);
    return salida(p);
  },
  async agregarLinea(d: { pedidoId: string; productoId: string; cantidad: number; modificadorIds: string[]; notas?: string }): Promise<PedidoPos> {
    await pausa();
    const p = modificable(d.pedidoId);
    const prd = productos.get(d.productoId);
    if (!prd) throw new PosError(404, "Producto no encontrado.");
    if (!prd.disponible) throw new PosError(409, `${prd.nombre} está agotado.`);
    if (d.cantidad < 1 || d.cantidad > 99) throw new PosError(400, "Cantidad inválida.");
    const todos = prd.grupos.flatMap((g) => g.modificadores);
    if (d.modificadorIds.some((id) => !todos.some((m) => m.id === id))) throw new PosError(400, "Hay modificadores que no pertenecen a este producto.");
    for (const g of prd.grupos) {
      const n = d.modificadorIds.filter((id) => g.modificadores.some((m) => m.id === id)).length;
      if (n > g.max) throw new PosError(400, `"${g.nombre}": máximo ${g.max}.`);
      if (n < Math.max(g.min, g.obligatorio ? 1 : 0)) throw new PosError(400, `"${g.nombre}": elige al menos 1.`);
    }
    p.lineas.push(linea(d.productoId, d.cantidad, d.modificadorIds, d.notas?.trim() ?? ""));
    return salida(recalcular(p));
  },
  async cambiarLinea(d: { pedidoId: string; lineaId: string; cantidad?: number; eliminar?: boolean }): Promise<PedidoPos> {
    await pausa();
    const p = modificable(d.pedidoId);
    const l = p.lineas.find((x) => x.id === d.lineaId && !x.anulada);
    if (!l) throw new PosError(404, "Línea no encontrada.");
    if (d.eliminar) l.anulada = true;
    else {
      if (d.cantidad === undefined || d.cantidad < 1 || d.cantidad > 99) throw new PosError(400, "Cantidad inválida.");
      l.cantidad = d.cantidad;
      l.subtotalLinea = l.precioUnitario * d.cantidad;
    }
    return salida(recalcular(p));
  },
  async paraLlevar(pedidoId: string, valor: boolean): Promise<PedidoPos> {
    await pausa();
    const p = modificable(pedidoId);
    p.paraLlevar = valor;
    return salida(p);
  },
  async descuento(d: { pedidoId: string; tipo: "monto" | "porcentaje"; valor: number; motivo: string }): Promise<PedidoPos> {
    await pausa();
    const p = modificable(d.pedidoId);
    if (d.valor < 0 || Number.isNaN(d.valor)) throw new PosError(400, "Datos de descuento inválidos.");
    if (!d.motivo.trim()) throw new PosError(400, "El motivo del descuento es obligatorio.");
    if (d.tipo === "porcentaje" && d.valor > 100) throw new PosError(400, "El porcentaje no puede superar 100.");
    const subtotal = p.lineas.filter((l) => !l.anulada).reduce((s, l) => s + l.subtotalLinea, 0);
    p.descuentoTotal = d.tipo === "porcentaje" ? Math.round((subtotal * d.valor) / 100) : Math.round(d.valor);
    p.descuentoMotivo = d.motivo.trim();
    return salida(recalcular(p));
  },
  async enviarCocina(pedidoId: string): Promise<PedidoPos> {
    await pausa();
    const p = modificable(pedidoId);
    if (p.lineas.every((l) => l.anulada)) throw new PosError(400, "El pedido no tiene productos.");
    p.estado = "enviadoCocina";
    p.enviadoCocinaEn = new Date().toISOString();
    return salida(p);
  },
  async cocinaEstado(d: { pedidoId: string; lineaId?: string; estado: EstadoCocinaPos | "entregado" }): Promise<PedidoPos> {
    await pausa();
    const p = buscar(d.pedidoId);
    if (d.estado === "entregado") {
      if (p.estado === "listo") p.estado = "entregado";
      return salida(p);
    }
    for (const l of p.lineas) if (!l.anulada && (!d.lineaId || l.id === d.lineaId)) l.estadoCocina = d.estado;
    const vivas = p.lineas.filter((l) => !l.anulada);
    if (vivas.every((l) => l.estadoCocina === "listo")) {
      p.estado = "listo";
      p.listoEn = new Date().toISOString();
    } else if (vivas.some((l) => l.estadoCocina !== "recibido")) p.estado = "enPreparacion";
    return salida(p);
  },
  async pagar(d: PagoInput): Promise<{ pedido: PedidoPos; cambio: number }> {
    await pausa();
    const p = buscar(d.pedidoId);
    if (p.estado === "cancelado") throw new PosError(409, "El pedido está cancelado.");
    const saldo = p.totales.saldoPendiente;
    if (saldo <= 0) throw new PosError(409, "El pedido ya está pagado.");
    const monto = Math.min(d.monto ?? saldo, saldo);
    if (monto < 1) throw new PosError(400, "El monto debe ser mayor a cero.");
    if (d.metodo === "efectivo" && d.recibido !== undefined && d.recibido < monto) throw new PosError(400, "El efectivo recibido no cubre el monto.");
    if (d.metodo === "tarjeta" && (!d.franquicia || !d.tipoTarjeta)) throw new PosError(400, "Indica la franquicia y si es débito o crédito.");
    const pago: PagoPos = {
      id: nuevoId("pg"), metodo: d.metodo, monto, propina: Math.max(d.propina ?? 0, 0), franquicia: d.franquicia ?? null, tipoTarjeta: d.tipoTarjeta ?? null,
      ultimos4: d.ultimos4 ?? null, recibido: d.metodo === "efectivo" ? (d.recibido ?? monto) : null, estado: "aprobado", creadoEn: new Date().toISOString(),
    };
    p.pagos.push(pago);
    recalcular(p);
    if (p.totales.saldoPendiente <= 0) p.cobradoEn = pago.creadoEn;
    const cambio = d.metodo === "efectivo" && pago.recibido !== null ? Math.max(pago.recibido - monto, 0) : 0;
    return { pedido: salida(p), cambio };
  },
  async cancelar(pedidoId: string, motivo: string): Promise<PedidoPos> {
    await pausa();
    const p = buscar(pedidoId);
    if (!motivo.trim()) throw new PosError(400, "El motivo de la cancelación es obligatorio.");
    if (p.estado === "cancelado" || p.estado === "entregado") throw new PosError(409, "El pedido ya está cerrado.");
    p.estado = "cancelado";
    for (const x of p.pagos) if (x.estado === "aprobado") x.estado = "reembolsado";
    return salida(recalcular(p));
  },
  async productoDisponible(productoId: string, disponible: boolean): Promise<unknown> {
    await pausa();
    const p = productos.get(productoId);
    if (!p) throw new PosError(404, "Producto no encontrado.");
    p.disponible = disponible;
    return { ok: true };
  },
};
