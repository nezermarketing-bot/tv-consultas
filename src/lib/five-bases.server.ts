import {z} from "zod";
import {admin} from "./actor.server";
import {membersFor,bundleProgress,BUNDLE_SLUG,D6_SLUG,D6_NAME,BUNDLE_NAME,isBundle} from "./five-bases";
import {getAdapter} from "./providers/registry.server";
import {createDbStore} from "./consultation-store.server";
import {situacaoToStatus,type ConsultationStatus} from "./consultation-state";
import {maskedCompatible} from "./consultation-engine";
import type {ProviderConsultation,SubmitInput} from "./providers/types";
const row=z.object({slug:z.string(),label:z.string(),status:z.string(),protocol:z.string().nullable(),result:z.unknown(),updated_at:z.string()});
type Component=z.infer<typeof row>;
type Request={id:string;org_id:string;customer_id:string;product_slug:string;environment:string;status:string;document_masked:string;finalidade:string;finalidade_descricao:string|null;autorizacao_enviada:boolean;reconsulta_of:string|null;created_by:string};
async function rpc(name:string,args:Record<string,unknown>){const db=await admin();const {data,error}=await db.rpc(name as never,args as never);if(error)throw Error("Operação composta não confirmada. Revise a solicitação antes de repetir.");return data;}
async function components(id:string):Promise<Component[]>{
 const db=await admin(); const {data,error}=await db.from("bundle_components" as never).select("slug,label,status,protocol,result,updated_at").eq("request_id",id);
 if(error)throw Error("Não foi possível carregar o progresso.");
 return z.array(row).parse(data??[]);
}
export async function getBundleProgress(id:string,slug=BUNDLE_SLUG){const items=await components(id);return { ...bundleProgress(items,slug),items:membersFor(slug).map(b=>({name:b.name,status:items.find(x=>x.slug===b.slug)?.status??"pending"}))};}
function valid(c:ProviderConsultation,r:Request,slug:string,protocol?:string|null){
 return c.teste===true&&(!protocol||c.id===protocol)&&(!c.produto||c.produto.slug===slug)&&(!c.finalidade||c.finalidade===r.finalidade)&&(!c.documentoMascarado||maskedCompatible(c.documentoMascarado,r.document_masked));
}
async function save(id:string,slug:string,status:string,protocol:string|null,result:ProviderConsultation|null){await rpc("tv_bundle_save",{_id:id,_slug:slug,_status:status,_protocol:protocol,_result:result});}
export function consolidateBundle(id:string,rows:readonly Component[],slug=BUNDLE_SLUG,expectedTest=true):ProviderConsultation{
 if(!bundleProgress(rows,slug).ready)throw Error("Cinco resultados completos são necessários.");
 const data=membersFor(slug).map(b=>({name:b.name,value:rows.find(x=>x.slug===b.slug)!.result as ProviderConsultation}));
 if(data.some(x=>!x.value||x.value.teste!==expectedTest))throw Error("Resultado ausente.");
 const allClear=data.every(x=>x.value.situacao==="nada_consta");
 const titulares=[...new Set(data.map(x=>x.value.relatorio?.titular).filter((x):x is string=>Boolean(x)))];
 return {id:"bundle-"+id,produto:{slug,nome:slug===D6_SLUG?D6_NAME:BUNDLE_NAME},tipoDocumento:null,documentoMascarado:null,situacao:allClear?"nada_consta":"concluida",precoCentavos:null,criadoEm:null,concluidoEm:null,finalidade:null,mensagem:null,teste:expectedTest,temPdf:false,
 relatorio:{titular:titulares.length===1?titulares[0]!:null,veredito:{tom:"neutro",titulo:allClear?"Nada consta nas cinco consultas":slug===D6_SLUG?"Seis bases cobertas em cinco consultas":"Cinco bases consultadas",texto:slug===D6_SLUG?"SPC e Serasa são consultados conjuntamente; resultados não separados quando a fonte não discrimina. Valores e ocorrências não foram somados entre bases.":"Resultados apresentados separadamente. SPC/Serasa pode repetir registros da Serasa; valores e ocorrências não foram somados entre bases."},score:null,
 indicadores:data.flatMap(x=>[{rotulo:x.name,valor:x.value.situacao==="nada_consta"?"Nada consta":x.value.relatorio?.veredito?.titulo??"Consulta concluída"},...(x.value.relatorio?.indicadores??[]).map(i=>({...i,rotulo:x.name+" — "+i.rotulo}))]),
 tabelas:data.flatMap(x=>(x.value.relatorio?.tabelas??[]).map(t=>({...t,titulo:x.name+" — "+t.titulo})))},
 diagnostico:data.map(x=>({base:x.name,veredito:x.value.relatorio?.veredito??null,score:x.value.relatorio?.score??null,diagnostico:x.value.diagnostico??null}))};
}
export async function advanceBundle(r:Request,actorId:string,retentionDays:number):Promise<{status:ConsultationStatus;message:string}>{
 if(!isBundle(r.product_slug)||r.environment!=="test")throw Error("Consulta composta indisponível.");
 if(!["reserved","submitted","processing","reconciliation_required"].includes(r.status))return {status:r.status as ConsultationStatus,message:"Sem atualização necessária."};
 const db=await admin();
 const adapter=getAdapter("partnerhub","test");
 const claim=await rpc("tv_bundle_claim",{_id:r.id});
 if(claim){
  const c=row.parse(claim);
  // The document comes only from the already scoped parent. Never from a new browser parameter.
  const {data:customer,error}=await db.from("customer_records").select("document_canonical,is_sandbox").eq("id",r.customer_id).eq("org_id",r.org_id).single();
  if(error||!customer?.is_sandbox)throw Error("Documento de teste indisponível.");
  const input:SubmitInput={produto:c.slug,documento:customer.document_canonical,finalidade:r.finalidade as SubmitInput["finalidade"],...(r.finalidade==="outra"&&r.finalidade_descricao?{finalidadeDescricao:r.finalidade_descricao}:{}),...(r.autorizacao_enviada?{autorizacao:true}:{}),permitirRepetida:false};
  try{
   const res=await adapter.submit(input);
   if(res.ok&&valid(res.data,r,c.slug))await save(r.id,c.slug,situacaoToStatus(res.data.situacao),res.data.id,res.data);
   else await save(r.id,c.slug,!res.ok&&[400,401,402,404,429].includes(res.status??0)?"failed":"ambiguous",null,null);
  }catch{await save(r.id,c.slug,"ambiguous",null,null);}
 }else{
  const items=await components(r.id);
  const c=items.find(x=>x.status==="processing"&&x.protocol&&Date.now()-Date.parse(x.updated_at)>5000);
  if(c?.protocol){
   const res=await adapter.getConsultation(c.protocol);
   if(res.ok&&valid(res.data,r,c.slug,c.protocol))await save(r.id,c.slug,situacaoToStatus(res.data.situacao),res.data.id,res.data);
  }
 }
 const items=await components(r.id),p=bundleProgress(items,r.product_slug);
 if(p.ready){
  const report=consolidateBundle(r.id,items,r.product_slug),store=createDbStore(actorId,retentionDays);
  if(!store.finalize)throw Error("Finalização indisponível.");
  const status=report.situacao==="nada_consta"?"no_records":"success";
  await store.finalize(r.id,status,{protocol:report.id,situacao:report.situacao},report);
  return {status,message:"Diagnóstico composto concluído."};
 }
 if(p.review){
  const {error}=await db.from("consultation_requests").update({status:"reconciliation_required",provider_message:"Diagnóstico composto em revisão; reserva mantida."}).eq("id",r.id).in("status",["reserved","submitted","processing"]);
  if(error)throw Error("Falha ao registrar revisão.");
  await createDbStore(actorId,retentionDays).openReconciliation(r.id,"Consulta composta exige revisão de uma ou mais bases. Não reenviar ou liberar sem reconciliar os custos.");
  return {status:"reconciliation_required",message:"Uma ou mais bases exigem revisão. Nenhuma nova cobrança automática."};
 }
 return {status:"processing",message:"Diagnóstico em andamento."};
}
