import { BotonGuia } from "../../components/GuiaVivo";
import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { PageHeader } from "../../components/PageHeader";
import { TableroWidgets } from "../inicio/TableroWidgets";
import { AccesoDenegado, AvisoDemo, usePermisoContable } from "./comunes";
import { CONFIG_CONTABLE } from "./widgetsContable";

/** Tablero de Gestión Contable: widgets que se pueden mover, cambiar de tamaño, agregar y quitar, como en el Inicio. */
export default function ContableInicio() {
  const { tieneAcceso } = usePermisoContable();
  if (!tieneAcceso) return <AccesoDenegado etapa="Gestión Contable" />;
  return (
    <div className="azahar-fade-in space-y-4">
      <PageHeader
        breadcrumb="Gestión Contable"
        title="Tablero contable"
        description="Estado del trabajo contable en Alegra. Personalízalo con los widgets que necesites; los que tienen fechas respetan el filtro de arriba.">
        <BotonGuia id="tablero" />
      </PageHeader>
      <AvisoDemo />
      <Link
        to="/contable/guia"
        className="flex items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-4 py-3 text-sm shadow-card transition hover:border-accent-500"
      >
        <GraduationCap className="h-5 w-5 shrink-0 text-accent-500" strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <strong className="text-[var(--text-primary)]">¿Primera vez en Gestión Contable?</strong>{" "}
          <span className="text-[var(--text-secondary)]">Aprende qué hace cada sección y practica los procesos paso a paso en la Guía del módulo.</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-brand-800">Abrir la guía →</span>
      </Link>
      <div data-tour="tablero">
        <TableroWidgets config={CONFIG_CONTABLE} />
      </div>
    </div>
  );
}
