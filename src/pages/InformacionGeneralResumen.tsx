import { Calculator, CalendarClock, LineChart } from "lucide-react";
import { Card } from "../components/Card";
import { Cifra } from "../components/TableroModulo";
import { formatDate } from "../lib/format";
import { calendarioFiscal, indicadoresEconomicos } from "../lib/mockGestion";

type Destino = "Calendario" | "Indicadores" | "Calculadoras";

function Tarjeta({ titulo, icono, destino, onIr, children }: { titulo: string; icono: React.ReactNode; destino: Destino; onIr: (d: Destino) => void; children: React.ReactNode }) {
  return (
    <Card title={titulo} icon={icono} className="flex h-full flex-col">
      <div className="grid flex-1 grid-cols-2 gap-4">{children}</div>
      <button onClick={() => onIr(destino)} className="mt-4 self-start text-sm font-semibold text-brand-800 hover:underline">
        Ver detalle →
      </button>
    </Card>
  );
}

/** Resumen de las secciones de Información General; cada tarjeta abre su pestaña. */
export function ResumenInformacionGeneral({ onIr }: { onIr: (d: Destino) => void }) {
  const hoy = new Date().toISOString().slice(0, 10);
  const ordenado = [...calendarioFiscal].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const proxima = ordenado.find((x) => x.fecha >= hoy) ?? null;
  const vencidas = ordenado.filter((x) => x.fecha < hoy).length;
  const ind = (texto: string) => indicadoresEconomicos.find((i) => i.label.toLowerCase().includes(texto))?.valor ?? "—";

  return (
    <div className="mb-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      <Tarjeta titulo="Calendario fiscal" icono={<CalendarClock className="h-4 w-4" strokeWidth={1.75} />} destino="Calendario" onIr={onIr}>
        <Cifra etiqueta="Fechas registradas" valor={calendarioFiscal.length} />
        <Cifra etiqueta="Ya pasaron" valor={vencidas} />
        <div className="col-span-2">
          <Cifra etiqueta="Próxima fecha" valor={proxima ? formatDate(proxima.fecha) : "—"} nota={proxima?.concepto} />
        </div>
      </Tarjeta>
      <Tarjeta titulo="Indicadores económicos" icono={<LineChart className="h-4 w-4" strokeWidth={1.75} />} destino="Indicadores" onIr={onIr}>
        <Cifra etiqueta="UVT" valor={ind("uvt")} />
        <Cifra etiqueta="Salario mínimo" valor={ind("salario")} />
        <Cifra etiqueta="USD/COP" valor={ind("usd")} />
        <Cifra etiqueta="IPC anual" valor={ind("ipc")} />
      </Tarjeta>
      <Tarjeta titulo="Calculadoras" icono={<Calculator className="h-4 w-4" strokeWidth={1.75} />} destino="Calculadoras" onIr={onIr}>
        <Cifra etiqueta="Disponibles" valor={2} nota="costo por taza y margen" />
      </Tarjeta>
    </div>
  );
}
