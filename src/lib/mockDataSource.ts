import type { DataSource } from "./dataSource";
import { tieneAccesoTotal } from "./accesoTotal";
import type {
  ArchivoSubido,
  CertificadoFinca,
  Documento,
  Empleado,
  Finca,
  NominaPago,
  NuevaPqrInput,
  NuevoCertificadoInput,
  NuevoDocumentoInput,
  NuevoEmpleadoInput,
  NuevaFincaInput,
  NuevaSolicitudInput,
  PerfilPropioInput,
  Pqr,
  PqrEstado,
  Solicitud,
  SolicitudEstado,
} from "./types";
import { certificadosFincaSeed, documentosSeed, empleadosSeed, fincasSeed, nominaPagosSeed, solicitudesSeed } from "./mockData";

// Misma llave que usa AuthContext.tsx (DEMO_SESSION_KEY) para saber qué
// empleado es "yo" en modo demo. Se duplica aquí en vez de importarla para
// no crear una dependencia circular entre el data source y el contexto de auth.
const DEMO_SESSION_KEY = "azahar_demo_empleado_id";

// Arreglos en memoria (module-level) que se mutan directamente. Como los
// módulos de ES se cargan una sola vez, todas las páginas comparten la misma
// referencia y ven los cambios entre sí durante la sesión del navegador.
const empleados: Empleado[] = [...empleadosSeed];
const solicitudes: Solicitud[] = [...solicitudesSeed];
const documentos: Documento[] = [...documentosSeed];
const nominaPagos: NominaPago[] = [...nominaPagosSeed];
const fincas: Finca[] = [...fincasSeed];
const certificadosFinca: CertificadoFinca[] = [...certificadosFincaSeed];
const pqrs: Pqr[] = [];

let empleadoSeq = empleados.length + 1;
let solicitudSeq = solicitudes.length + 1;
let documentoSeq = documentos.length + 1;
let fincaSeq = fincas.length + 1;
let certificadoSeq = certificadosFinca.length + 1;
let pqrSeq = 1;

function delay<T>(valor: T): Promise<T> {
  // Pequeña espera simulada para que las pantallas de carga tengan sentido.
  return new Promise((resolve) => setTimeout(() => resolve(valor), 120));
}

const PREFIJO_DEMO_CORPORATIVO = "demo-corp:";
const TODOS_EDITAR: Empleado["permisosModulos"] = {
  estrategica: "editar", comercial: "editar", operativa: "editar", informacion: "editar", pos: "editar", trazabilidad: "editar", contable: "editar", rrhh: "editar", usuarios: "editar",
};

/**
 * Modo demo: un correo de un dominio de acceso total (@mercurymethods.com, @metisnexa.com) entra siempre, aunque no esté entre los
 * empleados de ejemplo, como desarrollador con TODOS los módulos. El id lleva el correo, así la sesión sobrevive a recargar la página.
 */
