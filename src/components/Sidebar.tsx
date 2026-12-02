import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Home,
  FileText,
  CalendarDays,
  Banknote,
  ClipboardList,
  HeartPulse,
  Folder,
  BadgeCheck,
  ClipboardCheck,
  Stethoscope,
  FolderCog,
  Users,
  UserCog,
  LogOut,
  Sparkles,
  Compass,
  Store,
  Receipt,
  Info,
  Sprout,
  ChevronLeft,
  PanelLeftClose,
  X,
  IdCard,
  MessageSquareWarning,
  Coffee,
  Flame,
  History,
  Package,
  Calculator,
  Landmark,
  Upload,
  UsersRound,
  Boxes,
  BookOpen,
  GraduationCap,
  Truck,
  Building2,
  ChevronDown,
  ShoppingCart,
  ChefHat,
  TrendingUp,
} from "lucide-react";
import { useAcceso } from "../auth/acceso";
import { useAuth } from "../auth/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { IS_DEMO_MODE } from "../lib/dataSource";
import { iniciales } from "../lib/format";
import type { ClaveTraduccion } from "../i18n/translations";
import logo from "../assets/azahar-logo.png";
import sidebarBg from "../assets/sidebar-bg.jpg";

const NOMINA_ITEMS: { to: string; claveLabel: ClaveTraduccion; Icon: typeof Home }[] = [
  { to: "/nomina/inicio", claveLabel: "sidebar.inicio", Icon: Home },
  { to: "/nomina/mi-contrato", claveLabel: "sidebar.miContrato", Icon: FileText },
  { to: "/nomina/vacaciones", claveLabel: "sidebar.vacaciones", Icon: CalendarDays },
  { to: "/nomina/pagos", claveLabel: "sidebar.nomina", Icon: Banknote },
  { to: "/nomina/mis-solicitudes", claveLabel: "sidebar.misSolicitudes", Icon: ClipboardList },
  { to: "/nomina/incapacidades", claveLabel: "sidebar.incapacidades", Icon: HeartPulse },
  { to: "/nomina/documentos", claveLabel: "sidebar.documentos", Icon: Folder },
  { to: "/nomina/certificados", claveLabel: "sidebar.certificados", Icon: BadgeCheck },
];

const ADMINISTRACION: { to: string; claveLabel: ClaveTraduccion; Icon: typeof Home }[] = [
  { to: "/admin/solicitudes", claveLabel: "sidebar.adminSolicitudes", Icon: ClipboardCheck },
  { to: "/admin/incapacidades", claveLabel: "sidebar.adminIncapacidades", Icon: Stethoscope },
  { to: "/admin/documentos", claveLabel: "sidebar.adminDocumentos", Icon: FolderCog },
  { to: "/admin/empleados", claveLabel: "sidebar.adminEmpleados", Icon: Users },
  { to: "/admin/nomina", claveLabel: "sidebar.adminNomina", Icon: Receipt },
];

interface ItemMenu {
  to: string;
  claveLabel?: ClaveTraduccion;
  /** Texto fijo cuando la sección no tiene clave de traducción. */
  etiqueta?: string;
  /** Solo se marca activo en la ruta exacta (no en sus subrutas). */
  exacto?: boolean;
  Icon: typeof Home;
  visible: boolean;
  /** Prefijos de ruta que mantienen abierto el grupo (además de `to`). */
  prefijos?: string[];
  hijos?: ItemMenu[];
}

// Trazabilidad: cada ítem pide un nivel mínimo en su módulo ('ver' | 'editar'),
// que se asigna en Gestión de usuarios. La API valida lo mismo.
const TRAZABILIDAD_ITEMS: { to: string; label: string; Icon: typeof Home; nivel: "ver" | "editar" }[] = [
  { to: "/trazabilidad/finca", label: "Finca / Origen", Icon: Sprout, nivel: "ver" },
  { to: "/trazabilidad/certificacion", label: "Certificaciones", Icon: BadgeCheck, nivel: "ver" },
  { to: "/trazabilidad/lote-verde", label: "Beneficiado y trilla", Icon: Coffee, nivel: "ver" },
  { to: "/trazabilidad/ficha-cata", label: "Ficha de cata", Icon: ClipboardList, nivel: "ver" },
  { to: "/trazabilidad/lote-tostado", label: "Tueste", Icon: Flame, nivel: "ver" },
  { to: "/trazabilidad/lote-empaque", label: "Empaque y QR", Icon: Package, nivel: "ver" },
  { to: "/trazabilidad/despachos", label: "Despachos en vivo", Icon: Truck, nivel: "ver" },
  { to: "/trazabilidad/auditoria", label: "Auditoría", Icon: History, nivel: "editar" },
];

