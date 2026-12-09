import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {requireActor} from "./actor.server";
import {TOPUP_MIN,TOPUP_MAX} from "./stripe-wallet-validation";

const row=z.object({id:z.string().uuid(),partner_account_id:z.string().uuid(),amount_cents:z.number().int(),status:z.string(),created_at:z.string(),paid_at:z.string().nullable()});
export const listTestTopups=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const a=await requireActor(context.userId);
 if(a.role==="operador"||(a.role==="parceiro"&&!a.partnerAccountId))throw Error("Acesso não autorizado.");
 const {stripeTestEnabled,topupRpc}=await import("./stripe-wallet.server");
 const topups=z.array(row).parse(await topupRpc("tv_topup_list",{_org:a.orgId,_partner:a.role==="parceiro"?a.partnerAccountId:null}));
 return {topups,enabled:stripeTestEnabled(),test:true};
});
export const createTestTopup=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({amount:z.number().int().min(TOPUP_MIN).max(TOPUP_MAX),attempt:z.string().uuid()}).strict().parse(d)).handler(async({data,context})=>{
 const a=await requireActor(context.userId);
 if(a.role!=="parceiro"||!a.partnerAccountId)throw Error("Recarga reservada ao parceiro ativo.");
 const {openTestCheckout}=await import("./stripe-wallet.server");
 return openTestCheckout({userId:a.userId,orgId:a.orgId,partnerAccountId:a.partnerAccountId},data.amount,data.attempt);
});
export const reconcileTopup=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>z.object({id:z.string().uuid()}).strict().parse(d)).handler(async({data,context})=>{
 const a=await requireActor(context.userId);
 if(a.role==="operador")throw Error("Acesso não autorizado.");
 const {loadTopup,reconcileTestTopup}=await import("./stripe-wallet.server");
 const t=await loadTopup(data.id);
 if(t.org_id!==a.orgId||(a.role==="parceiro"&&(!a.partnerAccountId||a.partnerAccountId!==t.partner_account_id)))throw Error("Recarga não encontrada.");
 return reconcileTestTopup(t);
});
