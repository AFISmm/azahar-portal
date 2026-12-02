// Trazabilidad en modo demo: fincas, lotes y fichas de EJEMPLO en memoria. Nada se guarda (se reinicia al
// recargar la página). Replica las reglas de api/trazabilidad.ts para que se pueda recorrer toda la cadena.
import QRCode from "qrcode";
import {
  TrazError,
  type CertificacionTraz,
  type FichaCataTraz,
  type FincaTraz,
  type LoteEmpaqueTraz,
  type LotePublico,
  type LoteTostadoTraz,
  type LoteVerdeTraz,
  type RegistroAuditoriaTraz,
} from "./trazabilidadApi";

const pausa = () => new Promise((r) => setTimeout(r, 100));
const copia = <T,>(x: T): T => structuredClone(x);
const hace = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString();
const dia = (dias: number) => hace(dias).slice(0, 10);

const fincas: FincaTraz[] = [
  { id: "f-esperanza", nombre: "Finca La Esperanza", identificadorProductor: "Familia Ramírez", latitud: 2.4448, longitud: -76.6147, altitudMsnm: 1750, region: "Cauca", variedad: "Castillo", tipoRecoleccion: "Selectiva manual", creadoEn: hace(300) },
  { id: "f-paraiso", nombre: "Finca El Paraíso", identificadorProductor: "Asociación Cafeteros del Sur", latitud: 1.8537, longitud: -76.0498, altitudMsnm: 1900, region: "Huila", variedad: "Caturra", tipoRecoleccion: "Selectiva manual", creadoEn: hace(260) },
  { id: "f-alto", nombre: "Finca Alto Bonito", identificadorProductor: "Juan Pablo Moreno", latitud: 5.0689, longitud: -75.5174, altitudMsnm: 1620, region: "Caldas", variedad: "Geisha", tipoRecoleccion: "Selectiva manual", creadoEn: hace(200) },
];

const certificaciones: CertificacionTraz[] = [
  { id: "c-rain", fincaId: "f-esperanza", fincaNombre: "Finca La Esperanza", nombre: "Rainforest Alliance", entidadCertificadora: "Rainforest Alliance", urlVerificacion: null, certificadoUrl: null, fechaEmision: dia(400), fechaVencimiento: dia(-330) },
  { id: "c-fair", fincaId: "f-paraiso", fincaNombre: "Finca El Paraíso", nombre: "Fairtrade", entidadCertificadora: "FLOCERT", urlVerificacion: null, certificadoUrl: null, fechaEmision: dia(500), fechaVencimiento: dia(-200) },
];

const verdes: LoteVerdeTraz[] = [
  { id: "lv-1", fincaId: "f-esperanza", fincaNombre: "Finca La Esperanza", tipoProceso: "Lavado", fechaFermentacion: dia(120), fechaSecado: dia(112), humedadFinalPct: 10.8, responsableCalidad: "Marta Gómez", fechaTrilla: dia(100), clasificacion: "Supremo 16/18", loteExportacion: "EXP-2026-014", transporte: "Terrestre", fotoSecadoUrl: null, creadoEn: hace(110) },
  { id: "lv-2", fincaId: "f-paraiso", fincaNombre: "Finca El Paraíso", tipoProceso: "Honey", fechaFermentacion: dia(95), fechaSecado: dia(85), humedadFinalPct: 11.2, responsableCalidad: "Marta Gómez", fechaTrilla: dia(75), clasificacion: "Excelso EP", loteExportacion: "EXP-2026-021", transporte: "Terrestre", fotoSecadoUrl: null, creadoEn: hace(80) },
  { id: "lv-3", fincaId: "f-alto", fincaNombre: "Finca Alto Bonito", tipoProceso: "Natural", fechaFermentacion: dia(70), fechaSecado: dia(55), humedadFinalPct: 10.5, responsableCalidad: "Carlos Duarte", fechaTrilla: dia(45), clasificacion: "Especial 15+", loteExportacion: "EXP-2026-030", transporte: "Terrestre", fotoSecadoUrl: null, creadoEn: hace(50) },
];

