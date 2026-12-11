import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {admin,requireActor} from "./actor.server";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {buildChannelView,DEFAULT_PRESENTATION,retailPrice} from "./catalog-presentation";
const priceRow=z.object({catalog_id:z.string(),price_cents:z.number().int(),enabled:z.boolean()});
export const getRetailCatalog=createServerFn({method:"GET"}).handler(async()=>{
 const db=await admin();
 const {data:org,error:orgErr}=await db.from("orgs").select("id").eq("slug","tvbancario").single();
 if(orgErr||!org)throw Error("Catálogo indisponível.");
 const [{data:products,error},{data:raw,error:priceError}]=await Promise.all([
  db.from("provider_catalog").select("id,slug,nome,categoria,descricao,documentos,pede_autorizacao,cost_cents,active").in("provider",["partnerhub","tv-composite"]).eq("environment","test").eq("active",true).order("nome"),
  db.from("retail_product_prices" as never).select("catalog_id,price_cents,enabled").eq("org_id",org.id),
 ]);
 if(error||priceError)throw Error("Catálogo indisponível.");
 const prices=z.array(priceRow).parse(raw??[]);
 const {loadPresentations}=await import("./catalog-presentation.server");
 const pres=await loadPresentations(org.id);
 const view=buildChannelView((products??[]).map(item=>({item,pres:pres.get(item.id)??DEFAULT_PRESENTATION})),"retail");
 const {retailEnabled}=await import("./retail-orders.server");
 // Public output: presented copy and retail price only; never cost or internal configuration.
 return {sandbox:true,checkoutEnabled:retailEnabled(),products:view.map(p=>({id:p.id,slug:p.slug,nome:p.nome,categoria:p.categoria,descricao:p.descricao,documentos:p.documentos,pede_autorizacao:p.pede_autorizacao,icon:p.icon,featured:p.featured,price_cents:retailPrice(p,prices)}))};
});
export const getRetailPrices=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const a=await requireActor(context.userId);if(a.role!=="admin")throw Error("Acesso restrito.");
 const db=await admin();const {data,error}=await db.from("retail_product_prices" as never).select("catalog_id,price_cents,enabled").eq("org_id",a.orgId);
 if(error)throw Error("Preços indisponíveis.");return z.array(priceRow).parse(data??[]);
});
export const setRetailPrice=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({catalogId:z.string().uuid(),priceCents:z.number().int().min(100).max(10000000),enabled:z.boolean()}).strict().parse(d)).handler(async({context,data})=>{
 const a=await requireActor(context.userId);if(a.role!=="admin")throw Error("Acesso restrito.");
 const db=await admin();const {data:p,error}=await db.from("provider_catalog").select("id,cost_cents").eq("id",data.catalogId).eq("active",true).eq("environment","test").in("provider",["partnerhub","tv-composite"]).single();
 if(error||!p||data.priceCents<p.cost_cents)throw Error("Preço inválido ou inferior ao custo.");
 const {error:writeError}=await db.from("retail_product_prices" as never).upsert({org_id:a.orgId,catalog_id:p.id,price_cents:data.priceCents,enabled:data.enabled,updated_at:new Date().toISOString()} as never,{onConflict:"org_id,catalog_id"});
 if(writeError)throw Error("Não foi possível salvar a tabela de varejo.");
 return {message:"Preço de cliente final salvo no sandbox."};
});
