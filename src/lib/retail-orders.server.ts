import {z} from "zod";
import {admin,loadActor} from "./actor.server";
import {stripe,stripeTestEnabled,verifyStripeAccount} from "./stripe-wallet.server";
import {checkoutUrl} from "./stripe-wallet-validation";
import {getAdapter} from "./providers/registry.server";
import {situacaoToStatus} from "./consultation-state";
import {maskedCompatible} from "./consultation-engine";
import {consolidateBundle} from "./five-bases.server";
import {isBundle,bundleProgress} from "./five-bases";
import type {ProviderConsultation} from "./providers/types";
import type {ReportInput} from "./institutional-report";
const uuid=z.string().uuid(),sid=z.string().regex(/^cs_test_[A-Za-z0-9_]+$/),pid=z.string().regex(/^pi_[A-Za-z0-9_]+$/);
const orderSchema=z.object({id:uuid,org_id:uuid,user_id:uuid,email:z.string(),product_slug:z.string(),product_name:z.string(),document_canonical:z.string(),document_masked:z.string(),price_cents:z.number().int(),status:z.string(),stripe_session:sid.nullable(),stripe_payment:pid.nullable(),result:z.unknown(),created_at:z.string(),retention_until:z.string().nullable(),partner_account_id:uuid.nullable(),partner_authorization_confirmed:z.boolean()});
type Order=z.infer<typeof orderSchema>;
const component=z.object({slug:z.string(),label:z.string(),status:z.string(),protocol:z.string().nullable(),result:z.unknown(),updated_at:z.string()});
const meta=z.object({scope:z.literal("tv_consultas_retail_test"),order_id:uuid,org_id:uuid});
const session=z.object({id:sid,livemode:z.literal(false),mode:z.literal("payment"),currency:z.literal("brl"),amount_total:z.number().int(),status:z.enum(["open","complete","expired"]),payment_status:z.string(),metadata:meta,client_reference_id:uuid,payment_intent:pid.nullable(),url:z.string().nullable()});
const intent=z.object({id:pid,livemode:z.literal(false),currency:z.literal("brl"),status:z.string(),amount_received:z.number().int(),metadata:meta,latest_charge:z.object({payment_intent:pid,paid:z.boolean(),refunded:z.boolean(),disputed:z.boolean(),amount_refunded:z.number().int()}).nullable()});
export function retailEnabled(){return process.env["TV_CONSULTAS_RETAIL_TEST_ENABLED"]==="true"&&stripeTestEnabled()&&Boolean(process.env["RESEND_API_KEY"]&&process.env["TV_CONSULTAS_RESEND_FROM"]&&(process.env["TV_CONSULTAS_WORKER_SECRET"]??"").length>=43);}
export function partnerDirectEnabled(){return process.env["TV_CONSULTAS_PARTNER_DIRECT_TEST_ENABLED"]==="true"&&stripeTestEnabled();}
function checkoutEnabled(o:Order){return o.partner_account_id?partnerDirectEnabled():retailEnabled();}
async function rpc(name:string,args:Record<string,unknown>){const db=await admin();const {data,error}=await db.rpc(name as never,args as never);if(error)throw Error("Operação não confirmada. Consulte seus pedidos antes de repetir.");return data;}
export async function loadRetailOrder(id:string){
 const db=await admin();const {data,error}=await db.from("retail_orders" as never).select("*").eq("id",id).single();
 if(error)throw Error("Pedido indisponível.");return orderSchema.parse(data);
}
async function listComponents(id:string){
 const db=await admin();const {data,error}=await db.from("retail_order_components" as never).select("slug,label,status,protocol,result,updated_at").eq("order_id",id);
 if(error)throw Error("Progresso indisponível.");return z.array(component).parse(data??[]);
}
export async function openRetailOrder(userId:string,email:string,input:{attempt:string;slug:string;document:string;masked:string;price:number}){
 if(!retailEnabled())throw Error("Compra de teste ainda indisponível.");
 await verifyStripeAccount();
 const o=orderSchema.parse(await rpc("tv_retail_begin",{_user:userId,_email:email,_attempt:input.attempt,_slug:input.slug,_document:input.document,_masked:input.masked,_price:input.price}));
 return resumeRetailCheckout(o);
}
export async function openPartnerDirectOrder(actor:{userId:string;orgId:string;partnerAccountId:string},input:{attempt:string;slug:string;document:string;masked:string;price:number;authorization:boolean}){
 if(!partnerDirectEnabled())throw Error("Compra direta de teste indisponível.");
 await verifyStripeAccount();
 const o=orderSchema.parse(await rpc("tv_partner_order_begin",{_user:actor.userId,_org:actor.orgId,_partner:actor.partnerAccountId,_attempt:input.attempt,_slug:input.slug,_document:input.document,_masked:input.masked,_price:input.price,_authorization:input.authorization}));
 return resumeRetailCheckout(o);
}
export async function resumeRetailCheckout(o:Order){
 if(!checkoutEnabled(o))throw Error("Compra de teste indisponível.");
 await verifyStripeAccount();
 if(o.status!=="awaiting_payment")return {id:o.id,url:null};
 let s:z.infer<typeof session>;
 if(o.stripe_session)s=session.parse(await stripe("/v1/checkout/sessions/"+o.stripe_session));
 else{
  if(Date.now()-Date.parse(o.created_at)>20*3600_000)throw Error("Pedido antigo; solicite revisão.");
  const returnUrl="https://consultas.tvbancario.com.br"+(o.partner_account_id?"/consultas/nova":"/")+"?pedido="+o.id;
  const form=new URLSearchParams({mode:"payment","payment_method_types[0]":"pix","line_items[0][quantity]":"1","line_items[0][price_data][currency]":"brl","line_items[0][price_data][unit_amount]":String(o.price_cents),"line_items[0][price_data][product_data][name]":o.product_name+" — TESTE",success_url:returnUrl,cancel_url:returnUrl,client_reference_id:o.id});
  if(!o.partner_account_id)form.set("customer_email",o.email);
  for(const [k,v] of Object.entries({scope:"tv_consultas_retail_test",order_id:o.id,org_id:o.org_id})){form.set("metadata["+k+"]",v);form.set("payment_intent_data[metadata]["+k+"]",v);}
  s=session.parse(await stripe("/v1/checkout/sessions",form,"tv-retail-test-"+o.id));
 }
 assertSession(s,o);
 await rpc("tv_retail_link",{_id:o.id,_session:s.id});
 return {id:o.id,url:s.status==="open"&&s.payment_status==="unpaid"?checkoutUrl(s.url):null};
}
function assertSession(s:z.infer<typeof session>,o:Order){if(s.metadata.order_id!==o.id||s.metadata.org_id!==o.org_id||s.client_reference_id!==o.id||s.amount_total!==o.price_cents||(o.stripe_session&&o.stripe_session!==s.id))throw Error("Pagamento divergente.");}
export async function handleRetailSession(id:string){
 await verifyStripeAccount();
 const s=session.parse(await stripe("/v1/checkout/sessions/"+sid.parse(id))),o=await loadRetailOrder(s.metadata.order_id);assertSession(s,o);
 if(s.status==="expired"&&s.payment_status==="unpaid"){await rpc("tv_retail_payment",{_id:o.id,_session:s.id,_payment:null,_amount:o.price_cents,_action:"expired"});return;}
 if(s.status!=="complete"||s.payment_status!=="paid"||!s.payment_intent)return;
 const pi=intent.parse(await stripe("/v1/payment_intents/"+s.payment_intent+"?expand%5B%5D=latest_charge")),ch=pi.latest_charge;
 if(pi.id!==s.payment_intent||pi.metadata.order_id!==o.id||pi.metadata.org_id!==o.org_id||pi.status!=="succeeded"||pi.amount_received!==o.price_cents||!ch||ch.payment_intent!==pi.id||!ch.paid||ch.disputed||ch.refunded||ch.amount_refunded!==0)throw Error("Pagamento em revisão.");
 await rpc("tv_retail_payment",{_id:o.id,_session:s.id,_payment:pi.id,_amount:o.price_cents,_action:"paid"});
}
export async function handleRetailReversal(raw:unknown){
 const pi=intent.parse(raw),o=await loadRetailOrder(pi.metadata.order_id);
 if(pi.metadata.org_id!==o.org_id||(o.stripe_payment&&o.stripe_payment!==pi.id))throw Error("Reversão divergente.");
 await rpc("tv_retail_reverse",{_id:o.id,_payment:pi.id});
}
async function save(id:string,slug:string,status:string,protocol:string|null,result:ProviderConsultation|null){await rpc("tv_retail_save",{_id:id,_slug:slug,_status:status,_protocol:protocol,_result:result});}
function valid(c:ProviderConsultation,o:Order,slug:string,protocol?:string|null){return c.teste===true&&(!protocol||c.id===protocol)&&(!c.produto||c.produto.slug===slug)&&(!c.finalidade||c.finalidade===(o.partner_account_id?"analise_credito":"outra"))&&(!c.documentoMascarado||maskedCompatible(c.documentoMascarado,o.document_masked));}
export async function advanceRetailOrder(o:Order){
 if(!checkoutEnabled(o))return;
 if(o.partner_account_id){
  const a=await loadActor(o.user_id);
  if(!a||a.role!=="parceiro"||a.orgId!==o.org_id||a.partnerAccountId!==o.partner_account_id)return;
 }
 if(o.status==="awaiting_payment"&&o.stripe_session){await handleRetailSession(o.stripe_session);o=await loadRetailOrder(o.id);}
 if(!["paid","processing"].includes(o.status))return;
 const adapter=getAdapter("partnerhub","test"),claim=await rpc("tv_retail_claim",{_id:o.id});
 if(claim){
  const c=component.parse(claim);
  try{const res=await adapter.submit({produto:c.slug,documento:o.document_canonical,...(o.partner_account_id?{finalidade:"analise_credito" as const,...(o.partner_authorization_confirmed?{autorizacao:true}:{})}:{finalidade:"outra" as const,finalidadeDescricao:"Consulta do próprio titular em ambiente de teste"}),permitirRepetida:false});
   if(res.ok&&valid(res.data,o,c.slug))await save(o.id,c.slug,situacaoToStatus(res.data.situacao),res.data.id,res.data);
   else await save(o.id,c.slug,!res.ok&&[400,401,402,404,429].includes(res.status??0)?"failed":"ambiguous",null,null);
  }catch{await save(o.id,c.slug,"ambiguous",null,null);}
 }else{
  const c=(await listComponents(o.id)).find(x=>x.status==="processing"&&x.protocol&&Date.now()-Date.parse(x.updated_at)>5000);
  if(c?.protocol){const res=await adapter.getConsultation(c.protocol);if(res.ok&&valid(res.data,o,c.slug,c.protocol))await save(o.id,c.slug,situacaoToStatus(res.data.situacao),res.data.id,res.data);}
 }
 const rows=await listComponents(o.id);
 if((isBundle(o.product_slug)?bundleProgress(rows,o.product_slug).ready:rows.length===1&&rows.every(c=>["success","no_records"].includes(c.status)))){
  const report=isBundle(o.product_slug)?consolidateBundle(o.id,rows,o.product_slug):rows[0]!.result as ProviderConsultation;
  await rpc("tv_retail_finish",{_id:o.id,_report:report});
 }
}
export async function retailStatus(o:Order){
 const rows=await listComponents(o.id);
 const complete=rows.filter(x=>["success","no_records"].includes(x.status)).length;
 const canView=o.status==="completed"&&o.retention_until&&Date.parse(o.retention_until)>Date.now();
 const result=canView?o.result as ProviderConsultation:null;
 const report:ReportInput|null=result?{product:o.product_name,titular:result.relatorio?.titular??null,document:o.document_masked,protocol:o.id,purpose:o.partner_account_id?"Análise de crédito (teste)":"Consulta do próprio titular (teste)",date:new Date(o.created_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),test:true,status:result.situacao==="nada_consta"?"no_records":"success",verdict:result.relatorio?.veredito??null,score:(result.relatorio?.score??null) as ReportInput["score"],indicators:(result.relatorio?.indicadores??[]) as ReportInput["indicators"],tables:(result.relatorio?.tabelas??[]) as ReportInput["tables"],diagnostic:(result.diagnostico??null) as ReportInput["diagnostic"]}:null;
 return {id:o.id,product:o.product_name,status:o.status,complete,total:rows.length,price:o.price_cents,items:rows.map(x=>({name:x.label,status:x.status})),report};
}
