import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Card } from "./Card";

/** Una cifra de resumen dentro de la tarjeta de una sección. */
export function Cifra({ etiqueta, valor, nota }: { etiqueta: string; valor: ReactNode; nota?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{etiqueta}</p>
      <p className="font-heading text-xl font-bold text-[var(--text-primary)]">{valor}</p>
      {nota && <p className="text-[11px] text-[var(--text-secondary)]">{nota}</p>}
    </div>
  );
}

/** Tarjeta de resumen de una sección del módulo, con enlace a la sección. */
export function Seccion({ titulo, icono, to, enlace, children }: { titulo: string; icono: ReactNode; to: string; enlace: string; children: ReactNode }) {
  return (
    <Card title={titulo} icon={icono} className="flex h-full flex-col">
      <div className="grid flex-1 grid-cols-2 gap-4">{children}</div>
      <Link to={to} className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:underline">
        {enlace} <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
      </Link>
    </Card>
  );
}
