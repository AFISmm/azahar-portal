import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, BookOpen, Boxes, CheckCircle2, Circle, Home, Landmark, Lightbulb, Receipt, RotateCcw, Upload, UsersRound, Wallet,
} from "lucide-react";
import { PageHeader } from "../../components/PageHeader";
import { Card } from "../../components/Card";
import { Button } from "../../components/ui";
import { BotonGuia } from "../../components/GuiaVivo";
import { IS_DEMO_MODE } from "../../lib/backendMode";
import { AccesoDenegado, Pestanas, usePermisoContable } from "./comunes";

// ============================================================================
// Guía y demostración de Gestión Contable: qué hace cada sección, recorridos paso a paso para aprender el flujo completo
// (con casilla de avance que se recuerda en este equipo), reglas, glosario y preguntas frecuentes.
// Es contenido fijo: no consulta datos ni escribe en Alegra. En modo demo cada recorrido dice qué datos de ejemplo elegir.
// ============================================================================

type Seccion = "mapa" | "recorridos" | "reglas";

interface Modulo {
  ruta: string;
  titulo: string;
  Icono: typeof Home;
  paraQue: string;
  puedes: string[];
  permiso: string;
}

const MODULOS: Modulo[] = [
  {
    ruta: "/contable",
    titulo: "Tablero",
    Icono: Home,
    paraQue: "Una vista rápida del estado del trabajo contable en Alegra.",
    puedes: [
      "Ver cuántos comprobantes hay, cuántos meses de conciliación cuadran y cuántos pagos de nómina faltan por subir.",
      "Personalizarlo con el botón «Personalizar»: mover los widgets, cambiar su tamaño, agregar o quitar.",
      "Hacer clic en un widget para ir a la pantalla de ese tema.",
    ],
    permiso: "Cualquier persona con acceso al módulo (consulta).",
  },
  {
    ruta: "/contable/comprobantes",
    titulo: "Comprobantes contables",
    Icono: Receipt,
    paraQue: "Consultar los comprobantes de Alegra y publicar en Alegra notas contables y reclasificaciones de facturas.",
    puedes: [
      "«Comprobantes de Alegra»: buscar y filtrar por fecha, texto y estado.",
      "«Comprobantes importados» y «Facturas de compra / venta»: ver los archivos que se cargaron y sus filas.",
      "«Publicar nota en Alegra»: subir una nota de ajuste (por ejemplo saldos iniciales) a Alegra, partida en comprobantes que cuadran.",
      "«Reclasificar facturas»: corregir, factura por factura, las cuentas con que Alegra asienta las ventas, según el libro de la contadora.",
    ],
    permiso: "Consultar: acceso al módulo. Publicar, reclasificar y anular en Alegra: permiso de edición.",
  },
  {
    ruta: "/contable/terceros",
    titulo: "Terceros",
    Icono: UsersRound,
    paraQue: "Ver el estado de los terceros (clientes y proveedores) que faltan en Alegra.",
    puedes: ["Ver cuántos terceros del balance 2025 y de los comprobantes de enero a marzo ya están en Alegra y cuántos faltan.", "Solo se muestran conteos: nunca NIT, correos ni teléfonos."],
    permiso: "Consulta.",
  },
  {
    ruta: "/contable/catalogo",
    titulo: "Catálogo de productos",
    Icono: Boxes,
    paraQue: "Seguir los productos de Alegra y la actualización semanal desde el archivo del catálogo.",
    puedes: ["Ver los productos, los cambios ya aplicados en Alegra y las reglas de la actualización semanal.", "Saber cuándo corre la próxima actualización."],
    permiso: "Consulta.",
  },
  {
    ruta: "/contable/conciliacion",
    titulo: "Conciliación bancaria",
    Icono: Landmark,
    paraQue: "Cruzar el extracto del banco con la contabilidad: asignar la cuenta y el tercero de cada movimiento y enviarlos a Alegra.",
    puedes: [
      "«Conciliar (cuentas y terceros)»: elegir un extracto y asignar a cada movimiento su cuenta contable y su tercero; se guarda al instante.",
      "«Enviar a Alegra»: revisar un mes, crear los pagos en Alegra y dejar el borrador de la conciliación.",
      "«Por mes», «Cuentas PUC por mes», «53051501 + 42100501» y «Cobros 13050501»: reportes de cómo va la conciliación.",
      "«Extractos importados»: ver los archivos de extractos cargados.",
    ],
    permiso: "Consultar: acceso al módulo. Asignar cuentas y enviar a Alegra: permiso de edición.",
  },
  {
    ruta: "/contable/importacion",
    titulo: "Importación de archivos",
    Icono: Upload,
    paraQue: "Subir un archivo (Excel, CSV, PDF, imagen…) y decir a qué módulo pertenece su información.",
    puedes: [
      "Paso 1: subir el archivo. Paso 2: confirmar a qué módulo va (la IA sugiere uno). Paso 3: indicar qué columna es cada dato.",
      "Ver una vista previa de las filas antes de importar.",
      "Lo importado alimenta Conciliación, Comprobantes, Terceros y Catálogo.",
    ],
    permiso: "Importar y eliminar: permiso de edición.",
  },
  {
    ruta: "/contable/nomina",
    titulo: "Pagos de nómina",
    Icono: Wallet,
    paraQue: "Ver los pagos de nómina dispersados desde el banco y el asiento que les corresponde en Alegra.",
    puedes: ["Consultar los pagos y el asiento propuesto.", "Se abre desde el widget de nómina del Tablero."],
    permiso: "Consulta.",
  },
  {
    ruta: "/contable/documentacion",
    titulo: "Documentación",
    Icono: BookOpen,
    paraQue: "La bitácora del trabajo contable: qué se hizo, qué está pendiente y quién lo tiene.",
    puedes: ["Línea de tiempo y hitos con su estado.", "Pendientes por responsable, decisiones tomadas, scripts y limitaciones conocidas."],
    permiso: "Consulta.",
  },
];

