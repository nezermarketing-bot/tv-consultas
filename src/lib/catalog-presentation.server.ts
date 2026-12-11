import { admin } from "./actor.server";
import { orderableIn, toPresentation, type Channel, type Presentation } from "./catalog-presentation";

const COLS = "catalog_id,display_name,description,category,icon,featured,visible_internal,visible_partner,visible_retail,sales_enabled,archived_at,deleted_at,sort_order" as const;

export async function loadPresentations(orgId: string): Promise<Map<string, Presentation>> {
  const db = await admin();
  const { data, error } = await db.from("catalog_presentations").select(COLS).eq("org_id", orgId);
  if (error) throw new Error("Não foi possível carregar a apresentação do catálogo.");
  return new Map((data ?? []).map((r) => [r.catalog_id, toPresentation(r)]));
}

export async function loadPresentation(orgId: string, catalogId: string): Promise<Presentation> {
  const db = await admin();
  const { data, error } = await db.from("catalog_presentations").select(COLS).eq("org_id", orgId).eq("catalog_id", catalogId).maybeSingle();
  if (error) throw new Error("Não foi possível verificar a disponibilidade do produto.");
  return toPresentation(data);
}

/** Friendly pre-check; the DB trigger remains the authoritative guard. */
export async function isOrderable(orgId: string, catalogId: string, technicalActive: boolean, ch: Channel) {
  return orderableIn(await loadPresentation(orgId, catalogId), technicalActive, ch);
}

/** Maps RAISE messages from the catalog RPCs to safe pt-BR text. */
export function catalogRpcMessage(msg: string | undefined) {
  const known = ["acesso restrito", "produto inexistente", "produto excluído comercialmente; ação irreversível", "ícone inválido", "canal inválido", "confirmação ausente", "ação inválida", "ordem inválida", "catálogo mudou; recarregue antes de salvar a ordem", "configuração ausente"];
  const hit = known.find((k) => msg?.includes(k));
  if (!hit) return "Não foi possível salvar a alteração do catálogo.";
  return hit.charAt(0).toUpperCase() + hit.slice(1) + ".";
}
