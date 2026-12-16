import {admin} from "./actor.server";
import {officePayloadHash} from "./crm-bridge.server";
import {verifyOfficeRequest,officeDenied} from "./crm-office-auth.server";
import {resolveOfficeOwner} from "./crm-office-history.server";
import {productionKeyStatus} from "./partnerhub-preflight.server";
import {createPartnerHubAdapter} from "./providers/partnerhub.server";
import {rechargeCreateInput,rechargeReceipt} from "./partnerhub-recharge-contract";
import {issueRechargeReceipt,verifyRechargeReceipt} from "./crm-office-recharge-receipt.server";
type Operation="create"|"status";
async function readBody(request:Request){
 const reader=request.body?.getReader();if(!reader)throw Error("Body ausente.");
 const decoder=new TextDecoder("utf-8",{fatal:true});let size=0,raw="";
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048)throw Error("Body inválido.");raw+=decoder.decode(value,{stream:true});}return raw+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
}
export async function receiveOfficeRecharge(request:Request,operation:Operation){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 const verified=await verifyOfficeRequest(request,operation==="create"?"office-recharge-create":"office-recharge-status");
 if("response" in verified)return verified.response;
 const {claim}=verified;
 try{
  const raw=await readBody(request);
  if(!claim.payloadHash||await officePayloadHash(raw)!==claim.payloadHash)return officeDenied("payload");
  const data=JSON.parse(raw) as unknown;
  const owner=await resolveOfficeOwner(claim);if(!owner)return officeDenied("master");
  if(productionKeyStatus()!=="configurada")return reply(503,{ok:false});
  const adapter=createPartnerHubAdapter(process.env["PARTNER_HUB_PROD_API_KEY"]!);
  if(operation==="create"){
   const input=rechargeCreateInput.safeParse(data);if(!input.success)return officeDenied("payload");
   // Same one-time write assertions as consultations. Provider POST is never retried.
   const db=await admin(),{data:consumed,error}=await db.rpc("tv_crm_sso_consume" as never,{_nonce:claim.nonce,_expires:new Date(claim.exp*1000).toISOString()} as never);
   if(error||consumed!==true)return officeDenied("replay");
   const result=await adapter.createRecharge(input.data.valorCentavos);
   if(!result.ok)return reply(409,{ok:false});
   const receipt=await issueRechargeReceipt(claim,result.data.id,result.data.valorCentavos);
   return reply(201,{ok:true,recharge:result.data,receipt});
  }
  const input=rechargeReceipt.safeParse(data);
  if(!input.success||!await verifyRechargeReceipt(claim,input.data))return officeDenied("payload");
  const result=await adapter.getRecharge(input.data.id,input.data.valorCentavos);
  if(!result.ok)return reply(503,{ok:false});
  return reply(200,{ok:true,recharge:result.data});
 }catch{return reply(409,{ok:false});}
}
