import { BotonGuia } from "../../components/GuiaVivo";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pause, Send } from "lucide-react";
import { Card } from "../../components/Card";
import { Button, Select } from "../../components/ui";
import { useAcceso } from "../../auth/acceso";
import { ContableError, contableApi, reclasifApi, type DiaReclasif, type EstadoReclasif, type LoteImportado } from "../../lib/contableApi";
import { AvisoDemoSimulado, ErrorCaja, TD, TD_NUM, TH, Tabla, num, pesos2 } from "./comunes";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mensajeDe = (e: unknown, defecto: string) => (e instanceof Error ? e.message : defecto);
const etiqueta = "mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]";
const PARALELO = 3; // Alegra acepta comprobantes en paralelo; el servidor reserva cada factura antes de enviarla

/**
 * Reclasificación mensual de las facturas de venta SINCRONIZADAS contra el libro por factura de la contadora: por cada factura se
 * publica un comprobante que revierte el asiento automático de Alegra y pone el del libro. No toca la factura. Un día a la vez.
 * Ver api/_lib/contableReclasif.ts. Hasta el 17-sep-2026 ya se hizo con scripts.
 */
export function ReclasificarFacturas() {
  const acceso = useAcceso();
  const puedeEditar = acceso.editar("contable");

  const [hojas, setHojas] = useState<LoteImportado[]>([]);
  const [hoja, setHoja] = useState("");
  const [dias, setDias] = useState<DiaReclasif[]>([]);
  const [corte, setCorte] = useState("");
  const [dia, setDia] = useState("");
  const [estado, setEstado] = useState<EstadoReclasif | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [progreso, setProgreso] = useState<{ hechas: number; total: number } | null>(null);
  const [errores, setErrores] = useState<{ clave: string; mensaje: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [confirmoAnular, setConfirmoAnular] = useState(false);
  const pausa = useRef(false);

  useEffect(() => {
    if (!puedeEditar) return;
    contableApi.importaciones("comprobante").then(setHojas).catch(() => setHojas([]));
  }, [puedeEditar]);

  const cargarDias = useCallback(async (lote: string) => {
    try {
      const r = await reclasifApi.dias(lote);
      setDias(r.dias);
      setCorte(r.corte);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo leer la hoja."));
    }
  }, []);

  const cargarEstado = useCallback(async (lote: string, d: string) => {
    try {
      const s = await reclasifApi.estado(lote, d);
      setEstado(s);
      setProgreso({ hechas: s.porEstado.creado ?? 0, total: s.facturas });
      return s;
    } catch (e) {
      setError(mensajeDe(e, "No se pudo revisar el día."));
      return null;
    }
  }, []);

  const limpiar = () => {
    setEstado(null);
    setProgreso(null);
    setErrores([]);
    setAviso(null);
    setConfirmo(false);
    setConfirmoAnular(false);
  };

  const elegirHoja = (id: string) => {
    setHoja(id);
    setDia("");
    setDias([]);
    limpiar();
    setError(null);
    if (id) void cargarDias(id);
  };

  const elegirDia = (d: string) => {
    setDia(d);
    limpiar();
    setError(null);
    if (d && hoja) void cargarEstado(hoja, d);
  };

  /** Lee las facturas en Alegra y arma sus comprobantes (no escribe en Alegra). */
  const preparar = async (reintentar: boolean) => {
    setError(null);
    setAviso(null);
    setOcupado("preparar");
    try {
      for (let i = 0; i < 2000; i++) {
        const r = await reclasifApi.preparar(hoja, dia, reintentar);
        setProgreso({ hechas: r.preparadas, total: r.total });
        if (r.fin) break;
      }
      await cargarEstado(hoja, dia);
      setAviso("Facturas leídas en Alegra. Revisa el resumen y las alertas antes de publicar.");
    } catch (e) {
      setError(mensajeDe(e, "Se interrumpió la lectura. Vuelve a pulsar «Preparar el día»: continúa donde quedó."));
    } finally {
      setOcupado(null);
    }
  };

  /** Publica de a una factura, con varios envíos en paralelo; se puede pausar y continuar. */
  const publicar = async () => {
    if (!estado || estado.bloqueado || !confirmo) return;
    setError(null);
    setAviso(null);
    setErrores([]);
    pausa.current = false;
    setOcupado("publicar");
    let detener = false;
    const trabajador = async () => {
      let choques = 0;
      let esperas = 0;
      while (!detener && !pausa.current) {
        try {
          const r = await reclasifApi.publicar(hoja, dia);
          setProgreso({ hechas: r.creadas, total: r.total });
          if (r.errores.length) {
            setErrores((x) => [...x, ...r.errores].slice(-5));
            if (r.espera && ++esperas <= 4) {
              await esperar(6000);
              continue;
            }
            detener = true;
            return;
          }
          if (r.completo || r.total === 0) return;
          if (r.enCurso && r.creadas + r.enCurso >= r.total) return; // las demás ya están en manos de otros envíos
        } catch (e) {
          if (e instanceof ContableError && e.status === 409 && ++choques <= 6) {
            await esperar(2500);
            continue;
          }
          detener = true;
          setError(mensajeDe(e, "Se interrumpió la publicación. Vuelve a intentar: continúa donde quedó."));
          return;
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALELO }, () => trabajador()));
      const s = await cargarEstado(hoja, dia);
      await cargarDias(hoja);
      if (pausa.current) setAviso("Publicación en pausa. Puedes continuarla cuando quieras.");
      else if (s && (s.porEstado.creado ?? 0) >= s.facturas) setAviso("Día publicado completo. Ahora pulsa «Verificar en Alegra».");
    } finally {
      setOcupado(null);
    }
  };

  const verificar = async () => {
    setError(null);
    setOcupado("verificar");
    try {
      let malos: { doc: string; mensaje: string }[] = [];
      let verificados = 0;
      for (let i = 0; i < 400; i++) {
        const r = await reclasifApi.verificar(hoja, dia);
        verificados += r.verificados;
        malos = [...malos, ...r.malos];
        if (r.pendientes === 0 || (r.verificados === 0 && r.malos.length === 0)) break;
        if (r.verificados === 0) break;
      }
      if (malos.length) {
        setErrores(malos.map((m) => ({ clave: m.doc, mensaje: `${m.doc}: ${m.mensaje}` })));
        setError(`${malos.length} comprobante(s) no pasaron la verificación. Revísalos en Alegra.`);
      } else setAviso(`Verificación completa: ${verificados} comprobante(s) releídos en Alegra con estado abierto, fecha del día, débitos = créditos y marca de la factura.`);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo verificar."));
    } finally {
      setOcupado(null);
    }
  };

  const anular = async () => {
    setError(null);
    setOcupado("anular");
    try {
      let fallos = 0;
      for (let i = 0; i < 2000; i++) {
        const r = await reclasifApi.anular(hoja, dia);
        setProgreso((p) => (p ? { ...p, hechas: r.quedan } : p));
        if (r.errores.length) {
          setErrores(r.errores);
          if (++fallos > 3) break;
          await esperar(2000);
          continue;
        }
        if (r.quedan === 0) {
          setAviso("Los comprobantes publicados por el portal para este día quedaron anulados (siguen visibles en Alegra; no se borra nada).");
          break;
        }
      }
      await cargarEstado(hoja, dia);
      await cargarDias(hoja);
    } catch (e) {
      setError(mensajeDe(e, "No se pudieron anular los comprobantes."));
    } finally {
      setOcupado(null);
    }
  };

  if (!puedeEditar) {
    return (
      <Card title="Reclasificar facturas de venta">
        <p className="text-sm text-[var(--text-secondary)]">Reclasificar facturas en Alegra requiere permiso de edición en Gestión Contable. Pídelo en Gestión de usuarios.</p>
      </Card>
    );
  }

  const rojas = estado?.alertas.filter((a) => a.nivel === "roja") ?? [];
  const amarillas = estado?.alertas.filter((a) => a.nivel === "amarilla") ?? [];
  const hechas = estado?.porEstado.creado ?? 0;
  const porcentaje = progreso && progreso.total ? Math.round((progreso.hechas / progreso.total) * 100) : 0;
  const diaInfo = dias.find((d) => d.dia === dia);
  const completoPublicado = !!estado && estado.facturas > 0 && hechas >= estado.facturas;

  return (
    <div className="space-y-4">
      <AvisoDemoSimulado />
      <div className="flex justify-end">
        <BotonGuia id="reclasificar" texto="Guía de esta pestaña" claro />
      </div>
      <Card title="Reclasificar facturas de venta sincronizadas">
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          Alegra asienta cada factura de venta con cuentas genéricas. Por cada factura sincronizada de la hoja se publica UN comprobante que revierte ese asiento automático y pone el del libro por factura.
          No toca la factura. Se trabaja un día a la vez. Hasta el {corte || "17-sep-2026"} ya se hizo con scripts y no se repite. Los diarios de ventas viejos (R y D) no se tocan desde el portal.
        </p>
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          Antes: importa el libro por factura en «Comprobantes importados» como «Comprobantes contables», con el número de factura en la columna de número, y sincroniza los terceros de Alegra en «Publicar nota en Alegra».
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className={etiqueta} htmlFor="rec-hoja">Libro por factura importado</label>
            <Select id="rec-hoja" value={hoja} onChange={(e) => elegirHoja(e.target.value)}>
              <option value="">Elige la hoja…</option>
              {hojas.map((h) => (
                <option key={h.id} value={h.id}>{h.nombreArchivo} ({num(h.filas)} filas)</option>
              ))}
            </Select>
          </div>
          <div>
            <label className={etiqueta} htmlFor="rec-dia">Día</label>
            <Select id="rec-dia" value={dia} onChange={(e) => elegirDia(e.target.value)} disabled={dias.length === 0}>
              <option value="">Elige el día…</option>
              {dias.map((d) => (
                <option key={d.dia} value={d.dia} disabled={d.yaConScripts}>
                  {d.dia} · {num(d.facturas)} facturas{d.yaConScripts ? " · ya con scripts" : d.publicadas ? ` · ${d.publicadas} publicadas` : ""}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {error && <ErrorCaja mensaje={error} />}
      {aviso && <p className="rounded-lg bg-green-100 px-3 py-2 text-sm font-semibold text-green-800">{aviso}</p>}

      {estado && dia && (
        <>
          <Card title={`Revisión del ${dia}`}>
            <div className="grid gap-3 text-sm sm:grid-cols-4">
              <Dato etiqueta="Facturas en el libro" valor={num(estado.facturas)} />
              <Dato etiqueta="Leídas en Alegra" valor={num(estado.preparadas)} />
              <Dato etiqueta="Con problema" valor={num(estado.porEstado.problema ?? 0)} />
              <Dato etiqueta="Publicadas" valor={num(hechas)} />
              <Dato etiqueta="Total facturado" valor={pesos2(estado.totales.total)} />
              <Dato etiqueta="Base (ingreso)" valor={pesos2(estado.totales.base)} />
              <Dato etiqueta="INC" valor={pesos2(estado.totales.inc)} />
              <Dato etiqueta="IVA" valor={pesos2(estado.totales.iva)} />
            </div>
            <div className="mt-4 space-y-2">
              {rojas.map((a) => (
                <p key={a.codigo + a.mensaje} className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {a.mensaje}
                </p>
              ))}
              {amarillas.map((a) => (
                <p key={a.codigo + a.mensaje} className="flex items-start gap-2 rounded-lg bg-accent-300/30 px-3 py-2 text-sm text-brand-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {a.mensaje}
                </p>
              ))}
              {estado.alertas.length === 0 && (
                <p className="flex items-center gap-2 text-sm text-green-800">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Sin alertas.
                </p>
              )}
            </div>
            {estado.problemas.length > 0 && (
              <div className="mt-4">
                <Tabla>
                  <thead>
                    <tr>
                      <th className={TH}>Factura</th>
                      <th className={TH}>Problema</th>
                    </tr>
                  </thead>
                  <tbody>
                    {estado.problemas.map((p) => (
                      <tr key={p.doc}>
                        <td className={TD}>{p.doc}</td>
                        <td className={TD}>{p.mensaje}</td>
                      </tr>
                    ))}
                  </tbody>
                </Tabla>
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => void preparar(false)} disabled={!!ocupado || !!diaInfo?.yaConScripts}>
                {ocupado === "preparar" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                {estado.preparadas > 0 ? "Continuar la lectura" : "Preparar el día"}
              </Button>
              {(estado.porEstado.problema ?? 0) > 0 && (
                <Button variant="outline" onClick={() => void preparar(true)} disabled={!!ocupado}>
                  Reintentar las facturas con problema
                </Button>
              )}
            </div>
          </Card>

          <Card title="Publicar en Alegra">
            {progreso && (
              <div className="mb-3">
                <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                  <span>{progreso.hechas} de {progreso.total} facturas</span>
                  <span>{porcentaje}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div className="h-full bg-accent-500 transition-all" style={{ width: `${porcentaje}%` }} />
                </div>
              </div>
            )}
            {errores.length > 0 && (
              <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-red-800">
                {errores.slice(0, 5).map((e, i) => (
                  <li key={e.clave + i}>{e.mensaje}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[var(--text-secondary)]">Se publica una factura por vez, con {PARALELO} envíos a la vez. Deja esta pestaña abierta hasta que termine; si se cierra, vuelve a entrar y continúa donde quedó.</p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} className="mt-0.5" />
              <span>Confirmo que estas facturas NO se han reclasificado antes por otro medio y que quiero publicar {num(Math.max(0, estado.facturas - hechas))} comprobante(s) con fecha {dia}.</span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => void publicar()} disabled={estado.bloqueado || !confirmo || !!ocupado || completoPublicado}>
                {ocupado === "publicar" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                {hechas > 0 ? "Continuar la publicación" : "Publicar el día"}
              </Button>
              {ocupado === "publicar" && (
                <Button variant="outline" onClick={() => { pausa.current = true; }}>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  Pausar
                </Button>
              )}
              <Button variant="outline" onClick={() => void verificar()} disabled={hechas === 0 || !!ocupado}>
                {ocupado === "verificar" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                Verificar en Alegra
              </Button>
            </div>
          </Card>

          {hechas > 0 && (
            <Card title="Deshacer la publicación del día">
              <p className="text-sm text-[var(--text-secondary)]">Anula en Alegra los comprobantes que publicó el portal para este día (no se borra nada). Se anulan de a uno.</p>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmoAnular} onChange={(e) => setConfirmoAnular(e.target.checked)} className="mt-0.5" />
                <span>Confirmo que quiero anular los comprobantes publicados por el portal para el {dia}.</span>
              </label>
              <Button className="mt-3" variant="danger" onClick={() => void anular()} disabled={!confirmoAnular || !!ocupado}>
                Anular los comprobantes de este día
              </Button>
            </Card>
          )}
        </>
      )}

      {dias.length > 0 && (
        <Card title="Avance por día">
          <Tabla>
            <thead>
              <tr>
                <th className={TH}>Día</th>
                <th className={`${TH} text-right`}>Facturas</th>
                <th className={`${TH} text-right`}>Leídas</th>
                <th className={`${TH} text-right`}>Publicadas</th>
              </tr>
            </thead>
            <tbody>
              {dias.slice(0, 400).map((d) => (
                <tr key={d.dia}>
                  <td className={TD}>{d.dia}{d.yaConScripts ? " (ya con scripts)" : ""}</td>
                  <td className={TD_NUM}>{num(d.facturas)}</td>
                  <td className={TD_NUM}>{num(d.preparadas)}</td>
                  <td className={TD_NUM}>{num(d.publicadas)}</td>
                </tr>
              ))}
            </tbody>
          </Tabla>
        </Card>
      )}
    </div>
  );
}

function Dato({ etiqueta: e, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{e}</p>
      <p className="font-heading text-base font-bold tabular-nums text-[var(--text-primary)]">{valor}</p>
    </div>
  );
}
