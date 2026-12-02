import { useEffect, useState, type ReactNode } from "react";

/** Resultado de una consulta que puede fallar (p. ej. por permisos) sin tumbar el tablero. */
export type Carga<T> = { estado: "cargando" } | { estado: "ok"; datos: T } | { estado: "error" };

/** Ejecuta `f` una vez cuando `activo` es true. Si falla queda en «error» y la pantalla muestra «—». */
export function useCargaSegura<T>(activo: boolean, f: () => Promise<T>): Carga<T> {
  const [r, setR] = useState<Carga<T>>({ estado: "cargando" });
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

/** Muestra el valor derivado de una carga, o «—» mientras carga o si falló. */
export const valorDe = <T,>(c: Carga<T>, f: (d: T) => ReactNode): ReactNode => (c.estado === "ok" ? f(c.datos) : "—");