// Sistema POS: cada ítem pide un nivel mínimo en su módulo 'pos' ('ver' | 'editar'); la API valida lo mismo.
const POS_ITEMS: { to: string; label: string; Icon: typeof Home; nivel: "ver" | "editar" }[] = [
  { to: "/pos/caja", label: "Caja", Icon: ShoppingCart, nivel: "editar" },
  { to: "/pos/cocina", label: "Cocina", Icon: ChefHat, nivel: "ver" },
  { to: "/pos/historial", label: "Historial", Icon: ClipboardList, nivel: "ver" },
];

// Gestión Contable: todo el módulo es de consulta ('ver'); el cargue de archivos se procesa en el navegador.
const CONTABLE_ITEMS: { to: string; label: string; Icon: typeof Home; sinDemo?: boolean }[] = [
  { to: "/contable/comprobantes", label: "Comprobantes contables", Icon: Receipt },
  { to: "/contable/terceros", label: "Terceros", Icon: UsersRound },
  { to: "/contable/catalogo", label: "Catálogo de productos", Icon: Boxes },
  { to: "/contable/conciliacion", label: "Conciliación bancaria", Icon: Landmark },
  { to: "/contable/importacion", label: "Importación de archivos", Icon: Upload },
  { to: "/contable/documentacion", label: "Documentación", Icon: BookOpen },
  { to: "/contable/guia", label: "Guía del módulo", Icon: GraduationCap, sinDemo: true },
];

// El sidebar ahora lleva una foto de fondo fija (finca cafetera) con un velo
// oscuro encima, por lo que su paleta de texto deja de depender de las
// variables de tema claro/oscuro (--text-*) y usa tonos crema/claros fijos,
// para que siempre se lea bien sobre la fotografía sin importar el tema
// general de la app.
function itemClase(activo: boolean) {
  return `flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition pointer-coarse:py-2.5 ${
    activo ? "bg-accent-500 text-brand-900 shadow-card" : "text-cream-200/80 hover:bg-white/10 hover:text-cream-100"
  }`;
}

interface SidebarProps {
  abierto?: boolean;
  onCerrar?: () => void;
  /** Escritorio: el menú está oculto (se desliza fuera de la pantalla). */
  oculto?: boolean;
  onOcultar?: () => void;
}

