import { useEffect, useState } from "react";
import { Award, CalendarClock, ExternalLink, GraduationCap, TrendingUp } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { PageHeader } from "../components/PageHeader";
import { Card } from "../components/Card";
import { ProgressBar } from "../components/ProgressBar";
import { IS_DEMO_MODE } from "../lib/backendMode";
import { calcularAntiguedad, formatCOP, formatDate } from "../lib/format";
import { COMUNIDAD_URL, calcularHitos, listarCursos, type Curso } from "../lib/proyeccion";

function Demo() {
  if (!IS_DEMO_MODE) return null;
  return <span className="ml-1.5 inline-flex items-center rounded bg-accent-500 px-1.5 py-px align-middle text-[9px] font-bold leading-none tracking-wider text-brand-900" title="Datos de ejemplo">DEMO</span>;
}

export default function MiProyeccion() {
  const { empleado } = useAuth();
  const [cursos, setCursos] = useState<Curso[] | null>(null);

  useEffect(() => {
    if (empleado) void listarCursos(empleado).then(setCursos);
  }, [empleado]);

  if (!empleado) return null;
  const antig = calcularAntiguedad(empleado.fechaIngreso);
  const hitos = calcularHitos(empleado);
  const completados = cursos?.filter((c) => c.estado === "completado") ?? [];
  const horas = completados.reduce((s, c) => s + (c.horas ?? 0), 0);

  return (
    <div className="azahar-fade-in">
      <PageHeader breadcrumb="Gestión Operativa" title="Mi proyección" description="Tu camino en la empresa: tiempo, próximos hitos, cursos realizados y la comunidad." />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Tiempo en la empresa</p>
          <p className="mt-1 font-heading text-2xl font-bold">{antig.texto}</p>
          <p className="text-xs text-[var(--text-secondary)]">Desde el {formatDate(empleado.fechaIngreso)} · {empleado.cargo}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Cursos completados</p>
          <p className="mt-1 font-heading text-2xl font-bold">{cursos ? completados.length : "—"}<Demo /></p>
          <p className="text-xs text-[var(--text-secondary)]">{horas} horas de formación con la empresa</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Vacaciones disponibles</p>
          <p className="mt-1 font-heading text-2xl font-bold">{empleado.diasVacacionesDisponibles} días</p>
          <p className="text-xs text-[var(--text-secondary)]">Pídelas desde Nómina › Vacaciones</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Próximos hitos" icon={<TrendingUp className="h-4 w-4" strokeWidth={1.75} />}>
          <ul className="divide-y divide-[var(--border-subtle)] text-sm">
            {hitos.map((h) => (
              <li key={h.clave} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{h.titulo}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{h.detalle}</p>
                  {h.estimadoCOP !== null && <p className="mt-0.5 text-xs text-[var(--text-muted)]">Estimado: {formatCOP(h.estimadoCOP)}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-xs">{h.clave === "vacaciones" ? "Ahora" : formatDate(h.fecha.toISOString().slice(0, 10))}</p>
                  {h.clave !== "vacaciones" && <p className="text-[11px] text-[var(--text-muted)]">en {h.dias} {h.dias === 1 ? "día" : "días"}</p>}
                </div>
              </li>
            ))}
          </ul>
          {empleado.salario !== null && (
            <p className="mt-3 text-[11px] text-[var(--text-muted)]">Los valores en pesos son estimaciones sobre tu salario mensual, sin auxilio de transporte ni variables. La liquidación oficial la hace nómina.</p>
          )}
        </Card>

        <Card title="Mis cursos con la empresa" icon={<GraduationCap className="h-4 w-4" strokeWidth={1.75} />} actions={<Demo />}>
          {cursos === null ? (
            <p className="text-sm text-[var(--text-muted)]">Cargando…</p>
          ) : cursos.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Todavía no hay cursos registrados. Cuando hagas los cursos de la comunidad aparecerán aquí.</p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] text-sm">
              {cursos.map((c) => (
                <li key={c.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold">{c.titulo}</p>
                    {c.estado === "completado" ? (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-status-aprobada"><Award className="h-3.5 w-3.5" strokeWidth={1.75} /> Completado</span>
                    ) : (
                      <span className="shrink-0 text-xs font-semibold text-accent-500">En curso</span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{c.horas ? `${c.horas} h · ` : ""}{c.fecha ? formatDate(c.fecha) : ""}</p>
                  {c.estado === "en-curso" && typeof c.avance === "number" && <div className="mt-2"><ProgressBar value={c.avance} max={100} /></div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="font-heading text-lg font-bold">Comunidad Azahar</p>
            <p className="text-sm text-[var(--text-secondary)]">Entra a la app de la comunidad para tomar los cursos que la empresa publica para ti.</p>
          </div>
          {COMUNIDAD_URL ? (
            <a href={COMUNIDAD_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-semibold text-brand-900 transition hover:bg-accent-400">
              Ir a la app de la comunidad <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
            </a>
          ) : (
            <span title="Falta definir VITE_COMUNIDAD_URL" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-semibold text-[var(--text-muted)]">
              <CalendarClock className="h-4 w-4" strokeWidth={1.75} /> Enlace por configurar
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}
