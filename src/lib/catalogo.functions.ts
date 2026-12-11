import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canManage, canManageCatalog } from "./authz";
import { getAdapter } from "./providers/registry.server";
import { buildChannelView, CHANNELS, compareCatalog, DEFAULT_PRESENTATION, PRODUCT_ICONS, type Channel } from "./catalog-presentation";

const ITEM_COLS = "id, provider, slug, nome, categoria, descricao, documentos, pede_autorizacao, cost_cents, active, synced_at" as const;

async function loadTechnical(env: "test" | "production") {
  const db = await admin();
  const { data, error } = await db.from("provider_catalog").select(ITEM_COLS).in("provider", ["partnerhub", "tv-composite"]).eq("environment", env).order("nome");
  if (error) throw new Error("Não foi possível carregar o catálogo.");
  return data ?? [];
}

/** Channel view used by the central (/consultas/nova). Admins see the same internal view; no costs or internal config. */
export const listCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    const settings = await getSettings(actor.orgId);
    const db = await admin();
    const items = await loadTechnical(settings.active_environment);
    const { data: prices, error: pricesError } = await db.from("product_prices").select("catalog_id, partner_account_id, sale_price_cents").eq("org_id", actor.orgId);
    if (pricesError) throw new Error("Não foi possível carregar o catálogo.");
    const { loadPresentations } = await import("./catalog-presentation.server");
    const pres = await loadPresentations(actor.orgId);
    const channel: Channel = actor.role === "parceiro" ? "partner" : "internal";
    const view = buildChannelView(items.map((item) => ({ item, pres: pres.get(item.id) ?? DEFAULT_PRESENTATION })), channel);
    return view.map(({ cost_cents, provider, active, orderable, ...rest }) => {
      void provider; void active;
      const mine = (prices ?? []).filter((p) => p.catalog_id === rest.id);
      const partnerPrice = actor.partnerAccountId ? mine.find((p) => p.partner_account_id === actor.partnerAccountId) : undefined;
      const def = mine.find((p) => p.partner_account_id === null);
      const sale = (partnerPrice ?? def)?.sale_price_cents ?? null;
      // A price below current cost is under review and never orderable.
      return { ...rest, active: orderable, sale_price_cents: sale !== null && sale >= cost_cents ? sale : null };
    });
  });

/** Administrative listing: technical data, costs, prices and full commercial configuration. Admin only. */
export const listCatalogAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManageCatalog(actor));
    const settings = await getSettings(actor.orgId);
    const db = await admin();
    const items = await loadTechnical(settings.active_environment);
    const { data: prices, error: pricesError } = await db.from("product_prices").select("catalog_id, partner_account_id, sale_price_cents").eq("org_id", actor.orgId);
    if (pricesError) throw new Error("Não foi possível carregar o catálogo.");
    const { loadPresentations } = await import("./catalog-presentation.server");
    const pres = await loadPresentations(actor.orgId);
    return items
      .map((item) => ({ item, pres: pres.get(item.id) ?? DEFAULT_PRESENTATION }))
      .sort(compareCatalog)
      .map(({ item, pres: p }) => {
        const mine = (prices ?? []).filter((x) => x.catalog_id === item.id);
        return { ...item, pres: p, sale_price_cents: mine.find((x) => x.partner_account_id === null)?.sale_price_cents ?? null, partnerPrices: mine.filter((x) => x.partner_account_id) };
      });
  });

const presentationAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), catalogId: z.string().uuid(), patch: z.object({
    display_name: z.string().trim().max(120).refine((v) => v === "" || v.length >= 2, "Nome comercial muito curto."),
    description: z.string().trim().max(600),
    category: z.string().trim().max(60).refine((v) => v === "" || v.length >= 2, "Categoria muito curta."),
    icon: z.union([z.enum(PRODUCT_ICONS), z.literal("")]),
    featured: z.boolean(),
  }).strict() }).strict(),
  z.object({ action: z.literal("visibility"), catalogId: z.string().uuid(), patch: z.object({ channel: z.enum(CHANNELS), visible: z.boolean() }).strict() }).strict(),
  z.object({ action: z.enum(["disable", "enable", "archive", "restore"]), catalogId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("delete"), catalogId: z.string().uuid(), patch: z.object({ confirm: z.literal("EXCLUIR") }).strict() }).strict(),
]);

export type CatalogPresentationInput = z.infer<typeof presentationAction>;
const ACTION_MESSAGES: Record<string, string> = {
  edit: "Apresentação comercial salva.", visibility: "Visibilidade do canal atualizada.", disable: "Comercialização desativada em todos os canais.",
  enable: "Comercialização reativada.", archive: "Produto arquivado (reversível).", restore: "Produto restaurado.", delete: "Produto excluído comercialmente de forma permanente.",
};

