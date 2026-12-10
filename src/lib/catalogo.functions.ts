import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canManage, canSeeProviderCost } from "./authz";
import { getAdapter } from "./providers/registry.server";

export const listCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    const settings = await getSettings(actor.orgId);
    const db = await admin();
    const { data: items,error:itemsError } = await db.from("provider_catalog").select("id, slug, nome, categoria, descricao, documentos, pede_autorizacao, cost_cents, active, synced_at, environment").in("provider", ["partnerhub","tv-composite"]).eq("environment", settings.active_environment).order("nome");
    const { data: prices,error:pricesError } = await db.from("product_prices").select("catalog_id, partner_account_id, sale_price_cents").eq("org_id", actor.orgId);
    if(itemsError||pricesError)throw new Error("Não foi possível carregar o catálogo.");
    return (items ?? []).map((i) => {
      const mine = (prices ?? []).filter((p) => p.catalog_id === i.id);
      const partnerPrice = actor.partnerAccountId ? mine.find((p) => p.partner_account_id === actor.partnerAccountId) : undefined;
      const def = mine.find((p) => p.partner_account_id === null);
      const { cost_cents, ...rest } = i;
      return {
        ...rest,
        cost_cents: canSeeProviderCost(actor) ? cost_cents : null,
        sale_price_cents: (partnerPrice ?? def)?.sale_price_cents ?? null,
        partnerPrices: canManage(actor) ? mine.filter((p) => p.partner_account_id) : [],
      };
    });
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
