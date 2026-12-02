-- ============================================================================
-- Gestión Contable: importación de archivos y conciliación bancaria estilo Alegra. Idempotente.
-- Estas tablas también se crean solas la primera vez que se usa el módulo (api/_lib/contableImportar.ts);
-- este archivo es la referencia (y sirve para crearlas a mano en Vercel Postgres).
-- ============================================================================

-- Un lote por archivo importado. `filas` guarda todas las filas tal como venían (objetos columna → valor);
-- `mapeo` dice qué columna es cada dato clave del destino (p. ej. {"nit": "NIT", "nombre": "RAZON SOCIAL"}).
-- destino: extracto | factura-compra | factura-venta | comprobante | tercero | catalogo
create table if not exists contable_importaciones (
  id text primary key default gen_random_uuid()::text,
  nombre_archivo text not null,
  formato text,
  destino text not null,
  sugerido_ia text,
  confianza numeric,
  encabezados jsonb not null default '[]'::jsonb,
  mapeo jsonb not null default '{}'::jsonb,
  filas jsonb not null default '[]'::jsonb,
  n_filas integer not null default 0,
  cuenta_banco text,
  creado_por text,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);
create index if not exists contable_importaciones_destino_idx on contable_importaciones (destino, creado_en desc);

-- Cuenta contable y tercero asignados a cada movimiento de un extracto (fuente = 'bancolombia-0590' o el id de un lote importado).
create table if not exists contable_conciliacion (
  fuente text not null,
  mov_clave text not null,
  cuenta_puc text,
  cuenta_nombre text,
  tercero_nit text,
  tercero_nombre text,
  conciliado boolean not null default false,
  actualizado_por text,
  actualizado_en timestamptz not null default now(),
  primary key (fuente, mov_clave)
);

-- ============================================================================
-- Conciliación bancaria → ENVIAR A ALEGRA (api/_lib/contableAlegra.ts). También se crean solas al primer uso.
-- ============================================================================

-- Un registro por extracto y mes: a qué cuenta bancaria de Alegra va, si se carga agrupado, en qué estado está
-- (abierta | cargada | borrador | cerrada), el bloqueo de carga y el borrador creado en Alegra.
create table if not exists contable_alegra_cargas (
  fuente text not null,
  mes text not null,
  cuenta_alegra text not null,
  agrupar boolean not null default false,
  estado text not null default 'abierta',
  bloqueado_hasta timestamptz,
  conciliacion_id text,
  saldo_bancario numeric,
  creado_por text,
  actualizado_por text,
  actualizado_en timestamptz not null default now(),
  primary key (fuente, mes)
);

-- Un registro por movimiento (o grupo) enviado. La fila se reserva ANTES de enviar: así dos peticiones nunca crean el mismo pago.
-- estado: enviando | creado | anulado | error. La clave 'AJUSTE-REDONDEO' es el ajuste del saldo inicial.
create table if not exists contable_alegra_pagos (
  fuente text not null,
  clave text not null,
  mes text not null,
  tipo text,
  monto numeric,
  estado text not null default 'enviando',
  pago_id text,
  sin_tercero boolean not null default false,
  mensaje text,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  primary key (fuente, clave)
);
create index if not exists contable_alegra_pagos_mes_idx on contable_alegra_pagos (fuente, mes);

-- Cada escritura en Alegra: quién, qué y con qué resultado (incluye la copia de la cuenta bancaria antes de cambiar sus decimales).
create table if not exists contable_alegra_auditoria (
  id bigserial primary key,
  en timestamptz not null default now(),
  por text,
  accion text not null,
  fuente text,
  mes text,
  detalle jsonb
);

-- ============================================================================
-- Publicar NOTAS CONTABLES por hoja en Alegra (api/_lib/contableNotas.ts). También se crean solas al primer uso.
-- ============================================================================

-- Terceros de Alegra (NIT sin dígito de verificación -> id de contacto), para asignar el tercero a cada línea sin consultar uno por uno.
create table if not exists contable_alegra_contactos (
  nit text primary key,
  contacto_id text not null,
  nombre text,
  actualizado_en timestamptz not null default now()
);

-- Una publicación por hoja importada: fecha, marca para reconocerla en Alegra, líneas por trozo y bloqueo.
create table if not exists contable_notas_cargas (
  lote text primary key,
  fecha text not null,
  marca text not null,
  lineas integer not null,
  total_trozos integer,
  bloqueado_hasta timestamptz,
  creado_por text,
  actualizado_en timestamptz not null default now()
);

-- Un registro por comprobante publicado (cada comprobante de la hoja se parte en trozos cuadrados). La fila se reserva ANTES de enviar.
-- estado: enviando | creado | anulado | error | dudoso (Alegra no respondió: se busca la marca antes de reintentar).
create table if not exists contable_notas_trozos (
  lote text not null,
  num text not null,
  parte integer not null,
  de integer not null,
  estado text not null default 'enviando',
  diario_id text,
  lineas integer,
  sin_tercero integer not null default 0,
  mensaje text,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  primary key (lote, num, parte)
);

-- ============================================================================
-- RECLASIFICAR FACTURAS DE VENTA SINCRONIZADAS (api/_lib/contableReclasif.ts). También se crea sola al primer uso.
-- ============================================================================

-- Una fila por factura de un libro importado: el comprobante ya armado (revierte el asiento automático de Alegra y pone el del libro),
-- su estado (preparada | problema | enviando | creado | anulado | error | dudoso) y el id del comprobante publicado en Alegra.
-- La fila se reclama de forma atómica antes de enviarla: dos envíos en paralelo nunca publican la misma factura.
create table if not exists contable_reclasif_facturas (
  lote text not null,
  doc text not null,
  fecha text not null,
  estado text not null default 'preparada',
  factura jsonb,
  entradas jsonb,
  observaciones text,
  sin_tercero integer not null default 0,
  diario_id text,
  verificado boolean not null default false,
  mensaje text,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  primary key (lote, doc)
);
create index if not exists contable_reclasif_facturas_dia_idx on contable_reclasif_facturas (lote, fecha, estado);