const GUIA_DE_RUTA: Record<string, string> = {
  "/contable": "tablero",
  "/contable/comprobantes": "comprobantes",
  "/contable/terceros": "terceros",
  "/contable/catalogo": "catalogo",
  "/contable/conciliacion": "conciliacion",
  "/contable/importacion": "importacion",
  "/contable/nomina": "nomina",
  "/contable/documentacion": "documentacion",
};

/** Recorrido en vivo que acompaña a cada recorrido paso a paso. */
const GUIA_VIVO_DE_RECORRIDO: Record<string, string> = { conciliar: "enviar-alegra", nota: "nota", reclasificar: "reclasificar" };

interface Paso {
  id: string;
  titulo: string;
  texto: string;
  ruta?: string;
  etiquetaRuta?: string;
  consejo?: string;
}

interface Recorrido {
  id: string;
  titulo: string;
  resumen: string;
  permiso: string;
  demo: string;
  pasos: Paso[];
}

const RECORRIDOS: Recorrido[] = [
  {
    id: "conciliar",
    titulo: "Conciliar un mes del banco",
    resumen: "Desde el extracto del banco hasta el borrador de la conciliación en Alegra.",
    permiso: "Necesitas permiso de edición en Gestión Contable.",
    demo: "En la demo: elige el extracto «Extracto Davivienda 7043 sep 2026 (DEMO)», el mes 2026-09 y la cuenta «DAVIVIENDA 7043 (DEMO)». Verás la alerta de los 0 decimales.",
    pasos: [
      { id: "c1", titulo: "Importa el extracto del banco", texto: "En Importación de archivos, sube el Excel o CSV del banco, elige «Extractos bancarios» y indica qué columna es la fecha, la descripción, el débito, el crédito y el saldo. Anota también a qué cuenta bancaria corresponde.", ruta: "/contable/importacion", etiquetaRuta: "Ir a Importación", consejo: "Si el extracto trae una columna de saldo, el portal puede comprobar que el mes cuadre antes de enviarlo." },
      { id: "c2", titulo: "Asigna cuenta contable y tercero a cada movimiento", texto: "En Conciliación → «Conciliar (cuentas y terceros)» elige el extracto. Para cada movimiento escribe la cuenta contable (PUC) y, si aplica, el tercero. Se guarda al instante.", ruta: "/contable/conciliacion", etiquetaRuta: "Ir a Conciliación", consejo: "El portal nunca completa las cuentas por su cuenta: un movimiento sin cuenta bloquea el envío." },
      { id: "c3", titulo: "Revisa el mes", texto: "Abre la pestaña «Enviar a Alegra», elige el extracto, el mes y la cuenta bancaria de Alegra, y pulsa «Revisar el mes». Verás los saldos del extracto y las alertas." },
      { id: "c4", titulo: "Lee las alertas", texto: "Las rojas bloquean el envío (movimientos sin cuenta, saldo que no cuadra, una cuenta que no existe en Alegra). Las amarillas solo informan (cuenta con 0 decimales, un borrador abierto de otro mes, cuentas repetidas).", consejo: "Corrige las rojas en «Conciliar» y vuelve a pulsar «Revisar el mes»." },
      { id: "c5", titulo: "Aplica el ajuste de redondeo, si lo pide", texto: "Si la cuenta tiene 0 decimales y el saldo inicial trae centavos, Alegra no deja cerrar la conciliación. El portal ofrece pasar la cuenta a 2 decimales y compensar el redondeo con un movimiento de ajuste. Solo se hace con tu confirmación." },
      { id: "c6", titulo: "Envía los movimientos a Alegra", texto: "Marca la casilla de confirmación y pulsa «Enviar a Alegra». Se crean unos pocos pagos por vez; deja la pestaña abierta hasta que termine. Puedes pausar y continuar donde quedó.", consejo: "Alegra tarda varios segundos por movimiento. Si el mes tiene miles de filas, usa «Agrupar por día y cuenta»; la contadora debe aprobarlo." },
      { id: "c7", titulo: "Crea el borrador de la conciliación", texto: "Confirma el saldo bancario del extracto al cierre del mes y pulsa «Crear borrador en Alegra». Alegra guarda un solo borrador por cuenta: crear uno reemplaza al anterior." },
      { id: "c8", titulo: "Ciérrala en Alegra y sigue con el mes siguiente", texto: "Abre la conciliación en Alegra, marca todos los movimientos, comprueba que la diferencia sea 0,00 y concilia. Vuelve al portal y pulsa «Ya la cerré en Alegra». Después repite con el mes siguiente." },
    ],
  },
  {
    id: "nota",
    titulo: "Publicar una nota contable",
    resumen: "Subir a Alegra una hoja de ajuste (saldos iniciales, nota de ajuste) como comprobantes.",
    permiso: "Necesitas permiso de edición en Gestión Contable.",
    demo: "En la demo: elige «Nota de ajuste 2025 (DEMO)». Primero aparece bloqueada; sincroniza los terceros, vuelve a «Revisar la hoja» y publica.",
    pasos: [
      { id: "n1", titulo: "Importa la hoja como «Comprobantes contables»", texto: "En Importación de archivos sube la hoja y elige «Comprobantes contables». Indica las columnas de fecha, número de comprobante, cuenta, débito, crédito, NIT y descripción.", ruta: "/contable/importacion", etiquetaRuta: "Ir a Importación" },
      { id: "n2", titulo: "Sincroniza los terceros de Alegra", texto: "En Comprobantes → «Publicar nota en Alegra», pulsa «Sincronizar» en la tarjeta de Terceros. Así el portal puede asignar el tercero a cada línea. Se hace una vez y se repite si se crearon contactos nuevos.", ruta: "/contable/comprobantes", etiquetaRuta: "Ir a Comprobantes" },
      { id: "n3", titulo: "Elige la hoja, la fecha y una marca", texto: "La marca (por ejemplo NOTA-AJUSTE-2025) queda en las observaciones de cada comprobante en Alegra para reconocerlos. Las «líneas por comprobante» parten cada comprobante de la hoja en trozos que cuadran. Pulsa «Revisar la hoja»." },
      { id: "n4", titulo: "Lee la revisión", texto: "Verás cuántos comprobantes saldrán y si cuadran. Se bloquea si un comprobante no cuadra, si una cuenta no existe o si faltan sincronizar los terceros. Avisa de los NIT que no existen como contacto (esas líneas salen sin tercero) y del período cerrado." },
      { id: "n5", titulo: "Publica", texto: "Marca la confirmación y pulsa «Publicar en Alegra». Se crea un comprobante por vez; deja la pestaña abierta. Puedes pausar y continuar.", consejo: "Si Alegra rechaza porque el período está cerrado, ábrelo en Alegra y vuelve a intentar." },
      { id: "n6", titulo: "Revisa en Alegra y, si hace falta, anula", texto: "Comprueba los comprobantes en Alegra. «Anular» deshace solo lo que publicó el portal para esa hoja, de a uno; nunca borra nada." },
    ],
  },
  {
    id: "reclasificar",
    titulo: "Reclasificar las facturas de un día",
    resumen: "Corregir las cuentas con que Alegra asienta las ventas, factura por factura, según el libro de la contadora.",
    permiso: "Necesitas permiso de edición en Gestión Contable.",
    demo: "En la demo: elige «Libro por factura oct 2026 (DEMO)». El 2026-10-05 sale limpio; el 2026-10-06 trae una factura con problema que bloquea hasta pulsar «Reintentar».",
    pasos: [
      { id: "r1", titulo: "Importa el libro por factura", texto: "En Importación de archivos sube el libro de la contadora como «Comprobantes contables», con el número de factura en la columna de número, y las columnas de fecha, cuenta, débito, crédito y NIT.", ruta: "/contable/importacion", etiquetaRuta: "Ir a Importación" },
      { id: "r2", titulo: "Sincroniza los terceros", texto: "En Comprobantes → «Publicar nota en Alegra» pulsa «Sincronizar» si aún no lo has hecho.", ruta: "/contable/comprobantes", etiquetaRuta: "Ir a Comprobantes" },
      { id: "r3", titulo: "Elige la hoja y el día", texto: "En «Reclasificar facturas» elige el libro y un día. Los días hasta el 17-sep-2026 aparecen como «ya con scripts»: se hicieron antes y el portal no los repite." },
      { id: "r4", titulo: "Prepara el día", texto: "«Preparar el día» lee cada factura en Alegra y arma su comprobante (revierte el asiento automático y pone el del libro). En este paso no se escribe nada en Alegra.", consejo: "Es seguro repetirlo: continúa donde quedó." },
      { id: "r5", titulo: "Revisa los problemas y las alertas", texto: "Una factura puede no existir en Alegra, tener un impuesto raro o un libro que no cuadra. Corrígela en el libro y usa «Reintentar las facturas con problema». Con problemas pendientes no se puede publicar." },
      { id: "r6", titulo: "Publica el día", texto: "Marca la confirmación y pulsa «Publicar el día». Se publica una factura por vez, con tres envíos a la vez; cada factura se publica una sola vez." },
      { id: "r7", titulo: "Verifica en Alegra", texto: "«Verificar en Alegra» vuelve a leer cada comprobante y comprueba que esté abierto, con la fecha del día, con débitos iguales a créditos y con la marca de la factura." },
      { id: "r8", titulo: "Anula si algo salió mal", texto: "«Anular los comprobantes de este día» deshace lo que publicó el portal, de a uno. Los diarios de ventas viejos (R y D) no se tocan desde el portal." },
    ],
  },
  {
    id: "consultar",
    titulo: "Consultar el estado del trabajo",
    resumen: "Para quien solo consulta: entender dónde va todo sin modificar nada.",
    permiso: "Basta con acceso al módulo.",
    demo: "En la demo: todo lo que ves es de ejemplo; reconoces las pestañas con la insignia DEMO.",
    pasos: [
      { id: "q1", titulo: "Mira el Tablero", texto: "Cada widget resume un tema (comprobantes, conciliación, nómina, catálogo, pendientes). Haz clic en uno para ir a su pantalla. Pulsa «Personalizar» para moverlos, cambiar su tamaño, agregar otros o quitarlos, y «Listo» al terminar.", ruta: "/contable", etiquetaRuta: "Ir al Tablero" },
      { id: "q2", titulo: "Usa el filtro de fechas", texto: "La barra de arriba (Desde / Hasta y atajos como «Último trimestre» o un año) acota las pantallas que tienen fechas. Se recuerda mientras dure la sesión; «Limpiar» la quita." },
      { id: "q3", titulo: "Busca un comprobante", texto: "En Comprobantes → «Comprobantes de Alegra» filtra por estado, fecha o texto. Los comprobantes anteriores a noviembre de 2025 aún no se listan uno a uno.", ruta: "/contable/comprobantes", etiquetaRuta: "Ir a Comprobantes" },
      { id: "q4", titulo: "Lee la Documentación", texto: "La bitácora dice qué se hizo, qué sigue pendiente y quién lo tiene, con las decisiones tomadas y las limitaciones conocidas.", ruta: "/contable/documentacion", etiquetaRuta: "Ir a Documentación" },
    ],
  },
];

