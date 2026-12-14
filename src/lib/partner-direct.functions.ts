import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {admin,requireActor} from "./actor.server";
import {parseDocument} from "./documents";
import {isSandboxFixture} from "./sandbox-fixtures";
async function partner(userId:string){
 const a=await requireActor(userId);
 if(a.role!=="parceiro"||!a.partnerAccountId)throw Error("Acesso exclusivo do parceiro ativo.");
 return {...a,partnerAccountId:a.partnerAccountId};
}
const idSchema=z.object({id:z.string().uuid()}).strict();
async function owned(userId:string,id:string){
 const a=await partner(userId);
 const {loadRetailOrder}=await import("./retail-orders.server");
 const o=await loadRetailOrder(id);
 if(o.org_id!==a.orgId||o.partner_account_id!==a.partnerAccountId||o.user_id!==a.userId)throw Error("Pedido não encontrado.");
 return o;
}
export const getPartnerDirectAvailability=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 await partner(context.userId);
 const {partnerDirectEnabled}=await import("./retail-orders.server");
 return {enabled:partnerDirectEnabled(),test:true as const};
});
export const createPartnerDirectOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({
 slug:z.enum(["diagnostico-seis-bases","rating"]),document:z.string().max(20),price:z.number().int().min(100).max(10000000),attempt:z.string().uuid(),authorization:z.boolean(),confirm:z.literal(true)
}).strict().parse(d)).handler(async({data,context})=>{
 const a=await partner(context.userId),doc=parseDocument(data.document);
 if(!doc||doc.type!=="cpf"||!isSandboxFixture(doc.canonical))throw Error("Use somente CPF de teste documentado.");
 const {openPartnerDirectOrder}=await import("./retail-orders.server");
 return openPartnerDirectOrder(a,{slug:data.slug,document:doc.canonical,masked:doc.masked,price:data.price,attempt:data.attempt,authorization:data.authorization});
});
export const listPartnerDirectOrders=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const a=await partner(context.userId),db=await admin();
 const {data,error}=await db.from("retail_orders" as never).select("id,product_name,status,created_at,price_cents").eq("org_id",a.orgId).eq("partner_account_id",a.partnerAccountId).eq("user_id",a.userId).order("created_at",{ascending:false}).limit(30);
 if(error)throw Error("Não foi possível consultar os pedidos.");
 return z.array(z.object({id:z.string().uuid(),product_name:z.string(),status:z.string(),created_at:z.string(),price_cents:z.number().int()})).parse(data??[]);
});
export const getPartnerDirectOrder=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>idSchema.parse(d)).handler(async({data,context})=>{
 const o=await owned(context.userId,data.id);
 return (await import("./retail-orders.server")).retailStatus(o);
});
export const advancePartnerDirectOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>idSchema.parse(d)).handler(async({data,context})=>{
 const o=await owned(context.userId,data.id);
 const {advanceRetailOrder,retailStatus}=await import("./retail-orders.server");
 await advanceRetailOrder(o);
 return retailStatus(await owned(context.userId,data.id));
});
export const resumePartnerDirectOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>idSchema.parse(d)).handler(async({data,context})=>{
 const o=await owned(context.userId,data.id);
 return (await import("./retail-orders.server")).resumeRetailCheckout(o);
});
