// «Mi proyección»: hitos laborales calculados a partir de la fecha de ingreso y el salario del empleado,
// y cursos realizados con la empresa (los entrega la app de la comunidad; ver COMUNIDAD_URL).
import { addDays, addYears, differenceInCalendarDays, parseISO } from "date-fns";
import { IS_DEMO_MODE } from "./backendMode";
import type { Empleado } from "./types";

/** Dirección de la app de la comunidad (donde la empresa publica los cursos). Se define con VITE_COMUNIDAD_URL. */
export const COMUNIDAD_URL: string | null = (import.meta.env.VITE_COMUNIDAD_URL as string | undefined)?.trim() || null;

export interface Hito {
  clave: string;
  titulo: string;
  detalle: string;
  fecha: Date;
  dias: number; // días desde hoy (>= 0)
  /** Valor estimado en COP cuando se puede calcular con el salario. */
  estimadoCOP: number | null;
}

export interface Curso {
  id: string;
  titulo: string;
  estado: "completado" | "en-curso";
  fecha: string | null; // yyyy-MM-dd de finalización (o de inicio si va en curso)
  horas: number | null;
  /** Avance 0-100 cuando está en curso. */
  avance?: number;
}

const proximaFecha = (mes: number, dia: number, hoy: Date): Date => {
  const f = new Date(hoy.getFullYear(), mes, dia);
  return differenceInCalendarDays(f, hoy) >= 0 ? f : new Date(hoy.getFullYear() + 1, mes, dia);
};

/**
 * Próximos hitos del empleado, ordenados por fecha. Los valores en pesos son ESTIMACIONES con el salario
 * registrado (prima y cesantías sobre el salario mensual, sin auxilio de transporte ni variables).
 */
export function calcularHitos(e: Pick<Empleado, "fechaIngreso" | "salario" | "diasVacacionesDisponibles">, hoy: Date = new Date()): Hito[] {
  const ingreso = parseISO(e.fechaIngreso);
  const salario = e.salario;
  const hitos: Omit<Hito, "dias">[] = [];

  const aniosCumplidos = Math.max(0, hoy.getFullYear() - ingreso.getFullYear() - (new Date(hoy.getFullYear(), ingreso.getMonth(), ingreso.getDate()) > hoy ? 1 : 0));
  const aniversario = addYears(ingreso, aniosCumplidos + 1);
  hitos.push({ clave: "aniversario", titulo: `Aniversario n.º ${aniosCumplidos + 1}`, detalle: "Cumples otro año con la empresa.", fecha: aniversario, estimadoCOP: null });

  const primaJun = proximaFecha(5, 30, hoy);
  const primaDic = proximaFecha(11, 20, hoy);
  const primaFecha = primaJun < primaDic ? primaJun : primaDic;
  hitos.push({
    clave: "prima",
    titulo: "Prima de servicios",
    detalle: primaFecha === primaJun ? "Primer semestre (se paga a más tardar el 30 de junio)." : "Segundo semestre (se paga a más tardar el 20 de diciembre).",
    fecha: primaFecha,
    estimadoCOP: salario ? Math.round(salario / 2) : null,
  });

  hitos.push({
    clave: "cesantias",
    titulo: "Consignación de cesantías",
    detalle: "Se consignan al fondo a más tardar el 14 de febrero.",
    fecha: proximaFecha(1, 14, hoy),
    estimadoCOP: salario ? salario : null,
  });

  if (e.diasVacacionesDisponibles > 0) {
    hitos.push({ clave: "vacaciones", titulo: "Vacaciones disponibles", detalle: `Tienes ${e.diasVacacionesDisponibles} días para solicitar cuando quieras.`, fecha: addDays(hoy, 0), estimadoCOP: null });
  }

  return hitos
    .map((h) => ({ ...h, dias: Math.max(0, differenceInCalendarDays(h.fecha, hoy)) }))
    .sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
}

/** Cursos de ejemplo (solo modo demo), repartidos según la antigüedad para que no todos vean lo mismo. */
const CURSOS_DEMO: Curso[] = [
  { id: "cu-1", titulo: "Inducción a Azahar y cultura de servicio", estado: "completado", fecha: "2026-02-12", horas: 4 },
  { id: "cu-2", titulo: "Buenas prácticas de manipulación de alimentos", estado: "completado", fecha: "2026-04-03", horas: 8 },
  { id: "cu-3", titulo: "Barismo básico: del grano a la taza", estado: "completado", fecha: "2026-07-18", horas: 12 },
  { id: "cu-4", titulo: "Atención al cliente en tienda", estado: "en-curso", fecha: "2026-10-05", horas: 6, avance: 60 },
];

/**
 * Cursos que la persona ha hecho con la empresa. En modo demo son de ejemplo; con el backend activo todavía no
 * hay una fuente conectada (la app de la comunidad los reportará), así que la lista llega vacía.
 */
export async function listarCursos(e: Pick<Empleado, "fechaIngreso">): Promise<Curso[]> {
  if (!IS_DEMO_MODE) return [];
  const anios = Math.max(0, differenceInCalendarDays(new Date(), parseISO(e.fechaIngreso)) / 365);
  const n = anios < 0.5 ? 1 : anios < 1 ? 2 : anios < 2 ? 3 : 4;
  return CURSOS_DEMO.slice(0, n);
}
