// Recorridos en vivo de Gestión Contable (ver src/components/GuiaVivo.tsx para el motor y los selectores).
// Cada recorrido ocurre sobre la pantalla real. Si un paso apunta a algo que aparece después de una acción de la persona
// (por ejemplo, «Revisar el mes»), el globo avisa que esa parte aparece al completar el paso anterior.

import type { GuiaVivo } from "../../components/GuiaVivo";

const tab = (t: string) => `tab:${t}`;
const tarjeta = (t: string) => `tarjeta:${t}`;
const boton = (t: string) => `texto:button:${t}`;
const COMPROBANTES = "/contable/comprobantes";
const CONCILIACION = "/contable/conciliacion";

const lista: GuiaVivo[] = [
  {
    id: "tablero",
    titulo: "Guía del Tablero",
    ruta: "/contable",
    pasos: [
      { selector: '[data-tour="filtro-fechas"]', titulo: "Filtro de fechas", texto: "Acota las pantallas que tienen fechas: escribe un «Desde» y un «Hasta», o usa un atajo como «Último trimestre» o un año. Se recuerda mientras dure la sesión y «Limpiar» lo quita." },
      { selector: '[data-tour="tablero"]', titulo: "Tus widgets", texto: "Cada tarjeta resume un tema: comprobantes, conciliación, nómina por subir, catálogo, pendientes. Haz clic en una para ir a la pantalla de ese tema." },
      { selector: boton("Personalizar"), titulo: "Personalízalo", texto: "Con «Personalizar» mueves los widgets, cambias su tamaño, agregas otros o quitas los que no necesitas. Pulsa «Listo» al terminar.", lado: "abajo" },
      { selector: "texto:a:Conciliación bancaria", titulo: "El menú del módulo", texto: "Desde aquí vas a cada sección: Comprobantes, Terceros, Catálogo, Conciliación, Importación, Documentación y esta Guía. Cada pantalla tiene su propio botón «Guía de esta pantalla».", lado: "abajo" },
    ],
  },
  {
    id: "comprobantes",
    titulo: "Guía de Comprobantes",
    ruta: COMPROBANTES,
    pasos: [
      { selector: '[role="tablist"]', titulo: "Las pestañas de Comprobantes", texto: "Aquí consultas los comprobantes de Alegra y los archivos importados (comprobantes, facturas de compra y de venta), y desde dos pestañas publicas en Alegra: una nota contable y la reclasificación de facturas." },
      { antes: [tab("Comprobantes de Alegra")], selector: tarjeta("Comprobantes por mes"), titulo: "Comprobantes de Alegra", texto: "Cuántos comprobantes hay por mes y su valor. Debajo puedes buscarlos por texto, estado y fecha. Los anteriores a noviembre de 2025 aún no se listan uno a uno." },
      { antes: [tab("Comprobantes importados")], selector: tarjeta("Comprobantes contables importados"), titulo: "Comprobantes importados", texto: "Los archivos de comprobantes que se subieron. Haz clic en uno para ver sus filas, o usa «Importar archivo» para subir otro." },
      { antes: [tab("Publicar nota en Alegra")], selector: tarjeta("Publicar una nota contable en Alegra"), titulo: "Publicar nota en Alegra", texto: "Sube a Alegra una hoja de ajuste (saldos iniciales, nota de ajuste) como comprobantes que cuadran. Esta pestaña tiene su propia guía en vivo." },
      { antes: [tab("Reclasificar facturas")], selector: tarjeta("Reclasificar facturas de venta sincronizadas"), titulo: "Reclasificar facturas", texto: "Corrige, factura por factura, las cuentas con que Alegra asienta las ventas, según el libro de la contadora. Esta pestaña también tiene su propia guía en vivo." },
    ],
  },
  {
    id: "nota",
    titulo: "Guía: Publicar una nota contable",
    ruta: COMPROBANTES,
    pasos: [
      { antes: [tab("Publicar nota en Alegra")], selector: tarjeta("Publicar una nota contable en Alegra"), titulo: "Qué hace esta pestaña", texto: "Toma una hoja que importaste como «Comprobantes contables» y la publica en Alegra. Cada comprobante de la hoja se parte en trozos que cuadran y se publica uno por vez." },
      { selector: tarjeta("Terceros de Alegra"), titulo: "1. Sincroniza los terceros", texto: "Pulsa «Sincronizar» para copiar al portal los contactos de Alegra. Sin esto, las líneas con NIT saldrían sin tercero. Se hace una vez y se repite si hay contactos nuevos." },
      { selector: "#nota-hoja", titulo: "2. Elige la hoja", texto: "Aparecen las hojas importadas como «Comprobantes contables». Si no ves la tuya, impórtala primero en Importación de archivos." },
      { selector: "#nota-fecha", titulo: "3. Fecha de los comprobantes", texto: "Todos los comprobantes se publican con esta fecha. Si el período está cerrado en Alegra, Alegra lo rechaza." },
      { selector: "#nota-marca", titulo: "4. Marca en Alegra", texto: "Un texto corto (por ejemplo NOTA-AJUSTE-2025) que queda en las observaciones de cada comprobante. Sirve para reconocerlos y para no duplicar." },
      { selector: "#nota-lineas", titulo: "5. Líneas por comprobante", texto: "Alegra no recibe miles de líneas de una vez. Cada comprobante de la hoja se parte en trozos de este tamaño, siempre cuadrados." },
      { selector: boton("Revisar la hoja"), alClic: true, titulo: "6. Revisa la hoja", texto: "Antes de escribir nada, el portal comprueba que cada comprobante cuadre, que las cuentas existan y qué NIT no son contactos de Alegra. Elige una hoja y pulsa este botón." },
      { selector: tarjeta("Revisión de"), titulo: "7. Lee la revisión", texto: "Las alertas rojas bloquean la publicación (un comprobante descuadrado, una cuenta que no existe, terceros sin sincronizar). Las amarillas solo informan (NIT sin contacto, período cerrado)." },
      { selector: tarjeta("Publicar en Alegra"), titulo: "8. Publica", texto: "Marca la confirmación y pulsa «Publicar». Se crea un comprobante por vez, con barra de avance. Puedes pausar y continuar donde quedó; deja la pestaña abierta hasta que termine." },
      { selector: tarjeta("Deshacer la publicación"), titulo: "9. Deshacer", texto: "«Anular» anula en Alegra los comprobantes que publicó el portal para esa hoja, de a uno. Nunca borra nada." },
    ],
  },
  {
    id: "reclasificar",
    titulo: "Guía: Reclasificar facturas",
    ruta: COMPROBANTES,
    pasos: [
      { antes: [tab("Reclasificar facturas")], selector: tarjeta("Reclasificar facturas de venta sincronizadas"), titulo: "Qué hace esta pestaña", texto: "Alegra asienta cada factura de venta con cuentas genéricas. Por cada factura sincronizada se publica un comprobante que revierte ese asiento y pone el del libro de la contadora. No toca la factura." },
      { selector: "#rec-hoja", titulo: "1. Elige el libro por factura", texto: "Es la hoja que importaste como «Comprobantes contables», con el número de factura en la columna de número." },
      { selector: "#rec-dia", titulo: "2. Elige un día", texto: "Se trabaja un día a la vez. Los días hasta el 17-sep-2026 salen como «ya con scripts»: se hicieron antes y el portal no los repite." },
      { selector: boton("Preparar el día"), alClic: true, titulo: "3. Prepara el día", texto: "Lee cada factura en Alegra y arma su comprobante. En este paso NO se escribe nada en Alegra, así que es seguro repetirlo." },
      { selector: tarjeta("Revisión del"), titulo: "4. Revisa problemas y alertas", texto: "Una factura puede no existir en Alegra, tener un impuesto raro o un libro que no cuadra. Con problemas pendientes no se puede publicar; corrígelos y usa «Reintentar»." },
      { selector: boton("Publicar el día"), titulo: "5. Publica el día", texto: "Marca la confirmación y publica. Se publica una factura por vez, con tres envíos a la vez; cada factura se publica una sola vez." },
      { selector: boton("Verificar en Alegra"), titulo: "6. Verifica", texto: "Vuelve a leer cada comprobante en Alegra y comprueba que esté abierto, con la fecha del día, con débitos iguales a créditos y con la marca de la factura." },
      { selector: tarjeta("Deshacer la publicación del día"), titulo: "7. Deshacer", texto: "Anula en Alegra lo que publicó el portal para ese día, de a uno. Los diarios de ventas viejos (R y D) no se tocan desde el portal." },
      { selector: tarjeta("Avance por día"), titulo: "8. Avance por día", texto: "Cuántas facturas tiene cada día, cuántas se leyeron y cuántas se publicaron." },
    ],
  },
  {
    id: "conciliacion",
    titulo: "Guía de Conciliación bancaria",
    ruta: CONCILIACION,
    pasos: [
      { selector: '[role="tablist"]', titulo: "Las pestañas de Conciliación", texto: "Aquí cruzas el extracto del banco con la contabilidad: asignas la cuenta y el tercero de cada movimiento, los envías a Alegra y consultas reportes de cómo va cada mes." },
      { antes: [tab("Conciliar (cuentas y terceros)")], selector: tarjeta("Conciliar movimientos con su cuenta y su tercero"), titulo: "Conciliar", texto: "Elige un extracto y a cada movimiento asígnale su cuenta contable y su tercero; marca los que ya revisaste. Todo se guarda al instante." },
      { selector: '[aria-label="Cuenta bancaria"]', titulo: "Elige el extracto", texto: "Aparece el extracto del proyecto y los que importaste. Al elegir uno se cargan sus movimientos." },
      { selector: '[aria-label="Mostrar"]', titulo: "Filtra lo pendiente", texto: "Muestra todos, solo los pendientes o solo los conciliados. Así ves rápido qué falta." },
      { antes: [tab("Enviar a Alegra")], selector: tarjeta("Enviar el mes a Alegra"), titulo: "Enviar a Alegra", texto: "Crea en Alegra los movimientos del mes y deja el borrador de la conciliación. Esta pestaña tiene su propia guía en vivo." },
      { antes: [tab("Por mes")], selector: tarjeta("Saldo calculado contra el extracto de cada mes"), titulo: "Por mes", texto: "Compara, mes a mes, el saldo que sale de los movimientos con el del extracto, para ver qué meses cuadran." },
      { antes: [tab("Cuentas PUC por mes")], selector: tarjeta("Débitos y créditos por cuenta"), titulo: "Cuentas PUC por mes", texto: "Cuánto se movió en cada cuenta contable en cada mes." },
      { antes: [tab("53051501 + 42100501")], selector: tarjeta("Gasto financiero neto"), titulo: "53051501 + 42100501", texto: "Las comisiones (53051501) menos los intereses (42100501): el gasto financiero neto de cada mes." },
      { antes: [tab("Cobros 13050501")], selector: tarjeta("Resumen de cobros por mes"), titulo: "Cobros 13050501", texto: "Qué parte de los cobros individuales tiene una factura del mismo valor, mes a mes." },
      { antes: [tab("Extractos importados")], selector: tarjeta("Extractos bancarios importados"), titulo: "Extractos importados", texto: "Los extractos que se han subido. Haz clic en uno para ver sus filas o usa «Importar archivo» para subir otro." },
    ],
  },
  {
    id: "enviar-alegra",
    titulo: "Guía: Enviar un mes a Alegra",
    ruta: CONCILIACION,
    pasos: [
      { antes: [tab("Enviar a Alegra")], selector: tarjeta("Enviar el mes a Alegra"), titulo: "Qué hace esta pestaña", texto: "Crea en Alegra los ingresos y egresos de un mes, con la cuenta contable que asignaste en «Conciliar», y deja el borrador de la conciliación. Alegra guarda un solo borrador por cuenta: se trabaja un mes a la vez." },
      { selector: "#env-fuente", titulo: "1. Elige el extracto", texto: "El extracto cuyos movimientos quieres enviar. Antes debes haberle asignado cuenta contable a cada movimiento." },
      { selector: "#env-mes", titulo: "2. Elige el mes", texto: "El mes de ese extracto que vas a enviar." },
      { selector: "#env-cuenta", titulo: "3. Cuenta bancaria en Alegra", texto: "La cuenta de Alegra que corresponde a ese extracto. Elegir la equivocada pondría los movimientos en otro banco." },
      { selector: "texto:label:Agrupar por día", titulo: "Opcional: agrupar", texto: "Crea un movimiento por día, tipo y cuenta en lugar de uno por fila. Úsalo solo si el mes tiene miles de filas; ya no cuadra fila por fila con el extracto y lo debe aprobar la contadora." },
      { selector: boton("Revisar el mes"), alClic: true, titulo: "4. Revisa el mes", texto: "El portal calcula los saldos del extracto y busca problemas antes de escribir nada en Alegra. Elige extracto, mes y cuenta, y pulsa este botón." },
      { selector: tarjeta("Revisión de"), titulo: "5. Lee las alertas", texto: "Las rojas bloquean (movimientos sin cuenta, saldo que no cuadra, una cuenta que no existe en Alegra). Las amarillas informan (cuenta con 0 decimales, un borrador abierto de otro mes, cuentas repetidas)." },
      { selector: tarjeta("Ajuste por redondeo del saldo inicial"), titulo: "Si la cuenta tiene 0 decimales", texto: "Con centavos en el saldo inicial, Alegra no deja cerrar la conciliación. El portal ofrece pasar la cuenta a 2 decimales y compensar el redondeo con un movimiento de ajuste. Solo con tu confirmación." },
      { selector: tarjeta("Crear los movimientos en Alegra"), titulo: "6. Envía a Alegra", texto: "Marca la confirmación y envía. Se crean unos pocos movimientos por vez, con barra de avance; puedes pausar y continuar. Deja la pestaña abierta hasta que termine." },
      { selector: tarjeta("Borrador de la conciliación"), titulo: "7. Crea el borrador", texto: "Confirma el saldo bancario al cierre del mes y crea el borrador en Alegra. Luego ábrelo allí, marca todos los movimientos, comprueba que la diferencia sea 0,00 y concilia. Vuelve y pulsa «Ya la cerré en Alegra»." },
      { selector: tarjeta("Estado de las conciliaciones enviadas desde el portal"), titulo: "8. Estado de cada mes", texto: "Los meses que ya enviaste desde el portal, cuántos movimientos tiene cada uno y en qué estado está: cargando, cargado, borrador o cerrado." },
      { selector: tarjeta("Deshacer la carga de este mes"), titulo: "Deshacer", texto: "Anula en Alegra los pagos que creó el portal para ese mes (nunca borra). No se puede anular un pago que ya está dentro de un borrador de conciliación." },
    ],
  },
  {
    id: "importacion",
    titulo: "Guía de Importación de archivos",
    ruta: "/contable/importacion",
    pasos: [
      { selector: tarjeta("1. Sube el archivo"), titulo: "1. Sube el archivo", texto: "Acepta Excel, CSV, Word, PDF o imagen. El portal lee las columnas y una muestra de las filas." },
      { selector: tarjeta("2. ¿A qué módulo va?"), titulo: "2. ¿A qué módulo va?", texto: "La IA sugiere si es un extracto, facturas, comprobantes, terceros o catálogo, y tú confirmas o eliges otro." },
      { selector: tarjeta("3. ¿Qué columna es cada dato?"), titulo: "3. ¿Qué columna es cada dato?", texto: "Indica qué columna es la fecha, el valor, el NIT… Los datos obligatorios están marcados. Para los comprobantes, el número es el del comprobante (o el de la factura, para reclasificar)." },
      { selector: tarjeta("Vista previa"), titulo: "4. Vista previa", texto: "Comprueba las primeras filas antes de importar. Al importar, el archivo aparece en el módulo que elegiste." },
    ],
  },
  {
    id: "terceros",
    titulo: "Guía de Terceros",
    ruta: "/contable/terceros",
    pasos: [
      { selector: tarjeta("Balance 2025"), titulo: "Balance 2025", texto: "Cuántos terceros del balance 2025 ya existen como contacto en Alegra y cuántos faltan crear. Solo conteos: nunca se muestran NIT, correos ni teléfonos." },
      { selector: tarjeta("Comprobantes de enero a marzo"), titulo: "Enero a marzo de 2026", texto: "Cuántos comprobantes de ese período ya tienen tercero asignado en sus líneas." },
    ],
  },
  {
    id: "catalogo",
    titulo: "Guía del Catálogo de productos",
    ruta: "/contable/catalogo",
    pasos: [
      { selector: tarjeta("Actualización semanal"), titulo: "Actualización semanal", texto: "Cada semana Alegra se actualiza desde el archivo del catálogo. Aquí ves cuándo corre y las reglas que sigue." },
      { selector: tarjeta("Cambios aplicados en Alegra"), titulo: "Cambios aplicados", texto: "Los cambios de precio, SKU y productos nuevos que ya se aplicaron en Alegra." },
      { selector: tarjeta("Productos ("), titulo: "Productos", texto: "La lista de productos del catálogo. Puedes buscar y filtrar." },
    ],
  },
  {
    id: "nomina",
    titulo: "Guía de Pagos de nómina",
    ruta: "/contable/nomina",
    pasos: [
      { selector: tarjeta("Asiento propuesto"), titulo: "Asiento propuesto", texto: "El asiento contable que corresponde a cada pago de nómina: débito a salarios por pagar y crédito al banco." },
      { selector: tarjeta("Pagos ("), titulo: "Pagos de nómina", texto: "Los pagos dispersados desde el banco, con su estado: cuáles ya están en Alegra y cuáles faltan por subir." },
    ],
  },
  {
    id: "documentacion",
    titulo: "Guía de la Documentación",
    ruta: "/contable/documentacion",
    pasos: [
      { selector: tarjeta("Línea de tiempo"), titulo: "Línea de tiempo", texto: "Qué se ha hecho en la contabilidad de Alegra a lo largo del tiempo, con su estado." },
      { selector: tarjeta("Comprobantes por mes"), titulo: "Comprobantes por mes", texto: "Cuántos comprobantes hay contabilizados en cada mes." },
      { selector: tarjeta("Pendientes por responsable"), titulo: "Pendientes", texto: "Las tareas abiertas y quién las tiene." },
      { selector: tarjeta("Decisiones tomadas"), titulo: "Decisiones", texto: "Los criterios que ya se acordaron, para no volver a discutirlos." },
    ],
  },
];

export const GUIAS_VIVO: Record<string, GuiaVivo> = Object.fromEntries(lista.map((g) => [g.id, g]));
