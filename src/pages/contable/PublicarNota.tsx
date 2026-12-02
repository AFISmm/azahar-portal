import { BotonGuia } from "../../components/GuiaVivo";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pause, RefreshCw, Send } from "lucide-react";
import { Card } from "../../components/Card";
import { Button, Input, Select } from "../../components/ui";
import { useAcceso } from "../../auth/acceso";
import { ContableError, contableApi, notasApi, type LoteImportado, type PlanNota } from "../../lib/contableApi";
import { AvisoDemoSimulado, ErrorCaja, TD, TD_NUM, TH, Tabla, num, pesos2 } from "./comunes";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mensajeDe = (e: unknown, defecto: string) => (e instanceof Error ? e.message : defecto);
const etiqueta = "mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

/**
 * Publica en Alegra una hoja importada de «Comprobantes contables» (nota de ajuste, saldos iniciales…). Cada comprobante de la
 * hoja se parte en trozos cuadrados y se publica uno por vez, con terceros de Alegra. Ver api/_lib/contableNotas.ts.
 */
export function PublicarNota() {
  const acceso = useAcceso();
  const puedeEditar = acceso.editar("contable");

  const [hojas, setHojas] = useState<LoteImportado[]>([]);
  const [hoja, setHoja] = useState("");
  const [fecha, setFecha] = useState("");
  const [marca, setMarca] = useState("");
  const [lineas, setLineas] = useState(150);
  const [plan, setPlan] = useState<PlanNota | null>(null);
  const [terceros, setTerceros] = useState<number | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [progreso, setProgreso] = useState<{ creados: number; total: number } | null>(null);
  const [sinTercero, setSinTercero] = useState(0);
  const [errores, setErrores] = useState<{ clave: string; mensaje: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [confirmoAnular, setConfirmoAnular] = useState(false);
  const pausa = useRef(false);

  const listo = !!hoja && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && marca.trim().length >= 3;

  const cargarTerceros = useCallback(() => {
    notasApi.contactosEstado().then((d) => setTerceros(d.sincronizados)).catch(() => setTerceros(null));
  }, []);

  useEffect(() => {
    if (!puedeEditar) return;
    contableApi.importaciones("comprobante").then(setHojas).catch(() => setHojas([]));
    cargarTerceros();
  }, [puedeEditar, cargarTerceros]);

  const limpiar = () => {
    setPlan(null);
    setProgreso(null);
    setErrores([]);
    setAviso(null);
    setConfirmo(false);
    setConfirmoAnular(false);
    setSinTercero(0);
  };

  const sincronizar = async () => {
    setError(null);
    setSincronizando(true);
    try {
      let inicio = 0;
      for (let i = 0; i < 400; i++) {
        const r = await notasApi.sincronizarContactos(inicio);
        setTerceros(r.sincronizados);
        if (r.fin) break;
        inicio = r.siguiente;
      }
      setAviso("Terceros de Alegra sincronizados.");
    } catch (e) {
      setError(mensajeDe(e, "No se pudieron sincronizar los terceros."));
    } finally {
      setSincronizando(false);
    }
  };

  const revisar = async () => {
    if (!hoja) return;
    limpiar();
    setError(null);
    setRevisando(true);
    try {
      const p = await notasApi.plan(hoja, lineas);
      setPlan(p);
      setProgreso({ creados: p.resumen.trozosCreados, total: p.resumen.trozos });
      if (p.resumen.carga) {
        setFecha(p.resumen.carga.fecha);
        setMarca(p.resumen.carga.marca);
        setLineas(p.resumen.carga.lineas);
      } else if (!fecha && p.resumen.fechaSugerida) setFecha(p.resumen.fechaSugerida);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo revisar la hoja."));
    } finally {
      setRevisando(false);
    }
  };

  /** Publica un comprobante (o trozo) por llamada hasta terminar. Se puede pausar; al reanudar continúa donde quedó. */
  const publicar = async () => {
    if (!plan || plan.bloqueado || !confirmo || !listo) return;
    setError(null);
    setAviso(null);
    setErrores([]);
    pausa.current = false;
    setPublicando(true);
    let choques = 0;
    let esperas = 0;
    try {
      for (;;) {
        if (pausa.current) {
          setAviso("Publicación en pausa. Puedes reanudarla cuando quieras.");
          break;
        }
        try {
          const r = await notasApi.publicar({ lote: hoja, fecha, marca: marca.trim(), lineas });
          choques = 0;
          setProgreso({ creados: r.creados, total: r.total });
          if (r.sinTercero !== undefined) setSinTercero(r.sinTercero);
          if (r.errores.length) {
            setErrores(r.errores);
            if (r.espera && ++esperas <= 4) {
              await esperar(6000);
              continue;
            }
            break;
          }
          if (r.completo) {
            setAviso("Publicación completa. Revisa los comprobantes en Alegra.");
            break;
          }
        } catch (e) {
          if (e instanceof ContableError && e.status === 409 && ++choques <= 6) {
            await esperar(3000);
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      setError(mensajeDe(e, "Se interrumpió la publicación. Vuelve a intentar: continúa donde quedó."));
    } finally {
      setPublicando(false);
    }
  };

  const anular = async () => {
    setError(null);
    setPublicando(true);
    try {
      let fallos = 0;
      for (let i = 0; i < 600; i++) {
        const r = await notasApi.anular(hoja);
        setProgreso((p) => (p ? { ...p, creados: r.quedan } : p));
        if (r.errores.length) {
          setErrores(r.errores);
          if (++fallos > 3) break;
          await esperar(2000);
          continue;
        }
        if (r.quedan === 0) {
          setAviso("Los comprobantes publicados por el portal para esta hoja quedaron anulados (siguen visibles en Alegra; no se borra nada).");
          break;
        }
      }
      await revisar();
    } catch (e) {
      setError(mensajeDe(e, "No se pudieron anular los comprobantes."));
    } finally {
      setPublicando(false);
    }
  };

  if (!puedeEditar) {
    return (
      <Card title="Publicar nota en Alegra">
        <p className="text-sm text-[var(--text-secondary)]">Publicar comprobantes en Alegra requiere permiso de edición en Gestión Contable. Pídelo en Gestión de usuarios.</p>
      </Card>
    );
  }

  const rojas = plan?.alertas.filter((a) => a.nivel === "roja") ?? [];
  const amarillas = plan?.alertas.filter((a) => a.nivel === "amarilla") ?? [];
  const porcentaje = progreso && progreso.total ? Math.round((progreso.creados / progreso.total) * 100) : 0;
  const completo = !!plan && plan.resumen.trozos > 0 && (progreso?.creados ?? 0) >= plan.resumen.trozos;
  const hayPublicados = (plan?.resumen.trozosCreados ?? 0) > 0 || (progreso?.creados ?? 0) > 0;
  const bloqueadaPorTerceros = rojas.some((a) => a.codigo === "terceros-sin-sincronizar");

  return (
    <div className="space-y-4">
      <AvisoDemoSimulado />
      <div className="flex justify-end">
        <BotonGuia id="nota" texto="Guía de esta pestaña" claro />
      </div>
      <Card title="Publicar una nota contable en Alegra">
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          Publica en Alegra una hoja importada como «Comprobantes contables» (por ejemplo una nota de ajuste). Cada comprobante de la hoja se parte en trozos que cuadran y se publica
          uno por vez, con el tercero de cada línea. Antes de publicar, importa la hoja en la pestaña «Comprobantes importados» indicando las columnas de fecha, número, cuenta, débito, crédito y NIT.
        </p>
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className={etiqueta} htmlFor="nota-hoja">Hoja importada</label>
            <Select id="nota-hoja" value={hoja} onChange={(e) => { setHoja(e.target.value); limpiar(); }}>
              <option value="">Elige la hoja…</option>
              {hojas.map((h) => (
                <option key={h.id} value={h.id}>{h.nombreArchivo} ({num(h.filas)} filas)</option>
              ))}
            </Select>
          </div>
          <div>
            <label className={etiqueta} htmlFor="nota-fecha">Fecha de los comprobantes</label>
            <Input id="nota-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} disabled={!!plan?.resumen.carga} />
          </div>
          <div>
            <label className={etiqueta} htmlFor="nota-marca">Marca en Alegra</label>
            <Input id="nota-marca" value={marca} placeholder="NOTA-AJUSTE-2025" onChange={(e) => setMarca(e.target.value)} disabled={!!plan?.resumen.carga} />
          </div>
          <div>
            <label className={etiqueta} htmlFor="nota-lineas">Líneas por comprobante</label>
            <Input id="nota-lineas" type="number" min={20} max={400} value={lineas} onChange={(e) => setLineas(Math.min(400, Math.max(20, Number(e.target.value) || 150)))} disabled={!!plan?.resumen.carga} />
          </div>
          <div className="flex items-end">
            <Button onClick={() => void revisar()} disabled={!hoja || revisando || publicando} className="w-full">
              {revisando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Revisar la hoja
            </Button>
          </div>
        </div>
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Un comprobante de Alegra tarda varios segundos en crearse, así que se publican de a uno: con ~150 líneas por trozo, una nota de 2.000 líneas son unos 14 comprobantes por cada comprobante de la hoja.
        </p>
      </Card>

      <Card title="Terceros de Alegra" actions={<Button variant="outline" onClick={() => void sincronizar()} disabled={sincronizando || publicando}>{sincronizando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}Sincronizar</Button>}>
        <p className="text-sm text-[var(--text-secondary)]">
          {terceros === null ? "No se pudo consultar." : terceros === 0 ? "Todavía no se han sincronizado. Hazlo antes de publicar una hoja con NIT: si no, las líneas salen sin tercero." : `${num(terceros)} terceros de Alegra guardados en el portal. Vuelve a sincronizar si se crearon contactos nuevos.`}
        </p>
      </Card>

      {error && <ErrorCaja mensaje={error} />}
      {aviso && <p className="rounded-lg bg-green-100 px-3 py-2 text-sm font-semibold text-green-800">{aviso}</p>}

      {plan && (
        <>
          <Card title={`Revisión de ${plan.hoja.nombre}`}>
            <div className="grid gap-3 text-sm sm:grid-cols-4">
              <Dato etiqueta="Comprobantes" valor={num(plan.resumen.comprobantes)} />
              <Dato etiqueta="Líneas" valor={num(plan.resumen.lineas)} />
              <Dato etiqueta="Débitos" valor={pesos2(plan.resumen.debitos)} />
              <Dato etiqueta="Créditos" valor={pesos2(plan.resumen.creditos)} />
              <Dato etiqueta="NIT distintos" valor={num(plan.resumen.nitDistintos)} />
              <Dato etiqueta="NIT sin contacto en Alegra" valor={num(plan.resumen.nitSinContacto)} />
              <Dato etiqueta="Comprobantes a publicar" valor={num(plan.resumen.trozos)} />
              <Dato etiqueta="Ya publicados" valor={num(plan.resumen.trozosCreados)} />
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
              {plan.alertas.length === 0 && (
                <p className="flex items-center gap-2 text-sm text-green-800">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Sin alertas.
                </p>
              )}
            </div>
            {bloqueadaPorTerceros && <p className="mt-2 text-xs text-[var(--text-muted)]">Sincroniza los terceros arriba y vuelve a pulsar «Revisar la hoja».</p>}
            <div className="mt-4">
              <Tabla>
                <thead>
                  <tr>
                    <th className={TH}>Comprobante</th>
                    <th className={`${TH} text-right`}>Líneas</th>
                    <th className={`${TH} text-right`}>Débitos</th>
                    <th className={`${TH} text-right`}>Créditos</th>
                    <th className={`${TH} text-right`}>A publicar</th>
                    <th className={TH}>Cuadra</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.comprobantes.map((c) => (
                    <tr key={c.numero}>
                      <td className={TD}>{c.numero}</td>
                      <td className={TD_NUM}>{num(c.lineas)}</td>
                      <td className={TD_NUM}>{pesos2(c.debitos)}</td>
                      <td className={TD_NUM}>{pesos2(c.creditos)}</td>
                      <td className={TD_NUM}>{c.trozos}</td>
                      <td className={TD}>{c.cuadra ? "Sí" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </Tabla>
            </div>
          </Card>

          <Card title="Publicar en Alegra">
            {progreso && (
              <div className="mb-3">
                <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    {progreso.creados} de {progreso.total} comprobantes publicados{sinTercero ? ` · ${num(sinTercero)} líneas sin tercero (NIT sin contacto en Alegra)` : ""}
                  </span>
                  <span>{porcentaje}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div className="h-full bg-accent-500 transition-all" style={{ width: `${porcentaje}%` }} />
                </div>
              </div>
            )}
            {errores.length > 0 && (
              <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-red-800">
                {errores.slice(0, 5).map((e) => (
                  <li key={e.clave}>{e.mensaje}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-[var(--text-secondary)]">Deja esta pestaña abierta hasta que termine. Si se cierra, vuelve a entrar y continúa donde quedó.</p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} className="mt-0.5" />
              <span>Confirmo que esta hoja NO se ha publicado antes por otro medio y que quiero crear {num(Math.max(0, plan.resumen.trozos - plan.resumen.trozosCreados))} comprobante(s) en Alegra con fecha {fecha || "—"}.</span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => void publicar()} disabled={plan.bloqueado || !listo || !confirmo || publicando || completo}>
                {publicando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                {hayPublicados ? "Continuar la publicación" : "Publicar en Alegra"}
              </Button>
              {publicando && (
                <Button variant="outline" onClick={() => { pausa.current = true; }}>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  Pausar
                </Button>
              )}
            </div>
          </Card>

          {hayPublicados && (
            <Card title="Deshacer la publicación">
              <p className="text-sm text-[var(--text-secondary)]">Anula en Alegra los comprobantes que publicó el portal para esta hoja (no se borra nada; quedan como anulados). Se anulan de a uno.</p>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmoAnular} onChange={(e) => setConfirmoAnular(e.target.checked)} className="mt-0.5" />
                <span>Confirmo que quiero anular los comprobantes publicados por el portal para esta hoja.</span>
              </label>
              <Button className="mt-3" variant="danger" onClick={() => void anular()} disabled={!confirmoAnular || publicando}>
                Anular los comprobantes de esta hoja
              </Button>
            </Card>
          )}
        </>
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
