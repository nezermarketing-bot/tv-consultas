import { z } from "zod";
import { admin } from "./actor.server";
import { checkoutUrl, verifyStripeTestSignature } from "./stripe-wallet-validation";

const uuid=z.string().uuid(), stripeSessionId=z.string().regex(/^cs_test_[A-Za-z0-9_]+$/), paymentId=z.string().regex(/^pi_[A-Za-z0-9_]+$/);
const topupSchema=z.object({id:uuid,org_id:uuid,partner_account_id:uuid,wallet_id:uuid,actor_id:uuid,amount_cents:z.number().int(),status:z.enum(["pending","paid","expired","disputed","review"]),stripe_session:stripeSessionId.nullable(),stripe_payment:paymentId.nullable(),created_at:z.string()});
export type Topup=z.infer<typeof topupSchema>;
const metadataSchema=z.object({scope:z.literal("tv_consultas_test"),topup_id:uuid,org_id:uuid,partner_id:uuid});
const sessionSchema=z.object({id:stripeSessionId,object:z.literal("checkout.session"),livemode:z.literal(false),mode:z.literal("payment"),currency:z.literal("brl"),amount_total:z.number().int(),status:z.enum(["open","complete","expired"]),payment_status:z.string(),metadata:metadataSchema,client_reference_id:z.string(),payment_intent:paymentId.nullable(),url:z.string().nullable()});
type Session=z.infer<typeof sessionSchema>;
const intentSchema=z.object({id:paymentId,object:z.literal("payment_intent"),livemode:z.literal(false),currency:z.literal("brl"),status:z.string(),amount_received:z.number().int(),metadata:metadataSchema,latest_charge:z.object({object:z.literal("charge"),payment_intent:paymentId,paid:z.boolean(),refunded:z.boolean(),disputed:z.boolean(),amount_refunded:z.number().int()}).nullable()});