const fichas: FichaCataTraz[] = [
  { id: "fc-1", loteVerdeId: "lv-1", fincaNombre: "Finca La Esperanza", catador: "Marta Gómez", fecha: dia(98), acidez: 8.25, cuerpo: 7.75, dulzor: 8, notas: "Panela, naranja y cacao" },
  { id: "fc-2", loteVerdeId: "lv-2", fincaNombre: "Finca El Paraíso", catador: "Carlos Duarte", fecha: dia(73), acidez: 7.75, cuerpo: 8.25, dulzor: 8.5, notas: "Miel, durazno y caramelo" },
  { id: "fc-3", loteVerdeId: "lv-3", fincaNombre: "Finca Alto Bonito", catador: "Marta Gómez", fecha: dia(43), acidez: 8.5, cuerpo: 7.5, dulzor: 8.25, notas: "Frutos rojos y jazmín" },
];

const tostados: LoteTostadoTraz[] = [
  { id: "lt-1", fecha: dia(40), perfilTueste: "Medio", curvaTueste: "Curva suave, primer crack a 9:40", maestroTostador: "Andrés Pineda", componentes: [{ loteVerdeId: "lv-1", fincaNombre: "Finca La Esperanza", kilogramos: 60 }, { loteVerdeId: "lv-2", fincaNombre: "Finca El Paraíso", kilogramos: 40 }] },
  { id: "lt-2", fecha: dia(20), perfilTueste: "Claro", curvaTueste: "Desarrollo corto, 11 min", maestroTostador: "Andrés Pineda", componentes: [{ loteVerdeId: "lv-3", fincaNombre: "Finca Alto Bonito", kilogramos: 45 }] },
];

const empaques: Omit<LoteEmpaqueTraz, "qrDataUrl">[] = [
  { id: "le-1", loteTostadoId: "lt-1", perfilTueste: "Medio", fechaEmpaque: dia(38), loteComercial: "AZ-MED-2026-11", fechaVencimiento: dia(-330), presentacion: "Bolsa 340 g" },
];

const auditoria: RegistroAuditoriaTraz[] = [
  { id: "a-1", usuarioNombre: "María Camila Restrepo", entidad: "lote_empaque", resumen: "Creó el lote de empaque AZ-MED-2026-11", creadoEn: hace(38) },
  { id: "a-2", usuarioNombre: "Andrés Pineda", entidad: "lote_tostado", resumen: "Registró tueste Medio (100 kg verde)", creadoEn: hace(40) },
  { id: "a-3", usuarioNombre: "Marta Gómez", entidad: "ficha_cata", resumen: "Ficha de cata de Finca La Esperanza", creadoEn: hace(98) },
  { id: "a-4", usuarioNombre: "Marta Gómez", entidad: "lote_verde", resumen: "Registró lote verde de Finca La Esperanza", creadoEn: hace(110) },
];

let seq = 0;
const nuevoId = (p: string) => `${p}-demo-${++seq}`;

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const n = (v: unknown): number | null => {
  const x = typeof v === "string" ? Number(v.replace(",", ".")) : typeof v === "number" ? v : NaN;
  return v === "" || Number.isNaN(x) ? null : x;
};
const nota = (entidad: string, resumen: string) => auditoria.unshift({ id: nuevoId("a"), usuarioNombre: "Tú (demo)", entidad, resumen, creadoEn: new Date().toISOString() });
const falta = (campo: string) => new TrazError(400, `Falta ${campo}.`);

async function qr(id: string): Promise<string> {
  return QRCode.toDataURL(`${window.location.origin}/lote/${id}`, { margin: 1, width: 400 });
}

