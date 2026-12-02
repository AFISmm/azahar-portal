import { IS_DEMO_MODE } from "../../lib/backendMode";
import { useAcceso } from "../../auth/acceso";
import { Card } from "../../components/Card";

/**
 * Permisos del usuario actual sobre el POS: 'ver' consulta (cocina, historial);
 * 'editar' vende, cobra y mueve la cocina. `supervisor` (edición en algún módulo
 * de administración) además aplica descuentos, marca agotados y cancela cobros.
 */
export function usePermisosPos() {
  const acceso = useAcceso();
  return {
    ver: acceso.ver("pos"),
    editar: acceso.editar("pos"),
    supervisor: acceso.editar(["estrategica", "comercial", "operativa", "informacion", "rrhh", "usuarios"]),
  };
}

export function SinAccesoPos({ funcion }: { funcion: string }) {
  return (
    <Card>
      <p className="text-sm text-[var(--text-secondary)]">
        Tu cuenta no tiene permiso para usar <strong>{funcion}</strong>. Pide a un administrador del portal que te lo asigne en Administración &gt; Usuarios.
      </p>
    </Card>
  );
}


/** Aviso del modo demo: datos de ejemplo y acciones simuladas (solo se ve sin backend). */
export function AvisoDemoPos() {
  if (!IS_DEMO_MODE) return null;
  return (
    <p className="mb-4 rounded-lg bg-accent-300/30 px-3 py-2 text-xs font-semibold text-brand-800">
      <span className="mr-1.5 inline-flex items-center rounded bg-accent-500 px-1.5 py-px align-middle text-[9px] font-bold leading-none tracking-wider text-brand-900">DEMO</span>
      Datos de EJEMPLO y acciones simuladas: puedes vender, cobrar y mover la cocina, pero no se guarda nada. Se reinicia al recargar la página.
    </p>
  );
}
