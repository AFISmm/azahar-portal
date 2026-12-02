import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Banknote, GraduationCap, MessageSquareWarning, Sprout, TrendingUp, UserCog, Users } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useAcceso } from "../auth/acceso";
import { PageHeader } from "../components/PageHeader";
import { Card } from "../components/Card";
import { dataSource } from "../lib/dataSource";
import { calcularAntiguedad, formatCOP, formatDate } from "../lib/format";
import { calcularHitos, listarCursos } from "../lib/proyeccion";
import type { CertificadoFinca, Empleado, Finca, NominaPago, Pqr, Solicitud } from "../lib/types";

/** Resultado de una consulta que puede fallar (p. ej. por permisos) sin tumbar el tablero. */
type Carga<T> = { estado: "cargando" } | { estado: "ok"; datos: T } | { estado: "error" };
const pendiente = { estado: "cargando" } as const;

function useCarga<T>(activo: boolean, f: () => Promise<T>): Carga<T> {
  const [r, setR] = useState<Carga<T>>(pendiente);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    f().then(
      (datos) => vivo && setR({ estado: "ok", datos }),
      () => vivo && setR({ estado: "error" }),
    );
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activo]);
  return r;
}

function Cifra({ etiqueta, valor, nota }: { etiqueta: string; valor: ReactNode; nota?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{etiqueta}</p>
      <p className="font-heading text-xl font-bold text-[var(--text-primary)]">{valor}</p>
      {nota && <p className="text-[11px] text-[var(--text-secondary)]">{nota}</p>}
    </div>
  );
}

function Seccion({ titulo, icono, to, enlace, children }: { titulo: string; icono: ReactNode; to: string; enlace: string; children: ReactNode }) {
  return (
    <Card title={titulo} icon={icono} className="flex h-full flex-col">
      <div className="grid flex-1 grid-cols-2 gap-4">{children}</div>
      <Link to={to} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:underline">
        {enlace} <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
      </Link>
    </Card>
  );
}

const v = <T,>(c: Carga<T>, f: (d: T) => ReactNode): ReactNode => (c.estado === "ok" ? f(c.datos) : "—");

