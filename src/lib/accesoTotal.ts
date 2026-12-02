// Cuentas con acceso total a todos los módulos: las de estos dominios. Es la misma lista de
// api/_lib/acceso.ts (DOMINIOS_ACCESO_TOTAL): mantenerlas iguales. En el cliente solo decide qué se muestra y cómo
// funciona el modo demo; el servidor vuelve a comprobar el acceso en cada petición.

export const DOMINIOS_ACCESO_TOTAL = ["@mercurymethods.com", "@metisnexa.com"] as const;

export function tieneAccesoTotal(correo: string | null | undefined): boolean {
  if (typeof correo !== "string") return false;
  const c = correo.trim().toLowerCase();
  return DOMINIOS_ACCESO_TOTAL.some((d) => c.endsWith(d));
}
