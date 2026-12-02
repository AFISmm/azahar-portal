import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, GraduationCap, X } from "lucide-react";

// ============================================================================
// Guía en vivo: un recorrido sobre la pantalla REAL. Oscurece el fondo, resalta uno por uno los elementos reales (que siguen
// siendo clicables) y muestra un globo con qué hace cada uno. Puede cambiar de pestaña por el usuario y avanzar cuando él
// pulsa lo resaltado. Los recorridos son datos (ver src/pages/contable/guiasVivo.ts); este archivo es solo el motor.
// Selectores de un paso (se prueban en este orden):
//   "texto:<etiqueta>:<fragmento>"  primer <etiqueta> visible cuyo texto contiene el fragmento (sin importar tildes ni mayúsculas)
//   "tab:<fragmento>"               pestaña (role="tab") cuyo texto contiene el fragmento
//   "tarjeta:<fragmento>"           la tarjeta cuyo título contiene el fragmento
//   cualquier otro                  selector CSS normal
// ============================================================================

export interface PasoVivo {
  /** Qué resaltar. Sin selector, el globo sale centrado. */
  selector?: string;
  titulo: string;
  texto: string;
  /** Lugar preferido del globo respecto a lo resaltado. */
  lado?: "arriba" | "abajo";
  /** Selectores en los que se hace clic al entrar al paso (por ejemplo, para abrir la pestaña correcta). */
  antes?: string[];
  /** Avanza solo cuando la persona pulsa lo resaltado. */
  alClic?: boolean;
}

export interface GuiaVivo {
  id: string;
  titulo: string;
  /** Ruta donde ocurre el recorrido (para iniciarlo desde otra pantalla). */
  ruta: string;
  pasos: PasoVivo[];
}

const sinTildes = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const visible = (e: Element): boolean => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";

