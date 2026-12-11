// Pure commercial-catalog rules shared by server views, admin preview and tests.
// The technical provider name (provider_catalog.nome) is never replaced here for reports;
// only the presented copy changes.
export const CHANNELS = ["internal", "partner", "retail"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = { internal: "Equipe interna", partner: "Parceiros", retail: "Varejo (cliente final)" };

export const PRODUCT_ICONS = ["landmark", "scale", "gauge", "building", "chart", "shield", "file-search", "sparkles"] as const;
export type ProductIconKey = (typeof PRODUCT_ICONS)[number];
export const isProductIcon = (v: unknown): v is ProductIconKey => typeof v === "string" && (PRODUCT_ICONS as readonly string[]).includes(v);

export type Presentation = {
  display_name: string | null;
  description: string | null;
  category: string | null;
  icon: ProductIconKey | null;
  featured: boolean;
  visible_internal: boolean;
  visible_partner: boolean;
  visible_retail: boolean;
  sales_enabled: boolean;
  archived_at: string | null;
  deleted_at: string | null;
  sort_order: number | null;
};

export const DEFAULT_PRESENTATION: Presentation = {
  display_name: null, description: null, category: null, icon: null, featured: false,
  visible_internal: true, visible_partner: true, visible_retail: true,
  sales_enabled: true, archived_at: null, deleted_at: null, sort_order: null,
};

/** Normalises a DB row (or its absence) into a Presentation; unknown icons are dropped. */
export function toPresentation(row: Partial<Record<keyof Presentation, unknown>> | null | undefined): Presentation {
  if (!row) return { ...DEFAULT_PRESENTATION };
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  const b = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    display_name: s(row.display_name), description: s(row.description), category: s(row.category),
    icon: isProductIcon(row.icon) ? row.icon : null, featured: b(row.featured, false),
    visible_internal: b(row.visible_internal, true), visible_partner: b(row.visible_partner, true), visible_retail: b(row.visible_retail, true),
    sales_enabled: b(row.sales_enabled, true), archived_at: s(row.archived_at), deleted_at: s(row.deleted_at),
    sort_order: typeof row.sort_order === "number" && Number.isInteger(row.sort_order) ? row.sort_order : null,
  };
}

export type CommercialStatus = "ativo" | "desativado" | "arquivado" | "excluido";
export function commercialStatus(p: Presentation): CommercialStatus {
  if (p.deleted_at) return "excluido";
  if (p.archived_at) return "arquivado";
  if (!p.sales_enabled) return "desativado";
  return "ativo";
}
export const STATUS_LABELS: Record<CommercialStatus, string> = { ativo: "Ativo", desativado: "Comercialização desativada", arquivado: "Arquivado", excluido: "Excluído comercialmente" };

export function channelFlag(p: Presentation, ch: Channel) {
  return ch === "internal" ? p.visible_internal : ch === "partner" ? p.visible_partner : p.visible_retail;
}
/** Listed in the channel (may still be unavailable for purchase). */
export function visibleIn(p: Presentation, ch: Channel) {
  return !p.deleted_at && !p.archived_at && channelFlag(p, ch);
}
/** New requests/orders allowed. Mirrors the DB trigger tv_catalog_order_guard. */
export function orderableIn(p: Presentation, technicalActive: boolean, ch: Channel) {
  return technicalActive && visibleIn(p, ch) && p.sales_enabled;
}

/** Default commercial priority (formerly hard-coded in the central); applies only without a saved order. */
const DEFAULT_PRIORITY = ["d6", "diagnóstico completo", "diagnóstico nacional", "spc/serasa", "serasa", "boa vista", "cenprot", "rating", "processos judiciais", "cadin", "bacen", "dívidas multi", "quod"];
export function defaultRank(technicalName: string) {
  const n = technicalName.toLowerCase();
  const i = DEFAULT_PRIORITY.findIndex((x) => n.startsWith(x));
  return i < 0 ? DEFAULT_PRIORITY.length : i;
}

export type TechnicalItem = { id: string; nome: string; descricao: string | null; categoria: string | null };
export function displayName(item: TechnicalItem, p: Presentation) { return p.display_name ?? item.nome; }

/** Saved order first, then default priority, then presented name, then id (deterministic). */
export function compareCatalog(a: { item: TechnicalItem; pres: Presentation }, b: { item: TechnicalItem; pres: Presentation }) {
  const sa = a.pres.sort_order ?? Number.MAX_SAFE_INTEGER, sb = b.pres.sort_order ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  const ra = defaultRank(a.item.nome), rb = defaultRank(b.item.nome);
  if (ra !== rb) return ra - rb;
  const n = displayName(a.item, a.pres).localeCompare(displayName(b.item, b.pres), "pt-BR");
  if (n !== 0) return n;
  return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
}

export type Presented<T extends TechnicalItem> = Omit<T, "nome" | "descricao" | "categoria"> & {
  nome: string; descricao: string | null; categoria: string | null; icon: ProductIconKey | null; featured: boolean; orderable: boolean;
};

/**
 * Channel view: filters, presents and orders. Retail hides anything not orderable;
 * internal/partner keep disabled items visible as "Indisponível".
 */
export function buildChannelView<T extends TechnicalItem & { active: boolean }>(rows: { item: T; pres: Presentation }[], ch: Channel): Presented<T>[] {
  return rows
    .filter((r) => visibleIn(r.pres, ch) && (ch !== "retail" || orderableIn(r.pres, r.item.active, ch)))
    .sort(compareCatalog)
    .map(({ item, pres }) => ({
      ...item,
      nome: displayName(item, pres),
      descricao: pres.description ?? item.descricao,
      categoria: pres.category ?? item.categoria,
      icon: pres.icon,
      featured: pres.featured,
      orderable: orderableIn(pres, item.active, ch),
    }));
}

/** Retail eligibility already enforced by tv_retail_begin: CPF, no authorization, enabled price ≥ cost. */
export function retailPrice(item: { id: string; cost_cents: number; pede_autorizacao: boolean; documentos: string[] }, prices: { catalog_id: string; price_cents: number; enabled: boolean }[]) {
  const p = prices.find((x) => x.catalog_id === item.id && x.enabled && x.price_cents >= item.cost_cents);
  return p && !item.pede_autorizacao && item.documentos.includes("cpf") ? p.price_cents : null;
}

/** Moves one id up/down; returns a new array (keyboard/mobile reorder). */
export function moveItem(ids: string[], id: string, delta: -1 | 1) {
  const i = ids.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
/** Drag-and-drop move from index to index. */
export function moveTo(ids: string[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const next = [...ids];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x!);
  return next;
}