export const trazabilidadDemo = {
  async resumen() {
    await pausa();
    return {
      conteos: { fincas: fincas.length, lotesVerdes: verdes.length, lotesTostados: tostados.length, lotesEmpaque: empaques.length },
      ultimosEmpaques: [...empaques].reverse().slice(0, 5).map((e) => ({ id: e.id, loteComercial: e.loteComercial, presentacion: e.presentacion })),
    };
  },
  async fincas() {
    await pausa();
    return copia(fincas);
  },
  async finca(id: string) {
    await pausa();
    const finca = fincas.find((f) => f.id === id);
    if (!finca) throw new TrazError(404, "Finca no encontrada.");
    return copia({ finca, certificaciones: certificaciones.filter((c) => c.fincaId === id), lotesVerdes: verdes.filter((l) => l.fincaId === id) });
  },
  async certificaciones() {
    await pausa();
    return copia(certificaciones);
  },
  async lotesVerdes() {
    await pausa();
    return copia(verdes);
  },
  async loteVerde(id: string) {
    await pausa();
    const loteVerde = verdes.find((l) => l.id === id);
    if (!loteVerde) throw new TrazError(404, "Lote no encontrado.");
    return copia({ loteVerde, fichasCata: fichas.filter((f) => f.loteVerdeId === id) });
  },
  async fichasCata() {
    await pausa();
    return copia(fichas);
  },
  async lotesTostados() {
    await pausa();
    return copia(tostados);
  },
  async lotesEmpaque() {
    await pausa();
    return empaques.map((e): LoteEmpaqueTraz => ({ ...copia(e), qrDataUrl: null }));
  },
  async loteEmpaque(id: string): Promise<LoteEmpaqueTraz> {
    await pausa();
    const e = empaques.find((x) => x.id === id);
    if (!e) throw new TrazError(404, "Lote de empaque no encontrado.");
    return { ...copia(e), qrDataUrl: await qr(id) };
  },
  async auditoria() {
    await pausa();
    return copia(auditoria);
  },
  async publico(id: string): Promise<LotePublico> {
    await pausa();
    const e = empaques.find((x) => x.id === id);
    const t = tostados.find((x) => x.id === e?.loteTostadoId);
    if (!e || !t) throw new TrazError(404, "No encontramos este lote.");
    return copia({
      id: e.id, loteComercial: e.loteComercial, presentacion: e.presentacion, fechaEmpaque: e.fechaEmpaque, fechaVencimiento: e.fechaVencimiento,
      tueste: { perfilTueste: t.perfilTueste, maestroTostador: t.maestroTostador, fecha: t.fecha },
      origenes: t.componentes.flatMap((c) => {
        const lv = verdes.find((v) => v.id === c.loteVerdeId);
        const f = fincas.find((x) => x.id === lv?.fincaId);
        if (!lv || !f) return [];
        return [{
          id: lv.id,
          finca: { id: f.id, nombre: f.nombre, region: f.region, variedad: f.variedad, altitudMsnm: f.altitudMsnm, latitud: f.latitud, longitud: f.longitud },
          tipoProceso: lv.tipoProceso, humedadFinalPct: lv.humedadFinalPct, fechaSecado: lv.fechaSecado, fotoSecadoUrl: lv.fotoSecadoUrl,
          certificaciones: certificaciones.filter((x) => x.fincaId === f.id).map((x) => ({ id: x.id, nombre: x.nombre, url: x.urlVerificacion })),
          fichasCata: fichas.filter((x) => x.loteVerdeId === lv.id),
        }];
      }),
    });
  },

  async crear(tipo: "finca" | "certificacion" | "lote-verde" | "ficha-cata" | "lote-tostado" | "lote-empaque", datos: unknown): Promise<string> {
    await pausa();
    const d = (datos ?? {}) as Record<string, unknown>;
    const creadoEn = new Date().toISOString();
    if (tipo === "finca") {
      const nombre = s(d.nombre);
      if (!nombre) throw falta("el nombre de la finca");
      const id = nuevoId("f");
      fincas.push({ id, nombre, identificadorProductor: s(d.identificadorProductor), latitud: n(d.latitud), longitud: n(d.longitud), altitudMsnm: n(d.altitudMsnm), region: s(d.region), variedad: s(d.variedad), tipoRecoleccion: s(d.tipoRecoleccion), creadoEn });
      nota("finca", `Registró la finca ${nombre}`);
      return id;
    }
    if (tipo === "certificacion") {
      const f = fincas.find((x) => x.id === d.fincaId);
      const nombre = s(d.nombre);
      if (!f) throw falta("la finca");
      if (!nombre) throw falta("el nombre de la certificación");
      const id = nuevoId("c");
      certificaciones.push({ id, fincaId: f.id, fincaNombre: f.nombre, nombre, entidadCertificadora: s(d.entidadCertificadora), urlVerificacion: s(d.urlVerificacion), certificadoUrl: null, fechaEmision: s(d.fechaEmision), fechaVencimiento: s(d.fechaVencimiento) });
      nota("certificacion", `Registró ${nombre} para ${f.nombre}`);
      return id;
    }
    if (tipo === "lote-verde") {
      const f = fincas.find((x) => x.id === d.fincaId);
      if (!f) throw falta("la finca de origen");
      const id = nuevoId("lv");
      verdes.push({ id, fincaId: f.id, fincaNombre: f.nombre, tipoProceso: s(d.tipoProceso), fechaFermentacion: s(d.fechaFermentacion), fechaSecado: s(d.fechaSecado), humedadFinalPct: n(d.humedadFinalPct), responsableCalidad: s(d.responsableCalidad), fechaTrilla: s(d.fechaTrilla), clasificacion: s(d.clasificacion), loteExportacion: s(d.loteExportacion), transporte: s(d.transporte), fotoSecadoUrl: null, creadoEn });
      nota("lote_verde", `Registró lote verde de ${f.nombre}`);
      return id;
    }
    if (tipo === "ficha-cata") {
      const lv = verdes.find((x) => x.id === d.loteVerdeId);
      if (!lv) throw falta("el lote verde catado");
      for (const k of ["acidez", "cuerpo", "dulzor"] as const) {
        const v = n(d[k]);
        if (v !== null && (v < 0 || v > 10)) throw new TrazError(400, `${k}: debe estar entre 0 y 10.`);
      }
      const id = nuevoId("fc");
      fichas.push({ id, loteVerdeId: lv.id, fincaNombre: lv.fincaNombre ?? undefined, catador: s(d.catador), fecha: s(d.fecha), acidez: n(d.acidez), cuerpo: n(d.cuerpo), dulzor: n(d.dulzor), notas: s(d.notas) });
      nota("ficha_cata", `Ficha de cata de ${lv.fincaNombre}`);
      return id;
    }
    if (tipo === "lote-tostado") {
      const comps = (Array.isArray(d.componentes) ? d.componentes : []) as { loteVerdeId: string; kilogramos?: number | string | null }[];
      if (comps.length === 0) throw new TrazError(400, "Elige al menos un lote verde.");
      const componentes = comps.map((c) => {
        const lv = verdes.find((x) => x.id === c.loteVerdeId);
        if (!lv) throw new TrazError(400, "Hay un lote verde que no existe.");
        return { loteVerdeId: lv.id, fincaNombre: lv.fincaNombre ?? "", kilogramos: n(c.kilogramos) };
      });
      const id = nuevoId("lt");
      tostados.push({ id, fecha: s(d.fecha), perfilTueste: s(d.perfilTueste), curvaTueste: s(d.curvaTueste), maestroTostador: s(d.maestroTostador), componentes });
      nota("lote_tostado", `Registró tueste ${s(d.perfilTueste) ?? ""}`.trim());
      return id;
    }
    const t = tostados.find((x) => x.id === d.loteTostadoId);
    if (!t) throw falta("el lote tostado de origen");
    const id = nuevoId("le");
    empaques.push({ id, loteTostadoId: t.id, perfilTueste: t.perfilTueste, fechaEmpaque: s(d.fechaEmpaque), loteComercial: s(d.loteComercial), fechaVencimiento: s(d.fechaVencimiento), presentacion: s(d.presentacion) });
    nota("lote_empaque", `Creó el lote de empaque ${s(d.loteComercial) ?? id}`);
    return id;
  },

  /** En demo no se sube nada: devuelve una dirección ficticia. */
  async subirArchivo(archivo: File): Promise<string> {
    await pausa();
    return `demo://${encodeURIComponent(archivo.name)}`;
  },
};