/** Encuentra el elemento de un paso, o null si todavía no está en pantalla. */
export function localizar(sel: string): HTMLElement | null {
  if (sel.startsWith("texto:")) {
    const [, etiqueta, ...resto] = sel.split(":");
    const frag = sinTildes(resto.join(":"));
    return [...document.querySelectorAll<HTMLElement>(etiqueta)].find((e) => visible(e) && sinTildes(e.textContent ?? "").includes(frag)) ?? null;
  }
  if (sel.startsWith("tab:")) {
    const frag = sinTildes(sel.slice(4));
    return [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((e) => visible(e) && sinTildes(e.textContent ?? "").includes(frag)) ?? null;
  }
  if (sel.startsWith("tarjeta:")) {
    const frag = sinTildes(sel.slice(8));
    const h = [...document.querySelectorAll<HTMLElement>("h3")].find((e) => visible(e) && sinTildes(e.textContent ?? "").includes(frag));
    return h?.closest<HTMLElement>("div.rounded-2xl") ?? null;
  }
  try {
    const e = document.querySelector<HTMLElement>(sel);
    return e && visible(e) ? e : null;
  } catch {
    return null;
  }
}

interface Contexto {
  existe: (id: string) => boolean;
  /** Inicia el recorrido; si está en otra pantalla, primero navega a ella. */
  iniciar: (id: string) => void;
  activo: boolean;
}

const Ctx = createContext<Contexto>({ existe: () => false, iniciar: () => undefined, activo: false });
export const useGuiaVivo = () => useContext(Ctx);

const PAD = 8;
const MARGEN = 12;
const REINTENTOS = 24;

interface Caja {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function GuiaVivoProvider({ guias, children }: { guias: Record<string, GuiaVivo>; children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [guia, setGuia] = useState<GuiaVivo | null>(null);
  const [paso, setPaso] = useState(0);

  const iniciar = useCallback(
    (id: string) => {
      const g = guias[id];
      if (!g) return;
      if (pathname !== g.ruta) navigate(g.ruta);
      setPaso(0);
      // si hubo que navegar, el recorrido espera a que la pantalla nueva esté lista
      setTimeout(() => setGuia(g), pathname !== g.ruta ? 450 : 0);
    },
    [guias, navigate, pathname],
  );

  // ?guia=<id> en la dirección inicia el recorrido al abrir la pantalla (sirve para compartir un enlace)
  useEffect(() => {
    const id = new URLSearchParams(search).get("guia");
    if (!id || !guias[id]) return;
    const t = setTimeout(() => {
      setPaso(0);
      setGuia(guias[id]);
    }, 700);
    return () => clearTimeout(t);
  }, [search, guias]);

  const valor = useMemo<Contexto>(() => ({ existe: (id) => !!guias[id], iniciar, activo: !!guia }), [guias, iniciar, guia]);
  const cerrar = useCallback(() => setGuia(null), []);

  return (
    <Ctx.Provider value={valor}>
      {children}
      {guia && <Recorrido guia={guia} paso={paso} setPaso={setPaso} cerrar={cerrar} />}
    </Ctx.Provider>
  );
}

function Recorrido({ guia, paso, setPaso, cerrar }: { guia: GuiaVivo; paso: number; setPaso: (n: number) => void; cerrar: () => void }) {
  const p = guia.pasos[paso];
  const [caja, setCaja] = useState<Caja | null>(null);
  const [buscando, setBuscando] = useState(true);
  const objetivo = useRef<HTMLElement | null>(null);
  const globo = useRef<HTMLDivElement | null>(null);
  const botonSiguiente = useRef<HTMLButtonElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const total = guia.pasos.length;
  const ultimo = paso >= total - 1;

  const medir = useCallback(() => {
    const e = objetivo.current;
    if (!e || !e.isConnected) return false;
    const r = e.getBoundingClientRect();
    setCaja((c) => (c && c.x === r.left && c.y === r.top && c.w === r.width && c.h === r.height ? c : { x: r.left, y: r.top, w: r.width, h: r.height }));
    return true;
  }, []);

  const siguiente = useCallback(() => (ultimo ? cerrar() : setPaso(paso + 1)), [ultimo, cerrar, setPaso, paso]);
  const anterior = useCallback(() => setPaso(Math.max(0, paso - 1)), [setPaso, paso]);

  // al entrar a un paso: clics previos (pestañas), búsqueda del elemento con reintentos y desplazamiento hasta él
  useEffect(() => {
    let vivo = true;
    objetivo.current = null;
    setCaja(null);
    setBuscando(true);
    const reducido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    (async () => {
      for (const s of p.antes ?? []) {
        localizar(s)?.click();
        await new Promise((r) => setTimeout(r, 160));
      }
      if (!p.selector) {
        if (vivo) setBuscando(false);
        return;
      }
      for (let i = 0; i < REINTENTOS && vivo; i++) {
        const e = localizar(p.selector);
        if (e) {
          objetivo.current = e;
          e.scrollIntoView({ block: "center", inline: "nearest", behavior: reducido ? "auto" : "smooth" });
          medir();
          if (vivo) setBuscando(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 140));
      }
      if (vivo) setBuscando(false); // no apareció: el globo sale centrado
    })();
    return () => {
      vivo = false;
    };
  }, [p, medir]);

  // mientras el paso está abierto se vuelve a medir (scroll, cambios de tamaño, contenido que aparece)
  useEffect(() => {
    const t = setInterval(() => {
      if (p.selector && (!objetivo.current || !objetivo.current.isConnected)) {
        const e = localizar(p.selector);
        if (e) objetivo.current = e;
      }
      if (!medir()) setCaja(null);
    }, 200);
    const alMover = () => medir();
    window.addEventListener("resize", alMover);
    window.addEventListener("scroll", alMover, true);
    return () => {
      clearInterval(t);
      window.removeEventListener("resize", alMover);
      window.removeEventListener("scroll", alMover, true);
    };
  }, [p, medir]);

  // el paso avanza cuando la persona pulsa lo resaltado
  useEffect(() => {
    const e = objetivo.current;
    if (!p.alClic || !e || buscando) return;
    const alClic = () => setTimeout(siguiente, 550);
    e.addEventListener("click", alClic, { once: true });
    return () => e.removeEventListener("click", alClic);
  }, [p, buscando, siguiente]);

  // teclado: Esc cierra; ← → navegan (si el foco no está escribiendo en un campo)
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") return cerrar();
      const t = ev.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (ev.key === "ArrowRight") siguiente();
      if (ev.key === "ArrowLeft") anterior();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [cerrar, siguiente, anterior]);

  useEffect(() => {
    if (!buscando) botonSiguiente.current?.focus({ preventScroll: true });
  }, [paso, buscando]);

  // posición del globo: debajo o encima de lo resaltado; si no cabe, abajo al centro; sin elemento, centrado
  useLayoutEffect(() => {
    const g = globo.current;
    if (!g) return;
    const tw = g.offsetWidth;
    const th = g.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const centrado = { top: Math.max(MARGEN, (vh - th) / 2), left: Math.max(MARGEN, (vw - tw) / 2) };
    if (!caja) return setPos(centrado);
    const abajo = vh - (caja.y + caja.h + PAD) - MARGEN;
    const arriba = caja.y - PAD - MARGEN;
    let top: number;
    if (p.lado === "arriba" && arriba >= th) top = caja.y - PAD - th - MARGEN;
    else if (abajo >= th) top = caja.y + caja.h + PAD + MARGEN;
    else if (arriba >= th) top = caja.y - PAD - th - MARGEN;
    else top = vh - th - MARGEN * 2; // lo resaltado es muy grande: el globo queda abajo, sobre él
    const left = Math.min(Math.max(MARGEN, caja.x + caja.w / 2 - tw / 2), Math.max(MARGEN, vw - tw - MARGEN));
    setPos({ top: Math.max(MARGEN, top), left });
  }, [caja, paso, buscando, p.lado]);

  const hueco = caja ? { x: Math.max(0, caja.x - PAD), y: Math.max(0, caja.y - PAD), w: caja.w + PAD * 2, h: caja.h + PAD * 2 } : null;
  const atenuado = "pointer-events-auto fixed bg-[rgba(20,12,6,0.62)]"; // el fondo oscuro recibe clics (cierra); el hueco de lo resaltado NO
  const sinElemento = !!p.selector && !buscando && !caja;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[1000]" aria-live="polite">
      {hueco ? (
        <>
          <div className={`${atenuado} left-0 right-0 top-0`} style={{ height: hueco.y }} onClick={cerrar} />
          <div className={`${atenuado} left-0 right-0 bottom-0`} style={{ top: hueco.y + hueco.h }} onClick={cerrar} />
          <div className={`${atenuado} left-0`} style={{ top: hueco.y, height: hueco.h, width: hueco.x }} onClick={cerrar} />
          <div className={`${atenuado} right-0`} style={{ top: hueco.y, height: hueco.h, left: hueco.x + hueco.w }} onClick={cerrar} />
          <div
            className="pointer-events-none fixed rounded-xl border-2 border-accent-500 shadow-[0_0_0_4px_rgba(232,119,34,0.25)] motion-safe:animate-pulse"
            style={{ left: hueco.x, top: hueco.y, width: hueco.w, height: hueco.h }}
          />
        </>
      ) : (
        <div className={`${atenuado} inset-0`} onClick={cerrar} />
      )}

      <div
        ref={globo}
        role="dialog"
        aria-label={p.titulo}
        className="pointer-events-auto fixed w-[360px] max-w-[calc(100vw-24px)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 shadow-card"
        style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-accent-500">
            <GraduationCap className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {guia.titulo}
          </p>
          <button type="button" onClick={cerrar} aria-label="Cerrar la guía" className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <h2 className="font-heading text-base font-bold text-[var(--text-primary)]">{p.titulo}</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{p.texto}</p>
        {p.alClic && !sinElemento && <p className="mt-2 rounded-lg bg-accent-300/30 px-2.5 py-1.5 text-xs font-semibold text-brand-800">Haz clic en lo resaltado para continuar.</p>}
        {sinElemento && <p className="mt-2 rounded-lg bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">Esta parte aparece cuando completas el paso anterior en la pantalla; por eso no hay nada resaltado todavía.</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            Paso {paso + 1} de {total}
          </span>
          <div className="flex items-center gap-2">
            {paso > 0 && (
              <button type="button" onClick={anterior} className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] focus-visible:outline focus-visible:outline-2">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Anterior
              </button>
            )}
            <button ref={botonSiguiente} type="button" onClick={siguiente} className="inline-flex items-center gap-1 rounded-lg bg-accent-500 px-3 py-1.5 text-xs font-bold text-brand-900 hover:bg-accent-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              {ultimo ? "Terminar" : "Siguiente"}
              {!ultimo && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Botón «Guía de esta pantalla»: inicia el recorrido en vivo de esa pantalla o pestaña. */
export function BotonGuia({ id, texto = "Guía de esta pantalla", claro = false }: { id: string; texto?: string; claro?: boolean }) {
  const g = useGuiaVivo();
  if (!g.existe(id)) return null;
  return (
    <button
      type="button"
      onClick={() => g.iniciar(id)}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
        claro ? "border border-brand-800 text-brand-800 hover:bg-cream-200" : "bg-cream-100/10 text-cream-100 ring-1 ring-cream-100/30 hover:bg-cream-100/20"
      }`}
    >
      <GraduationCap className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      {texto}
    </button>
  );
}