function config(){
 const key=(process.env["TV_CONSULTAS_STRIPE_TEST_KEY"]??"").trim();
 const secret=(process.env["TV_CONSULTAS_STRIPE_TEST_WEBHOOK_SECRET"]??"").trim();
 const account=(process.env["TV_CONSULTAS_STRIPE_TEST_ACCOUNT_ID"]??"").trim();
 if(process.env["TV_CONSULTAS_STRIPE_TEST_ENABLED"]!=="true"||! /^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key)||!secret.startsWith("whsec_")||!/^acct_[A-Za-z0-9]+$/.test(account))throw Error("Recargas de teste ainda não configuradas.");
 return {key,secret,account};
}
export function stripeTestEnabled(){try{config();return true;}catch{return false;}}
async function readBounded(body:ReadableStream<Uint8Array>|null,max:number):Promise<string>{
 if(!body)throw Error("Corpo ausente.");
 const reader=body.getReader(),decoder=new TextDecoder();let size=0,out="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error("Resposta excede o limite.");out+=decoder.decode(value,{stream:true});}return out+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
}
export async function stripe(path:string,form?:URLSearchParams,idempotencyKey?:string){
 const c=config();
 if(!/^\/v1\/(?:account|checkout\/sessions(?:\/cs_test_[A-Za-z0-9_]+)?|payment_intents\/pi_[A-Za-z0-9_]+(?:\?expand%5B%5D=latest_charge)?|charges\/ch_[A-Za-z0-9_]+)$/.test(path))throw Error("Rota Stripe inválida.");
 const res=await fetch("https://api.stripe.com"+path,{method:form?"POST":"GET",redirect:"manual",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+c.key,...(form?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(idempotencyKey?{"Idempotency-Key":idempotencyKey}:{})},...(form?{body:form}:{})});
 if(!res.ok||res.redirected)throw Error("Stripe temporariamente indisponível. Nenhum crédito automático foi gerado.");
 return JSON.parse(await readBounded(res.body,1_000_000)) as unknown;
}
export async function verifyStripeAccount(){
 const c=config(),a=z.object({id:z.string(),object:z.literal("account")}).parse(await stripe("/v1/account"));
 if(a.id!==c.account)throw Error("Conta Stripe divergente.");
}
type RpcName="tv_topup_begin"|"tv_topup_load"|"tv_topup_list"|"tv_topup_link"|"tv_topup_confirm"|"tv_topup_expire"|"tv_topup_reverse";
export async function topupRpc(name:RpcName,args:Record<string,unknown>):Promise<unknown>{
 const db=await admin();const {data,error}=await db.rpc(name as never,args as never);
 if(error)throw Error("Operação financeira não confirmada. Consulte o extrato antes de repetir.");
 return data;
}
export async function loadTopup(id:string){return topupSchema.parse(await topupRpc("tv_topup_load",{_id:id}));}
function assertSession(s:Session,t:Topup){
 if(s.amount_total!==t.amount_cents||s.client_reference_id!==t.id||s.metadata.topup_id!==t.id||s.metadata.org_id!==t.org_id||s.metadata.partner_id!==t.partner_account_id||(t.stripe_session&&t.stripe_session!==s.id))throw Error("Sessão de pagamento divergente.");
}
async function getSession(id:string){return sessionSchema.parse(await stripe("/v1/checkout/sessions/"+stripeSessionId.parse(id)));}
async function getIntent(id:string){return intentSchema.parse(await stripe("/v1/payment_intents/"+paymentId.parse(id)+"?expand%5B%5D=latest_charge"));}
export async function openTestCheckout(actor:{userId:string;orgId:string;partnerAccountId:string},amount:number,attempt:string){
 await verifyStripeAccount();
 const t=topupSchema.parse(await topupRpc("tv_topup_begin",{_actor:actor.userId,_org:actor.orgId,_partner:actor.partnerAccountId,_attempt:attempt,_amount:amount}));
 if(t.status!=="pending")throw Error("Recarga já processada.");
 let s:Session;
 if(t.stripe_session)s=await getSession(t.stripe_session);
 else{
  if(Date.now()-Date.parse(t.created_at)>20*3600_000)throw Error("Recarga antiga: solicite conciliação, não recrie a sessão.");
  const form=new URLSearchParams({mode:"payment","payment_method_types[0]":"pix","line_items[0][quantity]":"1","line_items[0][price_data][currency]":"brl","line_items[0][price_data][unit_amount]":String(t.amount_cents),"line_items[0][price_data][product_data][name]":"TV Consultas — recarga de teste (sem dinheiro real)",success_url:"https://consultas.tvbancario.com.br/carteira",cancel_url:"https://consultas.tvbancario.com.br/carteira",client_reference_id:t.id});
  const metadata={scope:"tv_consultas_test",topup_id:t.id,org_id:t.org_id,partner_id:t.partner_account_id};
  for(const [k,v] of Object.entries(metadata)){form.set("metadata["+k+"]",v);form.set("payment_intent_data[metadata]["+k+"]",v);}
  s=sessionSchema.parse(await stripe("/v1/checkout/sessions",form,"tv-consultas-test-"+t.id));
 }
 assertSession(s,t);
 await topupRpc("tv_topup_link",{_id:t.id,_session:s.id});
 if(s.status!=="open"||s.payment_status!=="unpaid")throw Error("Pagamento não está aberto. Consulte o extrato.");
 return {id:t.id,url:checkoutUrl(s.url)};
}
export async function reconcileTestTopup(t:Topup,sessionId?:string){
 await verifyStripeAccount();
 const id=sessionId??t.stripe_session;
 if(!id)return {status:t.status,credited:false};
 const s=await getSession(id);assertSession(s,t);
 if(s.status==="expired"&&s.payment_status==="unpaid"){
  await topupRpc("tv_topup_expire",{_id:t.id,_session:s.id});return {status:"expired",credited:false};
 }
 if(s.status!=="complete"||s.payment_status!=="paid"||!s.payment_intent)return {status:t.status,credited:false};
 const pi=await getIntent(s.payment_intent),ch=pi.latest_charge;
 if(pi.id!==s.payment_intent||pi.metadata.topup_id!==t.id||pi.metadata.org_id!==t.org_id||pi.metadata.partner_id!==t.partner_account_id||pi.status!=="succeeded"||pi.amount_received!==t.amount_cents||!ch||ch.payment_intent!==pi.id||!ch.paid||ch.disputed||ch.refunded||ch.amount_refunded!==0)throw Error("Pagamento exige revisão financeira.");
 return z.object({status:z.string(),credited:z.boolean()}).parse(await topupRpc("tv_topup_confirm",{_id:t.id,_org:t.org_id,_partner:t.partner_account_id,_session:s.id,_payment:pi.id,_amount:t.amount_cents}));
}
const eventSchema=z.object({id:z.string().regex(/^evt_[A-Za-z0-9_]+$/),type:z.string(),livemode:z.literal(false),account:z.string().optional(),data:z.object({object:z.record(z.string(),z.unknown())})});
export async function receiveStripeTestWebhook(request:Request):Promise<Response>{
 const reply=(status:number)=>Response.json({ok:status<400},{status,headers:{"Cache-Control":"no-store"}});
 if(request.method!=="POST")return reply(405);
 if(!stripeTestEnabled())return reply(503);
 let event:z.infer<typeof eventSchema>;
 try{
  const raw=await readBounded(request.body,1_000_000);
  if(!await verifyStripeTestSignature(raw,request.headers.get("stripe-signature"),config().secret))return reply(401);
  const parsed=eventSchema.safeParse(JSON.parse(raw));if(!parsed.success)return reply(400);event=parsed.data;
  if(event.account)return reply(422);
 }catch{return reply(400);}
 try{
  const obj=event.data.object;
  if(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired","checkout.session.async_payment_failed"].includes(event.type)){
   const scope=z.object({scope:z.string().optional()}).safeParse(obj["metadata"]);
   if(scope.success&&scope.data.scope==="tv_consultas_retail_test"){const {handleRetailSession}=await import("./retail-orders.server");await handleRetailSession(stripeSessionId.parse(obj["id"]));return reply(200);}
   const meta=metadataSchema.safeParse(obj["metadata"]);if(!meta.success)return reply(200); // Other CRM/merchant payments are not ours.
   const t=await loadTopup(meta.data.topup_id);
   if(t.org_id!==meta.data.org_id||t.partner_account_id!==meta.data.partner_id)return reply(422);
   await reconcileTestTopup(t,stripeSessionId.parse(obj["id"]));
  }else if(event.type==="charge.refunded"||event.type==="charge.dispute.created"){
   await verifyStripeAccount();
   let id=paymentId.safeParse(obj["payment_intent"]);
   if(!id.success&&typeof obj["charge"]==="string"&&/^ch_[A-Za-z0-9_]+$/.test(obj["charge"])){
    const ch=z.object({payment_intent:paymentId}).parse(await stripe("/v1/charges/"+obj["charge"]));id=paymentId.safeParse(ch.payment_intent);
   }
   if(!id.success)return reply(422);
   // First check scope on the payment intent. Other payments in the same Stripe account are ignored.
   const raw=await stripe("/v1/payment_intents/"+id.data+"?expand%5B%5D=latest_charge");
   const scope=z.object({metadata:z.object({scope:z.string().optional()})}).safeParse(raw);
   if(scope.success&&scope.data.metadata.scope==="tv_consultas_retail_test"){const {handleRetailReversal}=await import("./retail-orders.server");await handleRetailReversal(raw);return reply(200);}
   if(!scope.success||scope.data.metadata.scope!=="tv_consultas_test")return reply(200);
   const pi=intentSchema.parse(raw),t=await loadTopup(pi.metadata.topup_id);
   if(t.org_id!==pi.metadata.org_id||t.partner_account_id!==pi.metadata.partner_id)return reply(422);
   await topupRpc("tv_topup_reverse",{_id:t.id,_payment:pi.id,_event:event.id,_kind:event.type});
  }
  return reply(200);
 }catch{return reply(503);} // Stripe retries; the database credit is idempotent.
}
