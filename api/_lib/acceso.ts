// ============================================================================
// Permisos por módulo. Cada empleado tiene `permisos_modulos` (jsonb) con, por
// módulo, 'ver' o 'editar' ('editar' implica 'ver'); sin entrada = sin acceso.
// Lo asignan los administradores en Gestión de usuarios.
//
// REGLA DE ACCESO TOTAL: toda cuenta cuyo correo termine en uno de los dominios de
// DOMINIOS_ACCESO_TOTAL (@mercurymethods.com y @metisnexa.com) tiene 'editar' en TODOS
// los módulos, sin importar lo guardado en la base. Se evalúa siempre en el servidor, a
// partir del correo de la fila.
//
// IMPORTANTE: sin verificación de correo, esa regla solo es segura si NADIE puede obtener
// un correo de estos dominios por su cuenta. Por eso el registro público (api/registro.ts)
// los rechaza y el cambio de correo propio (api/auth/me.ts) no permite pasar a ellos: estas
// cuentas solo las crea un administrador desde Gestión de usuarios. Todas esas
// protecciones usan tieneAccesoTotal(), así que cubren cada dominio de la lista.
// Al agregar un dominio, revisa antes que en la tabla `empleados` no haya ya cuentas de ese
// dominio que no sean del equipo: pasarían a tener acceso total de inmediato.
// (src/lib/accesoTotal.ts repite la lista para el cliente: mantenerlas iguales.)
// ============================================================================

export const DOMINIOS_ACCESO_TOTAL = ["@mercurymethods.com", "@metisnexa.com"] as const;

/**
 * Un módulo por ítem del sidebar. "rrhh" es la administración de Nómina (solicitudes, incapacidades,
 * documentos, empleados y nómina); la Nómina personal, Inicio y Mi Perfil son para todos.
 */
export type Modulo = "estrategica" | "comercial" | "operativa" | "informacion" | "pos" | "trazabilidad" | "contable" | "rrhh" | "usuarios";
export type Nivel = "ver" | "editar";
export type PermisosModulos = Partial<Record<Modulo, Nivel>>;

export const MODULOS: Modulo[] = ["estrategica", "comercial", "operativa", "informacion", "pos", "trazabilidad", "contable", "rrhh", "usuarios"];
const MODULOS_ADMIN: Modulo[] = ["estrategica", "comercial", "operativa", "informacion", "rrhh", "usuarios"];
/** Antes los cuatro primeros eran un solo módulo "negocio": si una fila aún lo trae, vale para los cuatro. */
const GRUPO_NEGOCIO: Modulo[] = ["estrategica", "comercial", "operativa", "informacion"];

export function tieneAccesoTotal(correo: string | null | undefined): boolean {
  if (typeof correo !== "string") return false;
  const c = correo.trim().toLowerCase();
  return DOMINIOS_ACCESO_TOTAL.some((d) => c.endsWith(d)); // con la @ incluida: «x@evil-metisnexa.com» y los subdominios no cuentan
}

/** Limpia lo que venga de la base o del cliente: solo módulos y niveles válidos. */
export function sanearPermisos(crudo: unknown): PermisosModulos {
  const limpio: PermisosModulos = {};
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) return limpio;
  const origen = crudo as Record<string, unknown>;
  for (const m of MODULOS) {
    const nivel = origen[m];
    if (nivel === "ver" || nivel === "editar") limpio[m] = nivel;
  }
  const antiguo = origen.negocio;
  if (antiguo === "ver" || antiguo === "editar") for (const m of GRUPO_NEGOCIO) limpio[m] ??= antiguo;
  return limpio;
}

/** Permisos efectivos de una fila de `empleados`. */
export function permisosEfectivos(fila: { correo?: string | null; permisos_modulos?: unknown }): PermisosModulos {
  if (tieneAccesoTotal(fila.correo)) return Object.fromEntries(MODULOS.map((m) => [m, "editar"])) as PermisosModulos;
  return sanearPermisos(fila.permisos_modulos);
}

/** true si tiene el nivel pedido en alguno de los módulos indicados. */
export function cumple(permisos: PermisosModulos, modulos: Modulo | Modulo[], nivel: Nivel): boolean {
  return (Array.isArray(modulos) ? modulos : [modulos]).some((m) => permisos[m] === "editar" || (nivel === "ver" && permisos[m] === "ver"));
}

/** Rol "administrador" heredado del portal: se deriva, ya no se guarda: tiene acceso a algún módulo de administración. */
export function esAdminEfectivo(fila: { correo?: string | null; permisos_modulos?: unknown }): boolean {
  const p = permisosEfectivos(fila);
  return MODULOS_ADMIN.some((m) => !!p[m]);
}