function empleadoCorporativoDemo(correo: string): Empleado {
  const c = correo.trim().toLowerCase();
  const nombre = c.split("@")[0].split(/[._-]+/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ") || "Cuenta corporativa";
  return {
    id: `${PREFIJO_DEMO_CORPORATIVO}${c}`,
    nombre,
    correo: c,
    cargo: "DESARROLLADOR",
    departamento: "Tecnología y Desarrollo",
    tipoContrato: "Prestación de servicios",
    fechaIngreso: "2026-01-01",
    diasVacacionesDisponibles: 0,
    salario: null,
    rol: "admin",
    estado: "activo",
    avatarUrl: null,
    telefono: null,
    fechaNacimiento: null,
    numeroIdentificacion: null,
    username: c.split("@")[0],
    tipoCuenta: "desarrollador",
    debeCambiarPassword: false,
    accesoTotal: true,
    permisosModulos: { ...TODOS_EDITAR },
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

export const mockDataSource: DataSource = {
  async listEmpleados() {
    return delay([...empleados]);
  },

  async getEmpleado(id) {
    const corporativo = id.startsWith(PREFIJO_DEMO_CORPORATIVO) && tieneAccesoTotal(id.slice(PREFIJO_DEMO_CORPORATIVO.length)) ? empleadoCorporativoDemo(id.slice(PREFIJO_DEMO_CORPORATIVO.length)) : null;
    return delay(empleados.find((e) => e.id === id) ?? corporativo);
  },

  async getEmpleadoByCorreo(correo) {
    const normalizado = correo.trim().toLowerCase();
    const corporativo = tieneAccesoTotal(normalizado) ? empleadoCorporativoDemo(normalizado) : null;
    return delay(empleados.find((e) => e.correo.toLowerCase() === normalizado) ?? corporativo);
  },

  async createEmpleado(input: NuevoEmpleadoInput) {
    const nuevo: Empleado = {
      id: `emp-${empleadoSeq++}`,
      estado: input.estado ?? "activo",
      avatarUrl: input.avatarUrl ?? null,
      telefono: input.telefono ?? null,
      salario: input.salario ?? null,
      fechaNacimiento: input.fechaNacimiento ?? null,
      numeroIdentificacion: input.numeroIdentificacion ?? null,
      username: input.username ?? null,
      tipoCuenta: input.tipoCuenta ?? "empleado",
      debeCambiarPassword: false,
      permisosModulos: {},
      createdAt: new Date().toISOString(),
      nombre: input.nombre,
      correo: input.correo,
      cargo: input.cargo,
      departamento: input.departamento,
      tipoContrato: input.tipoContrato,
      fechaIngreso: input.fechaIngreso,
      diasVacacionesDisponibles: input.diasVacacionesDisponibles,
      rol: input.rol,
    };
    empleados.push(nuevo);
    return delay(nuevo);
  },

  async updateEmpleado(id, patch) {
    const idx = empleados.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error("Empleado no encontrado");
    empleados[idx] = { ...empleados[idx], ...patch };
    return delay(empleados[idx]);
  },

  async deleteEmpleado(id) {
    const idx = empleados.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error("Empleado no encontrado");
    empleados.splice(idx, 1);
    // Mismo comportamiento que los `on delete cascade` de db/schema.sql:
    // al borrar el empleado también desaparecen sus solicitudes, documentos
    // y pagos de nómina asociados.
    for (let i = solicitudes.length - 1; i >= 0; i--) {
      if (solicitudes[i].empleadoId === id) solicitudes.splice(i, 1);
    }
    for (let i = documentos.length - 1; i >= 0; i--) {
      if (documentos[i].empleadoId === id) documentos.splice(i, 1);
    }
    for (let i = nominaPagos.length - 1; i >= 0; i--) {
      if (nominaPagos[i].empleadoId === id) nominaPagos.splice(i, 1);
    }
    return delay(undefined);
  },

  async listSolicitudes(params) {
    let resultado = [...solicitudes];
    if (params?.empleadoId) {
      resultado = resultado.filter((s) => s.empleadoId === params.empleadoId);
    }
    resultado.sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
    return delay(resultado);
  },

  async createSolicitud(input: NuevaSolicitudInput) {
    const nueva: Solicitud = {
      id: `sol-${solicitudSeq++}`,
      empleadoId: input.empleadoId,
      tipo: input.tipo,
      estado: "pendiente",
      fechaInicio: input.fechaInicio ?? null,
      fechaFin: input.fechaFin ?? null,
      motivo: input.motivo ?? null,
      creadoEn: new Date().toISOString(),
      resueltoEn: null,
      resueltoPor: null,
    };
    solicitudes.push(nueva);
    return delay(nueva);
  },

  async resolverSolicitud(id: string, estado: SolicitudEstado, resueltoPor?: string | null) {
    const idx = solicitudes.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error("Solicitud no encontrada");
    solicitudes[idx] = {
      ...solicitudes[idx],
      estado,
      resueltoEn: new Date().toISOString(),
      resueltoPor: resueltoPor ?? null,
    };
    return delay(solicitudes[idx]);
  },

  async listDocumentos(params) {
    let resultado = [...documentos];
    if (params?.empleadoId) {
      resultado = resultado.filter((d) => d.empleadoId === params.empleadoId);
    }
    resultado.sort((a, b) => (a.subidoEn < b.subidoEn ? 1 : -1));
    return delay(resultado);
  },

  async addDocumento(input: NuevoDocumentoInput) {
    const nuevo: Documento = {
      id: `doc-${documentoSeq++}`,
      empleadoId: input.empleadoId,
      nombre: input.nombre,
      tipo: input.tipo,
      url: input.url ?? null,
      subidoEn: new Date().toISOString(),
      subidoPor: input.subidoPor ?? null,
    };
    documentos.push(nuevo);
    return delay(nuevo);
  },

  async listNominaPagos(params) {
    let resultado = [...nominaPagos];
    if (params?.empleadoId) {
      resultado = resultado.filter((n) => n.empleadoId === params.empleadoId);
    }
    resultado.sort((a, b) => (a.fechaPago < b.fechaPago ? 1 : -1));
    return delay(resultado);
  },

  async actualizarEstadoNominaPago(id, estado) {
    const idx = nominaPagos.findIndex((n) => n.id === id);
    if (idx === -1) throw new Error("Pago de nómina no encontrado");
    nominaPagos[idx] = { ...nominaPagos[idx], estado };
    return delay(nominaPagos[idx]);
  },

  async listFincas() {
    const resultado = [...fincas].sort((a, b) => a.nombre.localeCompare(b.nombre));
    return delay(resultado);
  },

  async createFinca(input: NuevaFincaInput) {
    const numero = fincaSeq++;
    const nueva: Finca = {
      id: `fin-${numero}`,
      codigo: `FIN-${String(numero).padStart(4, "0")}`,
      vereda: input.vereda ?? null,
      latitud: input.latitud ?? null,
      longitud: input.longitud ?? null,
      creadoEn: new Date().toISOString(),
      nombre: input.nombre,
      municipio: input.municipio,
      departamento: input.departamento,
      propietario: input.propietario,
      cedulaPropietario: input.cedulaPropietario,
      areaTotal: input.areaTotal,
      areaCafe: input.areaCafe,
      numeroArboles: input.numeroArboles,
      variedad: input.variedad,
    };
    fincas.push(nueva);
    return delay(nueva);
  },

  async listCertificados(params) {
    let resultado = [...certificadosFinca];
    if (params?.fincaId) {
      resultado = resultado.filter((c) => c.fincaId === params.fincaId);
    }
    resultado.sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
    return delay(resultado);
  },

  async createCertificado(input: NuevoCertificadoInput) {
    const nuevo: CertificadoFinca = {
      id: `cert-${certificadoSeq++}`,
      fincaId: input.fincaId,
      nombre: input.nombre,
      entidadCertificadora: input.entidadCertificadora,
      numeroCertificado: input.numeroCertificado ?? null,
      fechaEmision: input.fechaEmision,
      fechaVencimiento: input.fechaVencimiento ?? null,
      creadoEn: new Date().toISOString(),
      creadoPor: null,
    };
    certificadosFinca.push(nuevo);
    return delay(nuevo);
  },

  async actualizarPerfilPropio(patch: PerfilPropioInput) {
    const id = typeof window !== "undefined" ? window.localStorage.getItem(DEMO_SESSION_KEY) : null;
    const idx = empleados.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error("No hay sesión demo activa.");
    empleados[idx] = {
      ...empleados[idx],
      correo: patch.correo ?? empleados[idx].correo,
      username: patch.username !== undefined ? patch.username || null : empleados[idx].username,
      nombre: patch.nombre ?? empleados[idx].nombre,
      fechaNacimiento: patch.fechaNacimiento !== undefined ? patch.fechaNacimiento : empleados[idx].fechaNacimiento,
      numeroIdentificacion: patch.numeroIdentificacion !== undefined ? patch.numeroIdentificacion : empleados[idx].numeroIdentificacion,
      fechaIngreso: patch.fechaIngreso ?? empleados[idx].fechaIngreso,
    };
    return delay(empleados[idx]);
  },

  async listDestinosPqr() {
    const destinos = empleados.filter((e) => e.tipoCuenta === "desarrollador").map((e) => ({ id: e.id, nombre: e.nombre }));
    return delay(destinos);
  },

  async createPqr(input: NuevaPqrInput) {
    const id = typeof window !== "undefined" ? window.localStorage.getItem(DEMO_SESSION_KEY) : null;
    const nuevo: Pqr = {
      id: `pqr-${pqrSeq++}`,
      empleadoId: id ?? "",
      nombre: input.nombre,
      cedula: input.cedula ?? null,
      correo: input.correo,
      adminDestinoId: input.adminDestinoId,
      problema: input.problema,
      adjuntoUrl: input.adjuntoUrl ?? null,
      adjuntoNombre: input.adjuntoNombre ?? null,
      estado: "pendiente",
      comentario: null,
      respuestaAdjuntoUrl: null,
      respuestaAdjuntoNombre: null,
      resueltoEn: null,
      creadoEn: new Date().toISOString(),
    };
    pqrs.push(nuevo);
    return delay(nuevo);
  },

  async listPqrRecibidas() {
    const id = typeof window !== "undefined" ? window.localStorage.getItem(DEMO_SESSION_KEY) : null;
    const resultado = pqrs.filter((p) => p.adminDestinoId === id).sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
    return delay(resultado);
  },

  async listPqrPropias() {
    const id = typeof window !== "undefined" ? window.localStorage.getItem(DEMO_SESSION_KEY) : null;
    const resultado = pqrs.filter((p) => p.empleadoId === id).sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
    return delay(resultado);
  },

  async actualizarEstadoPqr(
    id: string,
    estado: PqrEstado,
    comentario?: string,
    respuestaAdjuntoUrl?: string,
    respuestaAdjuntoNombre?: string,
  ) {
    const idx = pqrs.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error("PQR no encontrada");
    pqrs[idx] = {
      ...pqrs[idx],
      estado,
      comentario: comentario !== undefined ? comentario || null : pqrs[idx].comentario,
      respuestaAdjuntoUrl: respuestaAdjuntoUrl !== undefined ? respuestaAdjuntoUrl || null : pqrs[idx].respuestaAdjuntoUrl,
      respuestaAdjuntoNombre: respuestaAdjuntoNombre !== undefined ? respuestaAdjuntoNombre || null : pqrs[idx].respuestaAdjuntoNombre,
      resueltoEn: estado === "resuelta" ? new Date().toISOString() : null,
    };
    return delay(pqrs[idx]);
  },

  async subirArchivoPqr(archivo: File) {
    // Modo demo: no hay backend real, así que solo se genera un URL local
    // (blob:) válido en esta misma pestaña del navegador — suficiente para
    // previsualizar el archivo durante la sesión de demostración.
    const url = URL.createObjectURL(archivo);
    return delay({ url, nombre: archivo.name } satisfies ArchivoSubido);
  },
};
