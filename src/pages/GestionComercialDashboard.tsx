import { Coffee, Store } from "lucide-react";
import { useAcceso } from "../auth/acceso";
import { PageHeader } from "../components/PageHeader";
import { Cifra, Seccion } from "../components/TableroModulo";
import { IS_DEMO_MODE } from "../lib/backendMode";
import { formatCOP } from "../lib/format";
import { tiendasComerciales } from "../lib/mockGestion";
import { negocioApi, type EstadoTiendaApi, type TiendaApi } from "../lib/negocioApi";
import { trazabilidadApi } from "../lib/trazabilidadApi";
import { useCargaSegura, valorDe } from "../lib/useCargaSegura";

const TIENDAS_DEMO: TiendaApi[] = tiendasComerciales.map((t) => ({ ...t, estado: t.estado as EstadoTiendaApi }));

/** Tablero de Gestión Comercial: resumen de Tiendas y de Trazabilidad. */
export default function GestionComercialDashboard() {
  const acceso = useAcceso();
  const verTiendas = acceso.ver("comercial");
  const verTraz = acceso.ver("trazabilidad");
  const tiendas = useCargaSegura<TiendaApi[]>(verTiendas, async () => (IS_DEMO_MODE ? TIENDAS_DEMO : negocioApi.tiendas()));
  const traz = useCargaSegura(verTraz, () => trazabilidadApi.resumen());

  return (
    <div className="azahar-fade-in">
      <PageHeader breadcrumb="Gestión Comercial" title="Resumen comercial" description="El resumen de cada sección del módulo en un solo lugar." />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {verTiendas && (
          <Seccion titulo="Tiendas" icono={<Store className="h-4 w-4" strokeWidth={1.75} />} to="/gestion-comercial/tiendas" enlace="Ver las tiendas">
            <Cifra etiqueta="Tiendas" valor={valorDe(tiendas, (t) => t.length)} />
            <Cifra etiqueta="Activas" valor={valorDe(tiendas, (t) => t.filter((x) => x.estado === "activa").length)} />
            <Cifra etiqueta="En remodelación" valor={valorDe(tiendas, (t) => t.filter((x) => x.estado === "en remodelación").length)} />
            <Cifra etiqueta="Ventas del mes" valor={valorDe(tiendas, (t) => formatCOP(t.reduce((s, x) => s + x.ventasMes, 0)))} nota="todas las tiendas" />
          </Seccion>
        )}
        {verTraz && (
          <Seccion titulo="Trazabilidad" icono={<Coffee className="h-4 w-4" strokeWidth={1.75} />} to="/trazabilidad" enlace="Ir a Trazabilidad">
            <Cifra etiqueta="Fincas" valor={valorDe(traz, (r) => r.conteos.fincas)} />
            <Cifra etiqueta="Lotes verdes" valor={valorDe(traz, (r) => r.conteos.lotesVerdes)} />
            <Cifra etiqueta="Lotes tostados" valor={valorDe(traz, (r) => r.conteos.lotesTostados)} />
            <Cifra etiqueta="Lotes empacados" valor={valorDe(traz, (r) => r.conteos.lotesEmpaque)} />
          </Seccion>
        )}
      </div>
    </div>
  );
}
