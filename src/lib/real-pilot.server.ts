import {z} from "zod";
import {admin} from "./actor.server";
import {parseDocument} from "./documents";
import {isSandboxFixture} from "./sandbox-fixtures";
import {createPartnerHubAdapter} from "./providers/partnerhub.server";
import {productionKeyStatus} from "./partnerhub-preflight.server";
import {D6_MEMBERS,D6_NAME,D6_SLUG} from "./five-bases";
import {consolidateBundle} from "./five-bases.server";
import type {ProviderConsultation,ProviderProduct} from "./providers/types";
import type {ReportInput} from "./institutional-report";
const uuid=z.string().uuid();
const order=z.object({id:uuid,slug:z.enum([D6_SLUG,"rating"]),document_canonical:z.string().nullable(),document_masked:z.string(),document_type:z.enum(["cpf","cnpj"]),cost_cents:z.number().int(),status:z.enum(["queued","processing","review","completed"]),created_at:z.string(),retention_until:z.string().nullable()});
const component=z.object({slug:z.string(),cost_cents:z.number().int(),status:z.string(),protocol:z.string().nullable(),result:z.unknown(),updated_at:z.string()});
type Component=z.infer<typeof component>;
type Order=z.infer<typeof order>;
type Owner={orgId:string;userId:string};
const slugs=(slug:Order["slug"]):readonly string[]=>slug===D6_SLUG?D6_MEMBERS.map(b=>b.slug):["rating"];
const productName=(slug:Order["slug"])=>slug===D6_SLUG?D6_NAME:"Rating";
function adapter(){
 if(productionKeyStatus()!=="configurada")throw Error("Chave comercial indisponível.");
 return createPartnerHubAdapter(process.env["PARTNER_HUB_PROD_API_KEY"]!);
}
async function rpc(a:Owner,name:string,args:Record<string,unknown>){
 const db=await admin(),{data,error}=await db.rpc(name as never,{_org:a.orgId,_actor:a.userId,...args} as never);
 if(error)throw Error("Operação não confirmada. Consulte o pedido existente antes de repetir.");
 return data;
}
async function load(a:Owner,id:string){
 const db=await admin(),{data,error}=await db.from("tv_real_pilot_orders" as never).select("id,slug,document_canonical,document_masked,document_type,cost_cents,status,created_at,retention_until").eq("org_id",a.orgId).eq("actor_id",a.userId).eq("id",id).single();
 if(error)throw Error("Pedido indisponível.");
 return order.parse(data);
}
async function components(id:string){
 const db=await admin(),{data,error}=await db.from("tv_real_pilot_components" as never).select("slug,cost_cents,status,protocol,result,updated_at").eq("order_id",id);
 if(error)throw Error("Progresso indisponível.");
 return z.array(component).parse(data??[]);
}
export function exactQuote(products:readonly ProviderProduct[],slug:Order["slug"],type:"cpf"|"cnpj"){
 return slugs(slug).map(s=>{
  const matches=products.filter(p=>p.slug===s);
  const p=matches[0];
  if(matches.length!==1||!p||!p.documentos.includes(type)||!Number.isSafeInteger(p.precoCentavos)||p.precoCentavos<=0||p.precoCentavos>100000)throw Error("Produto, documento ou preço indisponível.");
  return {slug:s,cost:p.precoCentavos};
 });
}
export async function beginRealPilot(a:Owner,input:{slug:Order["slug"];document:string;authorizationRef:string;attempt:string;expectedCost:number}){
 const doc=parseDocument(input.document);
 if(!doc||isSandboxFixture(doc.canonical))throw Error("Informe documento real válido e autorizado.");
 const provider=adapter(),[catalog,balance]=await Promise.all([provider.listProducts(),provider.getBalance()]);
 if(!catalog.ok||!balance.ok)throw Error("Não foi possível confirmar catálogo e saldo comercial.");
 const items=exactQuote(catalog.data,input.slug,doc.type),cost=items.reduce((n,p)=>n+p.cost,0);
 if(cost!==input.expectedCost)throw Error("Custo atualizado. Valide novamente antes de confirmar.");
 if(balance.data.saldoCentavos<cost)throw Error("Saldo da API comercial insuficiente. Abasteça a Partner Hub.");
 const id=uuid.parse(await rpc(a,"tv_real_pilot_begin",{_attempt:input.attempt,_slug:input.slug,_doc:doc.canonical,_mask:doc.masked,_type:doc.type,_auth:input.authorizationRef,_cost:cost,_items:items}));
 return {id};
}
export function validateRealResult(c:ProviderConsultation,o:Pick<Order,"document_canonical"|"document_type">,item:Pick<Component,"slug"|"cost_cents"|"protocol">){
 if(c.teste!==false||(item.protocol&&item.protocol!==c.id))return false;
 if(c.situacao==="processando")return !c.produto||c.produto.slug===item.slug;
 if(c.situacao==="falhou")return true;
 const doc=o.document_canonical;
 const mask=c.documentoMascarado?.replace(/[.\-/\s]/g,"");
 return Boolean(doc&&mask&&mask.length===doc.length&&/[0-9]/.test(mask)&&[...mask].every((v,i)=>v==="*"||v===doc[i])&&c.produto?.slug===item.slug&&c.tipoDocumento===o.document_type&&c.finalidade==="analise_credito"&&c.precoCentavos===item.cost_cents&&c.relatorio);
}
async function save(a:Owner,o:Order,item:Component,status:string,protocol:string|null,result:ProviderConsultation|null){
 await rpc(a,"tv_real_pilot_save",{_id:o.id,_slug:item.slug,_status:status,_protocol:protocol,_result:result});
}
async function accept(a:Owner,o:Order,item:Component,c:ProviderConsultation){
 if(!validateRealResult(c,o,item)){
  // Store only the protocol for manual reconciliation; never display mismatched content.
  await save(a,o,item,"ambiguous",item.protocol??c.id,null);return;
 }
 const state=c.situacao==="processando"?"processing":c.situacao==="concluida"?"success":c.situacao==="nada_consta"?"no_records":"failed";
 await save(a,o,item,state,c.id,c.situacao==="falhou"?null:c);
}
export async function advanceRealPilot(a:Owner,id:string){
 const o=await load(a,id);
 if(!["queued","processing"].includes(o.status))return realPilotStatus(a,id);
 const provider=adapter(),rows=await components(id);
 const polling=rows.find(r=>r.status==="processing"&&r.protocol);
 if(polling?.protocol){
  if(Date.now()-Date.parse(polling.updated_at)>5000){
   const res=await provider.getConsultation(polling.protocol);
   if(res.ok)await accept(a,o,polling,res.data);
   else if(Date.now()-Date.parse(polling.updated_at)>6*60_000)await save(a,o,polling,"ambiguous",polling.protocol,null);
  }
 }else{
  const remaining=rows.filter(r=>r.status==="pending");
  if(remaining.length){
   const [catalog,balance]=await Promise.all([provider.listProducts(),provider.getBalance()]);
   if(!catalog.ok||!balance.ok)throw Error("Fornecedor indisponível; nenhuma nova consulta enviada.");
   if(remaining.some(r=>catalog.data.filter(p=>p.slug===r.slug&&p.documentos.includes(o.document_type)&&p.precoCentavos===r.cost_cents).length!==1)||balance.data.saldoCentavos<remaining.reduce((n,r)=>n+r.cost_cents,0))throw Error("Saldo ou custo alterado. Nenhuma nova consulta enviada.");
  }
  const claimed=await rpc(a,"tv_real_pilot_claim",{_id:id});
  if(claimed){
   const item=component.parse(claimed);
   if(!o.document_canonical)throw Error("Documento indisponível.");
   try{
    const res=await provider.submit({produto:item.slug,documento:o.document_canonical,finalidade:"analise_credito",autorizacao:true,permitirRepetida:false});
    if(res.ok)await accept(a,o,item,res.data);
    else await save(a,o,item,[400,401,402,404,429].includes(res.status??0)?"failed":"ambiguous",null,null);
   }catch{await save(a,o,item,"ambiguous",null,null);}
  }
 }
 return realPilotStatus(a,id);
}
export async function realPilotStatus(a:Owner,id:string){
 const o=await load(a,id),rows=await components(id);
 let report:ReportInput|null=null;
 if(o.status==="completed"&&o.retention_until&&Date.parse(o.retention_until)>Date.now()){
  const result=o.slug===D6_SLUG?consolidateBundle(o.id,rows.map(r=>({...r,label:r.slug})),D6_SLUG,false):rows[0]?.result as ProviderConsultation|undefined;
  if(!result||result.teste!==false)throw Error("Resultado comercial não confirmado.");
  report={product:productName(o.slug),titular:result.relatorio?.titular??null,document:o.document_masked,protocol:o.id,purpose:"Análise de crédito autorizada",date:new Date(o.created_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),test:false,status:result.situacao==="nada_consta"?"no_records":"success",verdict:result.relatorio?.veredito??null,score:(result.relatorio?.score??null) as ReportInput["score"],indicators:(result.relatorio?.indicadores??[]) as ReportInput["indicators"],tables:(result.relatorio?.tabelas??[]) as ReportInput["tables"],diagnostic:(result.diagnostico??null) as ReportInput["diagnostic"]};
 }
 return {id:o.id,product:productName(o.slug),status:o.status,costCents:o.cost_cents,items:rows.map(r=>({name:D6_MEMBERS.find(b=>b.slug===r.slug)?.name??"Rating",status:r.status,protocol:r.protocol})),report};
}
export async function listRealPilotOrders(a:Owner){
 const db=await admin(),{data,error}=await db.from("tv_real_pilot_orders" as never).select("id,slug,status,cost_cents,created_at").eq("org_id",a.orgId).eq("actor_id",a.userId).order("created_at",{ascending:false}).limit(20);
 if(error)throw Error("Histórico indisponível.");
 return z.array(order.pick({id:true,slug:true,status:true,cost_cents:true,created_at:true})).parse(data??[]);
}

