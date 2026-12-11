import { Building2, ChartNoAxesCombined, FileSearch, Gauge, Landmark, Scale, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import type { ProductIconKey } from "@/lib/catalog-presentation";

export const ICONS: Record<ProductIconKey, { icon: LucideIcon; label: string }> = {
  landmark: { icon: Landmark, label: "Banco / BACEN" },
  scale: { icon: Scale, label: "Jurídico / processos" },
  gauge: { icon: Gauge, label: "Score / rating" },
  building: { icon: Building2, label: "Órgão público" },
  chart: { icon: ChartNoAxesCombined, label: "Gráfico / bureau" },
  shield: { icon: ShieldCheck, label: "Proteção ao crédito" },
  "file-search": { icon: FileSearch, label: "Consulta documental" },
  sparkles: { icon: Sparkles, label: "Destaque / premium" },
};

/** Explicit allowlisted icon, falling back to the name-based default. */
export function iconFor(icon: ProductIconKey | null, name: string): LucideIcon {
  if (icon) return ICONS[icon].icon;
  const n = name.toLowerCase();
  if (/bacen|scr/.test(n)) return Landmark;
  if (/processo/.test(n)) return Scale;
  if (/rating|score|diagnóstico/.test(n)) return Gauge;
  if (/cadin/.test(n)) return Building2;
  if (/boa vista/.test(n)) return ChartNoAxesCombined;
  if (/spc|serasa|quod/.test(n)) return ShieldCheck;
  return FileSearch;
}

export function ProductIcon({ icon, name, className }: { icon: ProductIconKey | null; name: string; className?: string }) {
  const Icon = iconFor(icon, name);
  return <Icon className={className} aria-hidden="true" />;
}
