import { ChefHat, History, ShoppingCart } from "lucide-react";
import { PageHeader } from "../../components/PageHeader";
import { Cifra, Seccion } from "../../components/TableroModulo";
import { formatCOP } from "../../lib/format";
import { posApi } from "../../lib/posApi";
import { useCargaSegura, valorDe } from "../../lib/useCargaSegura";
import { AvisoDemoPos, SinAccesoPos, usePermisosPos } from "./comunes";

/** Tablero del Sistema POS: un resumen de la Caja, la Cocina y el Historial. */
export default function PosTablero() {
  const { ver, editar } = usePermisosPos();
  const abiertos = useCargaSegura(ver, () => posApi.pedidos("abiertos"));
  const cocina = useCargaSegura(ver, () => posApi.pedidos("cocina"));
  const historial = useCargaSegura(ver, () => posApi.pedidos("historial"));

  if (!ver) return <SinAccesoPos funcion="el Sistema POS" />;

  const hoy = new Date().toDateString();
  const deHoy = historial.estado === "ok" ? historial.datos.filter((p) => new Date(p.creadoEn).toDateString() === hoy) : [];
  const cobrados = historial.estado === "ok" ? historial.datos.filter((p) => p.estado !== "cancelado" && p.totales.pagado > 0) : [];
  const totalCobrado = cobrados.reduce((s, p) => s + p.totales.pagado, 0);

  return (
    <div className="azahar-fade-in">
      <PageHeader breadcrumb="Sistema POS" title="Resumen del POS" description="El estado de la caja, la cocina y las ventas en un solo lugar." />
      <AvisoDemoPos />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {editar && (
          <Seccion titulo="Caja" icono={<ShoppingCart className="h-4 w-4" strokeWidth={1.75} />} to="/pos/caja" enlace="Abrir la caja">
            <Cifra etiqueta="Pedidos abiertos" valor={valorDe(abiertos, (p) => p.length)} />
            <Cifra etiqueta="Por cobrar" valor={valorDe(abiertos, (p) => formatCOP(p.reduce((s, x) => s + Math.max(x.totales.saldoPendiente, 0), 0)))} />
            <Cifra etiqueta="Sin enviar a cocina" valor={valorDe(abiertos, (p) => p.filter((x) => x.estado === "abierto").length)} />
          </Seccion>
        )}
        <Seccion titulo="Cocina" icono={<ChefHat className="h-4 w-4" strokeWidth={1.75} />} to="/pos/cocina" enlace="Ver la cocina">
          <Cifra etiqueta="En cola" valor={valorDe(cocina, (p) => p.filter((x) => x.estado === "enviadoCocina").length)} />
          <Cifra etiqueta="Preparando" valor={valorDe(cocina, (p) => p.filter((x) => x.estado === "enPreparacion").length)} />
          <Cifra etiqueta="Listos para entregar" valor={valorDe(cocina, (p) => p.filter((x) => x.estado === "listo").length)} />
        </Seccion>
        <Seccion titulo="Historial de ventas" icono={<History className="h-4 w-4" strokeWidth={1.75} />} to="/pos/historial" enlace="Ver el historial">
          <Cifra etiqueta="Cobrado" valor={valorDe(historial, () => formatCOP(totalCobrado))} nota="en los últimos pedidos" />
          <Cifra etiqueta="Ticket promedio" valor={valorDe(historial, () => (cobrados.length ? formatCOP(Math.round(totalCobrado / cobrados.length)) : "—"))} />
          <Cifra etiqueta="Pedidos de hoy" valor={valorDe(historial, () => deHoy.length)} />
          <Cifra etiqueta="Cancelados" valor={valorDe(historial, (p) => p.filter((x) => x.estado === "cancelado").length)} />
        </Seccion>
      </div>
    </div>
  );
}