/** Tablero de Gestión Operativa: un resumen por cada sección del módulo. */
export default function GestionOperativaDashboard() {
  const { empleado } = useAuth();
  const acceso = useAcceso();
  const verRrhh = acceso.ver("rrhh");
  const verUsuarios = acceso.ver("usuarios");
  const verOperativa = acceso.ver("operativa");
  const esDev = empleado?.tipoCuenta === "desarrollador";

  const misSolicitudes = useCarga<Solicitud[]>(!!empleado, () => dataSource.listSolicitudes({ empleadoId: empleado!.id }));
  const misPagos = useCarga<NominaPago[]>(!!empleado, () => dataSource.listNominaPagos({ empleadoId: empleado!.id }));
  const empleados = useCarga<Empleado[]>(verRrhh || verUsuarios, () => dataSource.listEmpleados());
  const solicitudes = useCarga<Solicitud[]>(verRrhh, () => dataSource.listSolicitudes());
  const pagos = useCarga<NominaPago[]>(verRrhh, () => dataSource.listNominaPagos());
  const fincas = useCarga<Finca[]>(verOperativa, () => dataSource.listFincas());
  const certificados = useCarga<CertificadoFinca[]>(verOperativa, () => dataSource.listCertificados());
  const pqr = useCarga<Pqr[]>(esDev, () => dataSource.listPqrRecibidas());
  const cursos = useCarga(!!empleado, () => listarCursos(empleado!));

  const hoy = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const en90 = useMemo(() => new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10), []);

  if (!empleado) return null;
  const antig = calcularAntiguedad(empleado.fechaIngreso);
  const hito = calcularHitos(empleado).find((h) => h.clave !== "vacaciones");
  const proximoPago = misPagos.estado === "ok" ? misPagos.datos.find((p) => p.estado === "pendiente") : undefined;

  return (
    <div className="azahar-fade-in">
      <PageHeader breadcrumb="Gestión Operativa" title="Tablero" description="El resumen de cada sección del módulo en un solo lugar." />

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Seccion titulo="Mi nómina" icono={<Banknote className="h-4 w-4" strokeWidth={1.75} />} to="/nomina/inicio" enlace="Ir a Nómina">
          <Cifra etiqueta="Próximo pago" valor={misPagos.estado === "ok" ? (proximoPago ? formatCOP(proximoPago.monto) : "—") : "—"} nota={proximoPago ? formatDate(proximoPago.fechaPago) : "Sin pagos pendientes"} />
          <Cifra etiqueta="Vacaciones" valor={`${empleado.diasVacacionesDisponibles} días`} nota="disponibles" />
          <Cifra etiqueta="Solicitudes pendientes" valor={v(misSolicitudes, (s) => s.filter((x) => x.estado === "pendiente").length)} />
          <Cifra etiqueta="Pagos registrados" valor={v(misPagos, (p) => p.length)} />
        </Seccion>

        {verRrhh && (
          <Seccion titulo="Administración de nómina" icono={<Users className="h-4 w-4" strokeWidth={1.75} />} to="/admin/solicitudes" enlace="Revisar solicitudes">
            <Cifra etiqueta="Empleados activos" valor={v(empleados, (e) => e.filter((x) => x.estado === "activo").length)} />
            <Cifra etiqueta="Solicitudes por resolver" valor={v(solicitudes, (s) => s.filter((x) => x.estado === "pendiente").length)} />
            <Cifra etiqueta="Pagos pendientes" valor={v(pagos, (p) => p.filter((x) => x.estado === "pendiente").length)} />
            <Cifra etiqueta="Monto pendiente" valor={v(pagos, (p) => formatCOP(p.filter((x) => x.estado === "pendiente").reduce((s, x) => s + x.monto, 0)))} />
          </Seccion>
        )}

        {verUsuarios && (
          <Seccion titulo="Gestión de usuarios" icono={<UserCog className="h-4 w-4" strokeWidth={1.75} />} to="/admin/usuarios" enlace="Gestionar usuarios">
            <Cifra etiqueta="Cuentas" valor={v(empleados, (e) => e.length)} />
            <Cifra etiqueta="Activas" valor={v(empleados, (e) => e.filter((x) => x.estado === "activo").length)} />
            <Cifra etiqueta="Inactivas" valor={v(empleados, (e) => e.filter((x) => x.estado === "inactivo").length)} />
            <Cifra etiqueta="Acceso total" valor={v(empleados, (e) => e.filter((x) => x.accesoTotal).length)} nota="dominio corporativo" />
          </Seccion>
        )}

        <Seccion titulo="Mi proyección" icono={<TrendingUp className="h-4 w-4" strokeWidth={1.75} />} to="/proyeccion" enlace="Ver mi proyección">
          <Cifra etiqueta="En la empresa" valor={antig.texto} />
          <Cifra etiqueta="Próximo hito" valor={hito ? hito.titulo : "—"} nota={hito ? `en ${hito.dias} ${hito.dias === 1 ? "día" : "días"}` : undefined} />
          <Cifra etiqueta="Cursos completados" valor={v(cursos, (c) => c.filter((x) => x.estado === "completado").length)} />
          <Cifra etiqueta="Cursos en curso" valor={v(cursos, (c) => c.filter((x) => x.estado === "en-curso").length)} />
        </Seccion>

        {verOperativa && (
          <Seccion titulo="Fincas y certificados" icono={<Sprout className="h-4 w-4" strokeWidth={1.75} />} to="/gestion-operativa/fincas" enlace="Ver fincas">
            <Cifra etiqueta="Fincas" valor={v(fincas, (f) => f.length)} />
            <Cifra etiqueta="Certificados" valor={v(certificados, (c) => c.length)} />
            <Cifra etiqueta="Vencen en 90 días" valor={v(certificados, (c) => c.filter((x) => x.fechaVencimiento && x.fechaVencimiento >= hoy && x.fechaVencimiento <= en90).length)} />
            <Cifra etiqueta="Vencidos" valor={v(certificados, (c) => c.filter((x) => x.fechaVencimiento && x.fechaVencimiento < hoy).length)} />
          </Seccion>
        )}

        {esDev && (
          <Seccion titulo="PQR recibidas" icono={<MessageSquareWarning className="h-4 w-4" strokeWidth={1.75} />} to="/admin/pqr" enlace="Gestionar PQR">
            <Cifra etiqueta="Pendientes" valor={v(pqr, (p) => p.filter((x) => x.estado === "pendiente").length)} />
            <Cifra etiqueta="Resueltas" valor={v(pqr, (p) => p.filter((x) => x.estado === "resuelta").length)} />
          </Seccion>
        )}

        <Card className="flex h-full flex-col justify-between bg-gradient-to-br from-brand-800 to-brand-900 text-cream-100">
          <div>
            <GraduationCap className="mb-2 h-6 w-6 text-accent-300" strokeWidth={1.75} />
            <p className="font-heading text-lg font-bold">Comunidad Azahar</p>
            <p className="mt-1 text-sm text-cream-200/80">Los cursos que la empresa publica para ti viven en la app de la comunidad.</p>
          </div>
          <Link to="/proyeccion" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-accent-300 hover:underline">
            Ver mis cursos y el enlace <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
          </Link>
        </Card>
      </div>
    </div>
  );
}