/** Read-only reconciliation of existing protocol; never submits another paid consultation. */
export async function inspectRealPilotFailure(a:Owner,id:string){
 const o=await load(a,id);
 if(o.status!=="review")throw Error("Pedido não está em revisão.");
 const rows=await components(id),provider=adapter();
 const items=await Promise.all(rows.filter(r=>["failed","ambiguous"].includes(r.status)).map(async r=>{
  if(!r.protocol)return {slug:r.slug,protocol:null,status:null,message:"Sem protocolo confirmado. Verifique o extrato do fornecedor."};
  const result=await provider.getConsultation(r.protocol);
  if(!result.ok)return {slug:r.slug,protocol:r.protocol,status:null,message:"Fornecedor não confirmou o estado do protocolo (HTTP "+(result.status??"indisponível")+")."};
  const c=result.data;
  if(c.id!==r.protocol||c.teste!==false||c.produto?.slug!==r.slug)return {slug:r.slug,protocol:r.protocol,status:null,message:"Identidade do retorno não confirmada."};
  return {slug:r.slug,protocol:r.protocol,status:c.situacao,message:(c.mensagem??"Fornecedor não informou motivo.").replace(/\b\d[\d.\-/\s]{8,20}\d\b/g,"[documento oculto]").slice(0,300)};
 }));
 const balance=await provider.getBalance();
 return {items,balanceCents:balance.ok?balance.data.saldoCentavos:null,refundConfirmed:false as const};
}