const GLOSARIO: [string, string][] = [
  ["PUC", "Plan Único de Cuentas: el código de cuenta contable (por ejemplo 11050502 caja de tarjetas)."],
  ["Tercero", "El cliente, proveedor o entidad a quien se asocia una línea contable, identificado por su NIT."],
  ["Borrador de conciliación", "La conciliación que el portal deja armada en Alegra; tú la cierras en Alegra marcando todos los movimientos."],
  ["Ajuste por aproximación", "Un movimiento de centavos que compensa el redondeo del saldo inicial cuando una cuenta pasa de 0 a 2 decimales."],
  ["Sincronizar terceros", "Copiar al portal los contactos de Alegra (NIT → contacto) para asignar el tercero de cada línea sin consultarlos uno por uno."],
  ["Comprobante contable", "Un asiento con débitos y créditos que cuadran. Una nota de ajuste grande se parte en varios para que Alegra la reciba."],
  ["Reclasificar", "Revertir el asiento genérico que Alegra hizo al sellar una factura y poner el correcto, sin tocar la factura."],
  ["Marca", "Un texto en las observaciones de lo que crea el portal; sirve para reconocerlo, evitar duplicados y anularlo."],
];

const REGLAS: string[] = [
  "El portal nunca borra nada en Alegra: solo anula lo que él mismo creó.",
  "Solo quien tiene permiso de edición en Gestión Contable puede escribir en Alegra, y siempre con una confirmación expresa. Cada acción queda en un registro de auditoría.",
  "Alegra guarda un solo borrador de conciliación por cuenta: trabaja un mes a la vez y ciérralo antes de crear el siguiente.",
  "El portal no puede ver lo que se cargó antes por otros medios. Si un mes, una nota o un día ya se cargó con scripts o a mano, NO lo cargues otra vez: se duplicaría.",
  "Hasta el 17-sep-2026 la reclasificación de facturas ya se hizo con scripts; el portal no la repite.",
  "Deja abierta la pestaña mientras se envía: Alegra crea las cosas de a poco. Si se cierra, vuelve a entrar y continúa donde quedó.",
  "Las alertas rojas bloquean; las amarillas informan. Léelas antes de confirmar.",
  "Las cuentas que el portal asigna por criterio (por ejemplo para filas sin cuenta) deben confirmarse con la contadora.",
];

