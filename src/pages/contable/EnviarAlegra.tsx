import { BotonGuia } from "../../components/GuiaVivo";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pause, Send } from "lucide-react";
import { Card } from "../../components/Card";
import { Button, Input, Select } from "../../components/ui";
import { useAcceso } from "../../auth/acceso";
import {
  ContableError,
  FUENTE_BANCOLOMBIA,
  alegraApi,
  contableApi,
  type CuentaBancariaAlegra,
  type EstadoMesAlegra,
  type LoteImportado,
  type MesEnviado,
  type PlanEnvio,
} from "../../lib/contableApi";
import { AvisoDemoSimulado, ErrorCaja, TD, TD_NUM, TH, Tabla, pesos2 } from "./comunes";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const mensajeDe = (e: unknown, defecto: string) => (e instanceof Error ? e.message : defecto);

const ETIQUETA_ESTADO: Record<EstadoMesAlegra, { texto: string; clase: string }> = {
  abierta: { texto: "Cargando", clase: "bg-accent-300/30 text-brand-800" },
  cargada: { texto: "Cargado, falta el borrador", clase: "bg-accent-300/30 text-brand-800" },
  borrador: { texto: "Borrador en Alegra", clase: "bg-[var(--surface-muted)] text-[var(--text-primary)]" },
  cerrada: { texto: "Cerrada", clase: "bg-green-100 text-green-800" },
};

/**
 * Envía a Alegra los movimientos de un mes de un extracto (con la cuenta contable ya asignada en «Conciliar») y deja el
 * borrador de la conciliación mensual. El mismo proceso que se hizo con scripts, ahora con sus reglas por diseño:
 * una sola carga a la vez, alertas antes de enviar y confirmación expresa. Ver api/_lib/contableAlegra.ts.
 */