export function Sidebar({ abierto = false, onCerrar, oculto = false, onOcultar }: SidebarProps) {
  const { empleado, signOut } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  // Módulos que la persona abrió o cerró a mano con la flecha; si no hay elección, se abre solo el módulo activo.
  const [plegado, setPlegado] = useState<Record<string, boolean>>({});
  const navigate = useNavigate();
  // Rutas que, aunque empiecen con "/admin", son ítems sueltos del sidebar
  // principal (no parte del sub-sidebar de Administración de NÓMINA).
  const enPaginaIndependiente = location.pathname.startsWith("/admin/usuarios") || location.pathname.startsWith("/admin/pqr");
  const acceso = useAcceso();
  const tieneTraz = acceso.ver("trazabilidad");
  const enTraz = location.pathname.startsWith("/trazabilidad");
  const tienePos = acceso.ver("pos");
  const enPos = location.pathname.startsWith("/pos");
  const enContable = location.pathname.startsWith("/contable");
  const esDesarrollador = empleado?.tipoCuenta === "desarrollador";
  // Orden del menú principal. Trazabilidad cuelga de Gestión Comercial; Nómina, Gestión de usuarios, PQR y
  // Cotiza tu plan cuelgan de Gestión Operativa. El Sistema POS tiene su propia entrada, con su submenú (Caja, Cocina, Historial).
  const menu: ItemMenu[] = [
    { to: "/gestion-estrategica", claveLabel: "sidebar.gestionEstrategica", Icon: Compass, visible: acceso.ver("estrategica") },
    {
      to: "/gestion-comercial",
      claveLabel: "sidebar.gestionComercial",
      Icon: Store,
      visible: acceso.ver("comercial") || tieneTraz,
      prefijos: ["/gestion-comercial", "/trazabilidad"],
      hijos: [
        { to: "/gestion-comercial/tiendas", etiqueta: "Tiendas", Icon: Store, visible: acceso.ver("comercial") },
        { to: "/trazabilidad", claveLabel: "sidebar.trazabilidad", Icon: Coffee, visible: tieneTraz },
      ],
    },
    {
      to: "/gestion-operativa",
      claveLabel: "sidebar.gestionOperativa",
      Icon: Sprout,
      visible: true,
      prefijos: ["/gestion-operativa", "/nomina", "/admin", "/cotiza-tu-plan", "/proyeccion"],
      hijos: [
        { to: "/nomina/inicio", claveLabel: "sidebar.nomina", Icon: Banknote, visible: true, prefijos: ["/nomina"] },
        { to: "/admin/usuarios", claveLabel: "sidebar.gestionUsuarios", Icon: UserCog, visible: acceso.ver("usuarios") },
        { to: "/proyeccion", etiqueta: "Mi proyección", Icon: TrendingUp, visible: true },
        { to: "/gestion-operativa/fincas", etiqueta: "Fincas y certificados", Icon: Sprout, visible: acceso.ver("operativa") },
        { to: "/admin/pqr", claveLabel: "sidebar.gestionPqr", Icon: MessageSquareWarning, visible: esDesarrollador },
        { to: "/cotiza-tu-plan", claveLabel: "sidebar.cotizaPlan", Icon: Receipt, visible: acceso.ver("usuarios") },
      ],
    },
    { to: "/pos", claveLabel: "sidebar.pos", Icon: ShoppingCart, visible: tienePos, prefijos: ["/pos"] },
    { to: "/contable", claveLabel: "sidebar.gestionContable", Icon: Calculator, visible: acceso.ver("contable") },
    { to: "/oficina-virtual", claveLabel: "sidebar.oficinaVirtual", Icon: Building2, visible: true },
    { to: "/informacion-general", claveLabel: "sidebar.informacionGeneral", Icon: Info, visible: acceso.ver("informacion") },
  ];
  const rutaActiva = (item: { to: string; prefijos?: string[] }) =>
    [item.to, ...(item.prefijos ?? [])].some((pref) => location.pathname === pref || location.pathname.startsWith(`${pref}/`));
  const enNomina = !enTraz && !enPos && !enContable && !enPaginaIndependiente && (location.pathname.startsWith("/nomina") || location.pathname.startsWith("/admin"));

  return (
    <aside
      className={`fixed left-0 top-0 bottom-0 z-40 flex w-64 flex-col overflow-hidden border-r border-white/10 transition-transform duration-300 ease-in-out md:bottom-3 md:left-3 md:top-12 md:z-30 md:rounded-2xl md:border md:border-white/15 md:shadow-[0_18px_50px_-18px_rgba(0,0,0,0.6)] ${
        abierto ? "translate-x-0" : "-translate-x-full"
      } ${oculto ? "md:-translate-x-[120%]" : "md:translate-x-0"}`}
    >
      <div
        className="absolute inset-0 -z-20 bg-cover bg-center"
        style={{ backgroundImage: `url(${sidebarBg})` }}
        aria-hidden="true"
      />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-brand-900/90 via-brand-900/85 to-brand-900/95" aria-hidden="true" />

      <div className="relative flex flex-col items-center gap-1.5 px-5 py-3">
        <button
          onClick={onCerrar}
          className="absolute right-3 top-3 rounded-lg p-2.5 text-cream-200/70 transition hover:bg-white/10 hover:text-cream-100 md:hidden"
          aria-label="Cerrar menú"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <button
          onClick={onOcultar}
          className="absolute right-3 top-3 hidden rounded-lg p-2 text-cream-200/70 transition hover:bg-white/10 hover:text-cream-100 md:block"
          aria-label="Ocultar menú"
          title="Ocultar menú"
        >
          <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <a
          href="https://metisnexa-inc.vercel.app/"
          rel="noreferrer"
          aria-label="Volver al sitio de Metis Intel"
          className="flex items-center justify-center rounded-xl bg-white px-3 py-1.5 ring-1 ring-white/20"
        >
          <img src={logo} alt="Azahar Coffee Company" className="h-7 w-auto object-contain" />
        </a>
        <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/80">{t("sidebar.azaharCoffeeCompany")}</p>
      </div>

      <nav onClick={() => onCerrar?.()} className="flex-1 space-y-2 overflow-y-auto px-3 pb-2">
        {enContable ? (
          <div>
            <button
              onClick={() => navigate("/inicio")}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-cream-200/80 transition hover:bg-white/10 hover:text-cream-100"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {t("sidebar.gestionContable")}
            </button>
            <div className="space-y-0.5">
              {CONTABLE_ITEMS.map(({ to, label, Icon, sinDemo }) => (
                <NavLink key={to} to={to} end={to === "/contable"} className={({ isActive }) => itemClase(isActive)}>
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {label}
                  {IS_DEMO_MODE && !sinDemo && <span className="ml-auto rounded bg-accent-500 px-1.5 py-px text-[9px] font-bold leading-none tracking-wider text-brand-900">DEMO</span>}
                </NavLink>
              ))}
            </div>
          </div>
        ) : enPos ? (
          <div>
            <button
              onClick={() => navigate("/inicio")}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-cream-200/80 transition hover:bg-white/10 hover:text-cream-100"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {t("sidebar.pos")}
            </button>
            <div className="space-y-0.5">
              {POS_ITEMS.filter(({ nivel }) => (nivel === "editar" ? acceso.editar("pos") : acceso.ver("pos"))).map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} end className={({ isActive }) => itemClase(isActive)}>
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {label}
                </NavLink>
              ))}
            </div>
          </div>
        ) : enTraz ? (
          <div>
            <button
              onClick={() => navigate("/gestion-comercial")}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-cream-200/80 transition hover:bg-white/10 hover:text-cream-100"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {t("sidebar.trazabilidad")}
            </button>
            <div className="space-y-0.5">
              {TRAZABILIDAD_ITEMS.filter(({ nivel }) => (nivel === "editar" ? acceso.editar("trazabilidad") : acceso.ver("trazabilidad"))).map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} end={to === "/trazabilidad"} className={({ isActive }) => itemClase(isActive)}>
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {label}
                </NavLink>
              ))}
            </div>
          </div>
        ) : enNomina ? (
          <div>
            <button
              onClick={() => navigate("/gestion-operativa")}
              className="mb-2 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-cream-200/80 transition hover:bg-white/10 hover:text-cream-100"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              {t("sidebar.nomina")}
            </button>
            <div>
              <p className="mb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-cream-200/60">{t("sidebar.miPortal")}</p>
              <div className="space-y-0.5">
                {NOMINA_ITEMS.map(({ to, claveLabel, Icon }) => (
                  <NavLink key={to} to={to} className={({ isActive }) => itemClase(isActive)}>
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    {t(claveLabel)}
                  </NavLink>
                ))}
              </div>
            </div>

            {acceso.ver("rrhh") && (
              <div className="mt-3">
                <p className="mb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-cream-200/60">{t("sidebar.administracion")}</p>
                <div className="space-y-0.5">
                  {ADMINISTRACION.map(({ to, claveLabel, Icon }) => (
                    <NavLink key={to} to={to} className={({ isActive }) => itemClase(isActive)}>
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                      {t(claveLabel)}
                    </NavLink>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="space-y-0.5">
              <NavLink to="/inicio" className={({ isActive }) => itemClase(isActive)}>
                <Home className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {t("sidebar.inicio")}
              </NavLink>
            </div>

            {menu.filter((item) => item.visible).map((item) => {
              const hijos = (item.hijos ?? []).filter((h) => h.visible);
              const abierto = hijos.length > 0 && (plegado[item.to] ?? rutaActiva(item));
              return (
                <div key={item.to} className="space-y-0.5">
                  <NavLink to={item.to} className={() => itemClase(rutaActiva(item) && hijos.length === 0)}>
                    <item.Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    <span className="flex-1">{item.etiqueta ?? (item.claveLabel ? t(item.claveLabel) : "")}</span>
                    {hijos.length > 0 && (
                      <button
                        type="button"
                        aria-label={abierto ? "Ocultar secciones" : "Mostrar secciones"}
                        aria-expanded={abierto}
                        onClick={(e) => {
                          // La flecha solo despliega o pliega las secciones; no navega.
                          e.preventDefault();
                          e.stopPropagation();
                          setPlegado((p) => ({ ...p, [item.to]: !abierto }));
                        }}
                        className="-mr-1 rounded p-1 transition hover:bg-white/10"
                      >
                        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition ${abierto ? "rotate-180" : ""}`} strokeWidth={1.75} />
                      </button>
                    )}
                  </NavLink>
                  {abierto && (
                    <div className="ml-4 space-y-0.5 border-l border-white/15 pl-2">
                      {hijos.map((h) => (
                        <NavLink key={h.to} to={h.to} className={() => itemClase(h.exacto ? location.pathname === h.to : rutaActiva(h))}>
                          <h.Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                          {h.etiqueta ?? (h.claveLabel ? t(h.claveLabel) : "")}
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="space-y-0.5">
              <NavLink to="/mi-perfil" className={({ isActive }) => itemClase(isActive)}>
                <IdCard className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {t("sidebar.miPerfil")}
              </NavLink>
            </div>
          </>
        )}
      </nav>

      <div className="border-t border-white/10 p-2">
        {IS_DEMO_MODE && (
          <div className="mb-3 flex items-center gap-1.5 rounded-lg bg-accent-300/30 px-3 py-1.5 text-[11px] font-semibold text-accent-300">
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t("sidebar.modoDemo")}
          </div>
        )}
        {empleado && (
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-500 font-heading text-xs font-bold text-brand-900">
              {iniciales(empleado.nombre)}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-semibold text-cream-100">{empleado.nombre}</p>
              <p className="truncate text-xs text-cream-200/70">{empleado.cargo}</p>
            </div>
            <button
              onClick={() => void signOut()}
              className="shrink-0 rounded-lg p-2.5 text-cream-200/70 transition hover:bg-status-rechazada-bg hover:text-status-rechazada"
              title={t("sidebar.cerrarSesion")}
              aria-label={t("sidebar.cerrarSesion")}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