export const applyCatalogPresentation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => presentationAction.parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManageCatalog(actor));
    const db = await admin();
    const patch = "patch" in data ? data.patch : {};
    const { error } = await db.rpc("tv_catalog_presentation_apply", { _org: actor.orgId, _actor: actor.userId, _catalog: data.catalogId, _action: data.action, _patch: patch });
    if (error) {
      const { catalogRpcMessage } = await import("./catalog-presentation.server");
      throw new Error(catalogRpcMessage(error.message));
    }
    return { message: ACTION_MESSAGES[data.action] ?? "Catálogo atualizado." };
  });

export const reorderCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManageCatalog(actor));
    const db = await admin();
    const { error } = await db.rpc("tv_catalog_reorder", { _org: actor.orgId, _actor: actor.userId, _ids: data.ids });
    if (error) {
      const { catalogRpcMessage } = await import("./catalog-presentation.server");
      throw new Error(catalogRpcMessage(error.message));
    }
    return { message: "Ordem do catálogo salva." };
  });

export const syncCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const settings = await getSettings(actor.orgId);
    let adapter;
    try { adapter = getAdapter("partnerhub", settings.active_environment); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : "Erro" }; }
    const res = await adapter.listProducts();
    if (!res.ok) return { ok: false, message: `Falha ao sincronizar: ${res.error}` };
    const db = await admin();
    const now = new Date().toISOString();
    const rows = res.data.map((p) => ({ provider: "partnerhub", environment: settings.active_environment, slug: p.slug, nome: p.nome, categoria: p.categoria, descricao: p.descricao, documentos: p.documentos, pede_autorizacao: p.pedeAutorizacao, cost_cents: p.precoCentavos, active: true, synced_at: now }));
    if(!rows.length)return {ok:false,message:"O fornecedor retornou catálogo vazio; catálogo anterior preservado."};
    const {error:upsertError}=await db.from("provider_catalog").upsert(rows, { onConflict: "provider,environment,slug" });
    if(upsertError)return {ok:false,message:"Falha ao sincronizar; catálogo anterior não foi desativado."};
    const slugs = rows.map((r) => r.slug);
    const {error:disableError}=await db.from("provider_catalog").update({ active: false }).eq("provider", "partnerhub").eq("environment", settings.active_environment).not("slug", "in", `(${slugs.map((s) => `"${s}"`).join(",") || '""'})`);
    if(disableError)return {ok:false,message:"Catálogo parcialmente atualizado; revisão necessária."};
    const {error:bundleError}=await db.rpc("tv_sync_five_bases" as never);
    if(bundleError)return {ok:false,message:"Catálogo avulso atualizado; revise o produto composto."};
    await audit(actor, "catalogo.sincronizado", "provider_catalog", null, { produtos: rows.length });
    return { ok: true, message: `${rows.length} produto(s) sincronizado(s) do fornecedor.` };
  });

export const setPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ catalogId: z.string().uuid(), partnerAccountId: z.string().uuid().nullable(), salePriceCents: z.number().int().min(0).max(10_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    if (data.partnerAccountId) {
      const {data: p,error} = await db.from("partner_accounts").select("id").eq("id",data.partnerAccountId).eq("org_id",actor.orgId).eq("active",true).maybeSingle();
      if(error || !p) throw new Error("Parceiro indisponível nesta organização.");
    }
    const {data: product,error: productError} = await db.from("provider_catalog").select("id,cost_cents").eq("id",data.catalogId).eq("environment","test").eq("active",true).maybeSingle();
    if(productError || !product) throw new Error("Produto indisponível no sandbox.");
    if(data.salePriceCents<product.cost_cents)throw Error("Preço não pode ser inferior ao custo atual.");
    let q = db.from("product_prices").select("id").eq("org_id", actor.orgId).eq("catalog_id", data.catalogId);
    q = data.partnerAccountId ? q.eq("partner_account_id", data.partnerAccountId) : q.is("partner_account_id", null);
    const { data: ex } = await q.maybeSingle();
    const result = ex ? await db.from("product_prices").update({ sale_price_cents: data.salePriceCents, updated_by: actor.userId, updated_at: new Date().toISOString() }).eq("id", ex.id)
    : await db.from("product_prices").insert({ org_id: actor.orgId, catalog_id: data.catalogId, partner_account_id: data.partnerAccountId, sale_price_cents: data.salePriceCents, updated_by: actor.userId });
    if (result.error) throw new Error("Não foi possível salvar o preço.");
    await audit(actor, "preco.definido", "product_price", data.catalogId, { parceiro: data.partnerAccountId, centavos: data.salePriceCents });
    return { message: "Preço de sandbox salvo (não homologado para produção)." };
  });