const PREGUNTAS: [string, string][] = [
  ["¿Qué pasa si se corta el internet a mitad de un envío?", "No se pierde nada ni se duplica: cada movimiento o factura se reserva antes de enviarse. Vuelve a abrir la pantalla, revisa el mes o el día y pulsa «Continuar»; sigue donde quedó."],
  ["¿Puedo deshacer lo que envié?", "Sí, con «Anular»: anula en Alegra lo que creó el portal (queda visible como anulado). No se puede anular un pago que ya está dentro de un borrador de conciliación: en ese caso hazlo desde Alegra."],
  ["¿Por qué me pide sincronizar los terceros?", "Para poder poner el tercero correcto en cada línea. Si no se sincronizan, las líneas con NIT saldrían sin tercero. Se hace una vez y se repite si hay contactos nuevos en Alegra."],
  ["¿Por qué una línea salió «sin tercero»?", "Porque su NIT no existe como contacto en Alegra. Crea el contacto en Alegra, sincroniza de nuevo y, si hace falta, anula y vuelve a publicar."],
  ["¿Qué significa «cuenta con 0 decimales»?", "Algunas cuentas bancarias de Alegra se crearon sin decimales. Si su saldo inicial trae centavos, Alegra no deja cerrar la conciliación. El ajuste de redondeo lo resuelve; la contadora debe validarlo."],
  ["¿Cuánto tarda un envío?", "Alegra crea unos 0,4 movimientos por segundo y un comprobante tarda de 2 a 6 segundos. Un mes de pocos cientos de movimientos toma minutos; uno de miles, horas (por eso existe la opción de agrupar)."],
];