export function EnviarAlegra() {
  const acceso = useAcceso();
  const puedeEditar = acceso.editar("contable");

  const [lotes, setLotes] = useState<LoteImportado[]>([]);
  const [cuentas, setCuentas] = useState<CuentaBancariaAlegra[]>([]);
  const [meses, setMeses] = useState<MesEnviado[]>([]);
  const [fuente, setFuente] = useState(FUENTE_BANCOLOMBIA);
  const [mes, setMes] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [agrupar, setAgrupar] = useState(false);
  const [plan, setPlan] = useState<PlanEnvio | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [progreso, setProgreso] = useState<{ creados: number; total: number } | null>(null);
  const [sinTercero, setSinTercero] = useState(0);
  const [errores, setErrores] = useState<{ clave: string; mensaje: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [confirmoAjuste, setConfirmoAjuste] = useState(false);
  const [confirmoReemplazo, setConfirmoReemplazo] = useState(false);
  const [confirmoAnular, setConfirmoAnular] = useState(false);
  const [saldoBancario, setSaldoBancario] = useState("");
  const [estadoAlegra, setEstadoAlegra] = useState<string | null>(null);
  const pausa = useRef(false);

  const destino = { fuente, mes, cuenta };
  const listo = !!fuente && /^\d{4}-\d{2}$/.test(mes) && /^\d+$/.test(cuenta);

  const refrescarMeses = useCallback(() => {
    alegraApi.estado().then(setMeses).catch(() => setMeses([]));
  }, []);

  useEffect(() => {
    if (!puedeEditar) return;
    contableApi.importaciones("extracto").then(setLotes).catch(() => setLotes([]));
    alegraApi.cuentasBancarias().then(setCuentas).catch((e) => setError(mensajeDe(e, "No se pudieron leer las cuentas de Alegra.")));
    refrescarMeses();
  }, [puedeEditar, refrescarMeses]);

  const limpiarMes = () => {
    setPlan(null);
    setProgreso(null);
    setErrores([]);
    setAviso(null);
    setConfirmo(false);
    setConfirmoAjuste(false);
    setConfirmoReemplazo(false);
    setConfirmoAnular(false);
    setEstadoAlegra(null);
  };

  const revisar = async () => {
    if (!listo) return;
    limpiarMes();
    setError(null);
    setRevisando(true);
    try {
      const p = await alegraApi.plan(destino, agrupar);
      setPlan(p);
      setProgreso({ creados: p.resumen.yaCreados, total: p.resumen.aEnviar });
      setSaldoBancario(p.resumen.saldoFinal === null ? "" : String(p.resumen.saldoFinal));
    } catch (e) {
      setError(mensajeDe(e, "No se pudo revisar el mes."));
    } finally {
      setRevisando(false);
    }
  };

  const aplicarAjuste = async () => {
    setError(null);
    setEnviando(true);
    try {
      const r = await alegraApi.ajusteRedondeo(destino);
      const mensaje = r.ajuste
        ? `Listo: la cuenta quedó con 2 decimales (saldo inicial ${pesos2(r.saldoInicialEnAlegra)}) y se creó el ${r.ajuste.tipo === "out" ? "egreso" : "ingreso"} de ajuste de ${pesos2(r.ajuste.monto)}.`
        : "La cuenta quedó con 2 decimales; no hizo falta ajuste.";
      await revisar();
      setAviso(mensaje);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo aplicar el ajuste."));
    } finally {
      setEnviando(false);
    }
  };

  /** Envía lotes pequeños hasta terminar. Se puede pausar; al volver a empezar continúa donde quedó. */
  const enviar = async () => {
    if (!plan || plan.bloqueado || !confirmo) return;
    setError(null);
    setAviso(null);
    setErrores([]);
    pausa.current = false;
    setEnviando(true);
    let choques = 0;
    let esperas = 0;
    try {
      for (;;) {
        if (pausa.current) {
          setAviso("Carga en pausa. Puedes reanudarla cuando quieras.");
          break;
        }
        try {
          const r = await alegraApi.crearPagos(destino, agrupar);
          choques = 0;
          setProgreso({ creados: r.creados, total: r.total });
          setSinTercero(r.sinTercero);
          if (r.errores.length) {
            setErrores(r.errores);
            if (r.espera && ++esperas <= 5) {
              await esperar(5000);
              continue;
            }
            break;
          }
          if (r.completo) {
            setAviso("Carga completa. Ya puedes crear el borrador de la conciliación.");
            break;
          }
        } catch (e) {
          if (e instanceof ContableError && e.status === 409 && ++choques <= 8) {
            await esperar(2500);
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      setError(mensajeDe(e, "Se interrumpió el envío. Vuelve a intentar: continúa donde quedó."));
    } finally {
      setEnviando(false);
      refrescarMeses();
    }
  };

  const crearBorrador = async () => {
    const saldo = Number(saldoBancario.replace(",", "."));
    if (!Number.isFinite(saldo)) {
      setError("Escribe el saldo bancario del extracto al cierre del mes.");
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      const r = await alegraApi.crearBorrador(destino, saldo, confirmoReemplazo);
      setAviso(`Borrador creado en Alegra (conciliación ${r.conciliacionId}, ${r.pagos} movimientos). Ábrelo en Alegra, marca todos los movimientos, revisa que la diferencia sea 0,00 y concilia.`);
      refrescarMeses();
      for (let i = 0; i < 15; i++) {
        await esperar(4000);
        const e = await alegraApi.borradorEstado(fuente, mes).catch(() => null);
        setEstadoAlegra(e?.estadoAlegra ?? null);
        if (e && e.estadoAlegra && e.estadoAlegra !== "process") break;
      }
    } catch (e) {
      setError(mensajeDe(e, "No se pudo crear el borrador."));
    } finally {
      setEnviando(false);
    }
  };

  const anular = async () => {
    setError(null);
    setEnviando(true);
    try {
      for (let i = 0; i < 400; i++) {
        const r = await alegraApi.anularPagos(fuente, mes);
        setProgreso((p) => (p ? { ...p, creados: r.quedan } : p));
        if (r.errores.length) {
          setErrores(r.errores);
          break;
        }
        if (r.quedan === 0) {
          setAviso("Los pagos creados por el portal para este mes quedaron anulados (siguen visibles en Alegra; no se borra nada).");
          break;
        }
      }
      refrescarMeses();
    } catch (e) {
      setError(mensajeDe(e, "No se pudieron anular los pagos."));
    } finally {
      setEnviando(false);
    }
  };

  const marcarCierre = async (cerrado: boolean) => {
    try {
      await alegraApi.marcarCierre(fuente, mes, cerrado);
      refrescarMeses();
      await revisar();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo actualizar el estado."));
    }
  };

  if (!puedeEditar) {
    return (
      <Card title="Enviar a Alegra">
        <p className="text-sm text-[var(--text-secondary)]">Enviar movimientos a Alegra requiere permiso de edición en Gestión Contable. Pídelo en Gestión de usuarios.</p>
      </Card>
    );
  }

  const rojas = plan?.alertas.filter((a) => a.nivel === "roja") ?? [];
  const amarillas = plan?.alertas.filter((a) => a.nivel === "amarilla") ?? [];
  const necesitaAjuste = !!plan?.ajusteRedondeo;
  const completo = !!plan && plan.resumen.aEnviar > 0 && (progreso?.creados ?? 0) >= plan.resumen.aEnviar;
  const estadoMes = plan?.resumen.estado ?? null;
  const hayBorradorAjeno = amarillas.some((a) => a.codigo === "borrador-abierto");
  const porcentaje = progreso && progreso.total ? Math.round((progreso.creados / progreso.total) * 100) : 0;
  const etiqueta = "mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

  return (
    <div className="space-y-4">
      <AvisoDemoSimulado />
      <div className="flex justify-end">
        <BotonGuia id="enviar-alegra" texto="Guía de esta pestaña" claro />
      </div>
      <Card title="Enviar el mes a Alegra">
        <p className="mb-3 text-xs text-[var(--text-secondary)]">
          Crea en Alegra los ingresos y egresos del mes con la cuenta contable que asignaste en «Conciliar (cuentas y terceros)» y deja el borrador de la conciliación.
          Alegra guarda un solo borrador por cuenta y crea los pagos uno a uno, así que se trabaja un mes a la vez.
        </p>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className={etiqueta} htmlFor="env-fuente">Extracto</label>
            <Select id="env-fuente" value={fuente} onChange={(e) => { setFuente(e.target.value); limpiarMes(); }}>
              <option value={FUENTE_BANCOLOMBIA}>Bancolombia 0590 (datos del proyecto)</option>
              {lotes.map((l) => (
                <option key={l.id} value={l.id}>{l.cuentaBanco ? `${l.cuentaBanco} · ` : ""}{l.nombreArchivo}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className={etiqueta} htmlFor="env-mes">Mes</label>
            <Input id="env-mes" type="month" value={mes} onChange={(e) => { setMes(e.target.value); limpiarMes(); }} />
          </div>
          <div>
            <label className={etiqueta} htmlFor="env-cuenta">Cuenta bancaria en Alegra</label>
            <Select id="env-cuenta" value={cuenta} onChange={(e) => { setCuenta(e.target.value); limpiarMes(); }}>
              <option value="">Elige la cuenta del extracto…</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>{c.nombre}{c.numero ? ` · ${c.numero}` : ""}</option>
              ))}
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={() => void revisar()} disabled={!listo || revisando || enviando} className="w-full">
              {revisando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              Revisar el mes
            </Button>
          </div>
        </div>
        <label className="mt-3 flex items-start gap-2 text-xs text-[var(--text-secondary)]">
          <input type="checkbox" checked={agrupar} onChange={(e) => { setAgrupar(e.target.checked); limpiarMes(); }} className="mt-0.5" />
          <span>Agrupar por día y cuenta contable (un movimiento por día, tipo y cuenta, con el detalle en las observaciones). Úsalo si el mes tiene miles de filas; ya no cuadra fila por fila con el extracto y debe aprobarlo la contadora.</span>
        </label>
      </Card>

      {error && <ErrorCaja mensaje={error} />}
      {aviso && <p className="rounded-lg bg-green-100 px-3 py-2 text-sm font-semibold text-green-800">{aviso}</p>}

      {plan && (
        <>
          <Card title={`Revisión de ${mes} · ${plan.resumen.cuenta.nombre}`}>
            <div className="grid gap-3 text-sm sm:grid-cols-4">
              <Dato etiqueta="Movimientos del mes" valor={String(plan.resumen.movimientos)} />
              <Dato etiqueta="A crear en Alegra" valor={String(plan.resumen.aEnviar)} />
              <Dato etiqueta="Entradas" valor={pesos2(plan.resumen.entradas)} />
              <Dato etiqueta="Salidas" valor={pesos2(plan.resumen.salidas)} />
              <Dato etiqueta="Saldo inicial del extracto" valor={plan.resumen.saldoInicial === null ? "—" : pesos2(plan.resumen.saldoInicial)} />
              <Dato etiqueta="Saldo final del extracto" valor={plan.resumen.saldoFinal === null ? "—" : pesos2(plan.resumen.saldoFinal)} />
              <Dato etiqueta="Decimales de la cuenta" valor={plan.resumen.cuenta.decimales} />
              <Dato etiqueta="Estado del mes" valor={estadoMes ? ETIQUETA_ESTADO[estadoMes].texto : "Sin cargar"} />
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
          </Card>

          {necesitaAjuste && plan.ajusteRedondeo && (
            <Card title="Ajuste por redondeo del saldo inicial">
              <p className="text-sm text-[var(--text-secondary)]">
                Al pasar la cuenta a 2 decimales, Alegra redondea su saldo inicial a {pesos2(plan.ajusteRedondeo.guardado)}. Se compensa con un {plan.ajusteRedondeo.tipo === "out" ? "egreso" : "ingreso"} de{" "}
                {pesos2(plan.ajusteRedondeo.monto)} a la cuenta de ajustes por aproximación, con fecha de fin de mes. Se guarda una copia de la cuenta antes del cambio. La contadora debe validar esta decisión.
              </p>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmoAjuste} onChange={(e) => setConfirmoAjuste(e.target.checked)} className="mt-0.5" />
                <span>Confirmo que quiero cambiar la cuenta a 2 decimales y crear el ajuste.</span>
              </label>
              <Button className="mt-3" variant="secondary" onClick={() => void aplicarAjuste()} disabled={!confirmoAjuste || enviando || rojas.length > 0}>
                Aplicar ajuste de redondeo
              </Button>
            </Card>
          )}

          <Card title="Crear los movimientos en Alegra">
            {progreso && (
              <div className="mb-3">
                <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    {progreso.creados} de {progreso.total} creados{sinTercero ? ` · ${sinTercero} sin tercero (el NIT no existe como contacto en Alegra)` : ""}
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
            <p className="text-xs text-[var(--text-secondary)]">
              Se crean unos pocos por vez (Alegra tarda varios segundos por movimiento): deja esta pestaña abierta hasta que termine. Si se cierra, vuelve a entrar y continúa donde quedó.
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} className="mt-0.5" />
              <span>
                Confirmo que este mes NO se ha cargado antes por otro medio y que quiero crear {plan.resumen.aEnviar - plan.resumen.yaCreados} movimiento(s) en {plan.resumen.cuenta.nombre}.
              </span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => void enviar()} disabled={plan.bloqueado || necesitaAjuste || !confirmo || enviando || completo || estadoMes === "borrador" || estadoMes === "cerrada"}>
                {enviando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                {plan.resumen.yaCreados > 0 ? "Continuar el envío" : "Enviar a Alegra"}
              </Button>
              {enviando && (
                <Button
                  variant="outline"
                  onClick={() => {
                    pausa.current = true;
                  }}
                >
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  Pausar
                </Button>
              )}
            </div>
            {necesitaAjuste && <p className="mt-2 text-xs text-[var(--text-muted)]">Antes de enviar, aplica o resuelve el ajuste por redondeo de arriba.</p>}
          </Card>

          <Card title="Borrador de la conciliación">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className={etiqueta} htmlFor="env-saldo">Saldo bancario al cierre del mes</label>
                <Input id="env-saldo" inputMode="decimal" value={saldoBancario} onChange={(e) => setSaldoBancario(e.target.value)} />
              </div>
            </div>
            {hayBorradorAjeno && (
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmoReemplazo} onChange={(e) => setConfirmoReemplazo(e.target.checked)} className="mt-0.5" />
                <span>Entiendo que crear este borrador reemplaza el de otro mes que aún no está marcado como cerrado.</span>
              </label>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => void crearBorrador()} disabled={!completo || enviando || estadoMes === "cerrada" || (hayBorradorAjeno && !confirmoReemplazo)}>
                Crear borrador en Alegra
              </Button>
              {estadoMes === "borrador" && (
                <Button variant="outline" onClick={() => void marcarCierre(true)}>
                  Ya la cerré en Alegra
                </Button>
              )}
              {estadoMes === "cerrada" && (
                <Button variant="ghost" onClick={() => void marcarCierre(false)}>
                  Reabrir marca
                </Button>
              )}
            </div>
            {estadoAlegra && <p className="mt-2 text-xs text-[var(--text-secondary)]">Estado en Alegra: {estadoAlegra === "process" ? "procesando…" : estadoAlegra}</p>}
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Después abre la conciliación en Alegra, marca todos los movimientos, revisa que la diferencia sea 0,00 y concilia. Luego pulsa «Ya la cerré en Alegra» y sigue con el mes siguiente.
            </p>
          </Card>

          {plan.resumen.yaCreados > 0 && estadoMes !== "cerrada" && (
            <Card title="Deshacer la carga de este mes">
              <p className="text-sm text-[var(--text-secondary)]">
                Anula en Alegra los pagos que creó el portal para este mes (no se borra nada; siguen visibles como anulados). Alegra no deja anular los que ya están dentro de un borrador de conciliación.
              </p>
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={confirmoAnular} onChange={(e) => setConfirmoAnular(e.target.checked)} className="mt-0.5" />
                <span>Confirmo que quiero anular los pagos creados por el portal para {mes}.</span>
              </label>
              <Button className="mt-3" variant="danger" onClick={() => void anular()} disabled={!confirmoAnular || enviando}>
                Anular los pagos de este mes
              </Button>
            </Card>
          )}
        </>
      )}

      <Card title="Estado de las conciliaciones enviadas desde el portal">
        {meses.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">Todavía no se ha enviado ningún mes desde el portal.</p>
        ) : (
          <Tabla>
            <thead>
              <tr>
                <th className={TH}>Mes</th>
                <th className={TH}>Cuenta Alegra</th>
                <th className={TH}>Modo</th>
                <th className={`${TH} text-right`}>Creados</th>
                <th className={TH}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => (
                <tr key={`${m.fuente}-${m.mes}`}>
                  <td className={TD}>{m.mes}</td>
                  <td className={TD}>{cuentas.find((c) => c.id === m.cuenta)?.nombre ?? m.cuenta}</td>
                  <td className={TD}>{m.agrupar ? "Agrupado" : "Fila por fila"}</td>
                  <td className={TD_NUM}>{m.creados}</td>
                  <td className={TD}>
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${ETIQUETA_ESTADO[m.estado].clase}`}>{ETIQUETA_ESTADO[m.estado].texto}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabla>
        )}
      </Card>
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{etiqueta}</p>
      <p className="font-heading text-base font-bold tabular-nums text-[var(--text-primary)]">{valor}</p>
    </div>
  );
}
