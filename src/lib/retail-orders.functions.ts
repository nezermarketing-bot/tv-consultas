import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {admin} from "./actor.server";
import {parseDocument} from "./documents";
import {isSandboxFixture} from "./sandbox-fixtures";
async function verifiedEmail(userId:string){
 const db=await admin();const {data,error}=await db.auth.admin.getUserById(userId);
 if(error||!data.user?.email_confirmed_at||!data.user.email||data.user.app_metadata["tv_crm_sso"]===true)throw Error("Confirme seu e-mail antes de continuar.");
 return data.user.email.trim().toLowerCase();
}
export const createRetailOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({slug:z.string().regex(/^[a-z0-9-]{1,64}$/),document:z.string().max(20),price:z.number().int().min(100).max(10000000),attempt:z.string().uuid(),confirm:z.literal(true)}).strict().parse(d)).handler(async({data,context})=>{
 const email=await verifiedEmail(context.userId),doc=parseDocument(data.document,{allowAlphanumericCnpj:false});
 if(!doc||doc.type!=="cpf"||!isSandboxFixture(doc.canonical))throw Error("Use somente um CPF fictício de teste.");
 await assertRetailOrderable(context.userId,data.attempt,data.slug);
 const {openRetailOrder}=await import("./retail-orders.server");
 return openRetailOrder(context.userId,email,{slug:data.slug,document:doc.canonical,masked:doc.masked,price:data.price,attempt:data.attempt});
});
/** Blocks new retail orders for products hidden/disabled/archived/deleted in retail; retries of an existing attempt stay idempotent. */
async function assertRetailOrderable(userId:string,attempt:string,slug:string){
 const db=await admin();
 const {data:existing,error:exErr}=await db.from("retail_orders" as never).select("id").eq("user_id",userId).eq("attempt",attempt).maybeSingle();
 if(exErr)throw Error("Não foi possível verificar o pedido.");
 if(existing)return;
 const {data:org}=await db.from("orgs").select("id").eq("slug","tvbancario").single();
 const {data:p}=await db.from("provider_catalog").select("id,active").in("provider",["partnerhub","tv-composite"]).eq("environment","test").eq("slug",slug).maybeSingle();
 if(!org||!p)throw Error("Produto indisponível.");
 const {isOrderable}=await import("./catalog-presentation.server");
 if(!(await isOrderable(org.id,p.id,p.active,"retail")))throw Error("Produto indisponível.");
}
const schema=z.object({id:z.string().uuid()}).strict();
export const getRetailOrder=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>schema.parse(d)).handler(async({data,context})=>{
 const email=await verifiedEmail(context.userId);
 const {loadRetailOrder,retailStatus}=await import("./retail-orders.server");
 const o=await loadRetailOrder(data.id);
 if(o.partner_account_id!==null||o.user_id!==context.userId||o.email!==email)throw Error("Pedido não encontrado.");
 return retailStatus(o);
});
export const updateRetailOrder=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>schema.parse(d)).handler(async({data,context})=>{
 const email=await verifiedEmail(context.userId);
 const {loadRetailOrder,advanceRetailOrder,retailStatus}=await import("./retail-orders.server");
 const o=await loadRetailOrder(data.id);
 if(o.partner_account_id!==null||o.user_id!==context.userId||o.email!==email)throw Error("Pedido não encontrado.");
 await advanceRetailOrder(o);
 const current=await loadRetailOrder(o.id);
 if(current.status==="completed"){try{await (await import("./retail-worker.server")).sendRetailReadyEmail(o.id);}catch{/* outbox remains authoritative */}}
 return retailStatus(current);
});
export const listMyRetailOrders=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const email=await verifiedEmail(context.userId),db=await admin();
 const {data,error}=await db.from("retail_orders" as never).select("id,product_name,status,created_at,price_cents").eq("user_id",context.userId).eq("email",email).is("partner_account_id",null).order("created_at",{ascending:false}).limit(30);
 if(error)throw Error("Não foi possível carregar os pedidos.");
 return z.array(z.object({id:z.string().uuid(),product_name:z.string(),status:z.string(),created_at:z.string(),price_cents:z.number()})).parse(data??[]);
});

export const resumeMyRetailCheckout=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>schema.parse(d)).handler(async({data,context})=>{const email=await verifiedEmail(context.userId);const {loadRetailOrder,resumeRetailCheckout}=await import("./retail-orders.server");const o=await loadRetailOrder(data.id);if(o.partner_account_id!==null||o.user_id!==context.userId||o.email!==email)throw Error("Pedido não encontrado.");return resumeRetailCheckout(o);});