const CLAVE = "azahar.contable.guia.v1";

function leerAvance(): Record<string, true> {
  try {
    const t = localStorage.getItem(CLAVE);
    return t ? (JSON.parse(t) as Record<string, true>) : {};
  } catch {
    return {};
  }
}

function guardarAvance(a: Record<string, true>) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(a));
  } catch {
    /* sin almacenamiento: el avance solo dura mientras la página esté abierta */
  }
}

function Lista({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

function BotonIr({ ruta, children }: { ruta: string; children: ReactNode }) {
  return (
    <Link to={ruta} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-800 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-cream-200">
      {children}
      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
    </Link>
  );
}

function Mapa() {
  return (
    <div className="space-y-4">
      <Card title="Cómo se trabaja en el módulo">
        <ol className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          {["Importar el archivo", "Asignar cuenta y tercero", "Enviar a Alegra", "Cerrar en Alegra", "Documentar"].map((p, i, a) => (
            <li key={p} className="flex items-center gap-2">
              <span className="rounded-full bg-brand-800 px-3 py-1 text-xs text-cream-100">
                {i + 1}. {p}
              </span>
              {i < a.length - 1 && <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          Quien solo consulta puede ver todas las pantallas; escribir en Alegra exige permiso de edición. Elige una sección abajo para ver qué hace. «Ver en vivo» abre un recorrido sobre la pantalla real, que resalta cada botón y campo; cada pantalla también trae su propio botón «Guía de esta pantalla». Para practicar un proceso completo, ve a «Recorridos paso a paso».
        </p>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {MODULOS.map((m) => (
          <Card key={m.ruta} title={m.titulo} icon={<m.Icono className="h-5 w-5 text-accent-500" strokeWidth={1.75} />} actions={
              <span className="flex flex-wrap items-center gap-2">
                <BotonGuia id={GUIA_DE_RUTA[m.ruta] ?? ""} texto="Ver en vivo" claro />
                <BotonIr ruta={m.ruta}>Abrir</BotonIr>
              </span>
            }
          >
            <p className="mb-2 text-sm font-semibold text-[var(--text-primary)]">{m.paraQue}</p>
            <Lista items={m.puedes} />
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Quién: {m.permiso}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

function Recorridos() {
  const [actual, setActual] = useState(RECORRIDOS[0].id);
  const [avance, setAvance] = useState<Record<string, true>>(leerAvance);
  useEffect(() => guardarAvance(avance), [avance]);
  const alternar = useCallback((id: string) => {
    setAvance((a) => {
      const n = { ...a };
      if (n[id]) delete n[id];
      else n[id] = true;
      return n;
    });
  }, []);
  const r = RECORRIDOS.find((x) => x.id === actual) ?? RECORRIDOS[0];
  const hechos = r.pasos.filter((p) => avance[p.id]).length;
  const pct = Math.round((hechos / r.pasos.length) * 100);
  return (
    <div className="space-y-4">
      <Pestanas valor={actual} onCambiar={setActual} demo={false} opciones={RECORRIDOS.map((x) => ({ clave: x.id, etiqueta: x.titulo }))} />
      <Card
        title={r.titulo}
        actions={
          <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setAvance((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !r.pasos.some((p) => p.id === k))) as Record<string, true>)}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reiniciar
          </Button>
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">{r.resumen}</p>
        <p className="mt-1 text-xs font-semibold text-[var(--text-muted)]">{r.permiso}</p>
        {GUIA_VIVO_DE_RECORRIDO[r.id] && (
          <div className="mt-3">
            <BotonGuia id={GUIA_VIVO_DE_RECORRIDO[r.id]} texto="Ver este recorrido en vivo sobre la pantalla" claro />
          </div>
        )}
        {IS_DEMO_MODE && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-accent-300/30 px-3 py-2 text-xs font-semibold text-brand-800">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {r.demo}
          </p>
        )}
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
            <span>{hechos} de {r.pasos.length} pasos</span>
            <span>{pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
            <div className="h-full bg-accent-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <ol className="mt-4 space-y-3">
          {r.pasos.map((p, i) => {
            const hecho = !!avance[p.id];
            return (
              <li key={p.id} className={`rounded-xl border p-4 transition ${hecho ? "border-green-300 bg-green-50/60" : "border-[var(--border-subtle)] bg-[var(--surface-card)]"}`}>
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => alternar(p.id)}
                    aria-pressed={hecho}
                    aria-label={`${hecho ? "Desmarcar" : "Marcar como hecho"} el paso ${i + 1}`}
                    className="mt-0.5 shrink-0 text-accent-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    {hecho ? <CheckCircle2 className="h-6 w-6 text-green-700" aria-hidden="true" /> : <Circle className="h-6 w-6" aria-hidden="true" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="font-heading text-sm font-bold text-[var(--text-primary)]">
                      {i + 1}. {p.titulo}
                    </p>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">{p.texto}</p>
                    {p.consejo && (
                      <p className="mt-2 flex items-start gap-2 text-xs text-[var(--text-muted)]">
                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {p.consejo}
                      </p>
                    )}
                    {p.ruta && (
                      <div className="mt-3">
                        <BotonIr ruta={p.ruta}>{p.etiquetaRuta ?? "Ir allí"}</BotonIr>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}

function Reglas() {
  return (
    <div className="space-y-4">
      <Card title="Reglas que conviene recordar">
        <Lista items={REGLAS} />
      </Card>
      <Card title="Glosario">
        <dl className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {GLOSARIO.map(([t, d]) => (
            <div key={t}>
              <dt className="text-sm font-bold text-[var(--text-primary)]">{t}</dt>
              <dd className="text-sm text-[var(--text-secondary)]">{d}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title="Preguntas frecuentes">
        <div className="divide-y divide-[var(--border-subtle)]">
          {PREGUNTAS.map(([p, r]) => (
            <details key={p} className="group py-2">
              <summary className="cursor-pointer list-none text-sm font-semibold text-[var(--text-primary)] marker:hidden focus-visible:outline focus-visible:outline-2">{p}</summary>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{r}</p>
            </details>
          ))}
        </div>
      </Card>
    </div>
  );
}

/** Guía y demostración de Gestión Contable. */
export default function ContableGuia() {
  const { tieneAcceso } = usePermisoContable();
  const [seccion, setSeccion] = useState<Seccion>("mapa");
  if (!tieneAcceso) return <AccesoDenegado etapa="Gestión Contable" />;
  return (
    <div className="azahar-fade-in space-y-6">
      <PageHeader breadcrumb="Gestión Contable" title="Guía del módulo" description="Aprende para qué sirve cada sección y practica los procesos completos paso a paso." />
      <Pestanas
        valor={seccion}
        onCambiar={setSeccion}
        demo={false}
        opciones={[
          { clave: "mapa", etiqueta: "Qué hace cada sección" },
          { clave: "recorridos", etiqueta: "Recorridos paso a paso" },
          { clave: "reglas", etiqueta: "Reglas, glosario y preguntas" },
        ]}
      />
      {seccion === "mapa" && <Mapa />}
      {seccion === "recorridos" && <Recorridos />}
      {seccion === "reglas" && <Reglas />}
    </div>
  );
}
