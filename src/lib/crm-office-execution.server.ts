import {z} from "zod";
import {admin} from "./actor.server";
import {verifyBridge,officePayloadHash} from "./crm-bridge.server";
import {resolveOfficeOwner} from "./crm-office-history.server";
import {beginRealPilot,advanceRealPilot,realPilotStatus} from "./real-pilot.server";
import {officeOriginAllowed} from "./crm-office-origin.server";
const CRM_ORG="f8fe3549-4229-4de7-b363-9f4a34a284fd";
const slug=z.enum(["diagnostico-seis-bases","rating","spc-brasil","boa-vista","quod","cenprot","cadin"]);
const start=z.object({slug,document:z.string().max(20),authorizationRef:z.string().trim().min(10).max(200),attempt:z.string().uuid(),expectedCost:z.number().int().min(1).max(100000),confirmRealCharge:z.literal(true),confirmAuthorization:z.literal(true)}).strict();
const identifier=z.object({id:z.string().uuid()}).strict();
type Operation="start"|"status"|"progress";
async function readBody(request:Request){
 const reader=request.body?.getReader();
 if(!reader)throw Error("Missing body");
 const decoder=new TextDecoder("utf-8",{fatal:true});
 let text="",size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096)throw Error("Body too large");text+=decoder.decode(value,{stream:true});}
  return text+decoder.decode();
 }finally{await reader.cancel().catch(()=>{});}
}
export async function receiveOfficeOperation(request:Request,operation:Operation){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 if(!officeOriginAllowed(request))return reply(403,{ok:false});
 let claim,body:unknown;
 try{
  const header=request.headers.get("authorization")??"";
  if(!header.startsWith("Bearer "))return reply(403,{ok:false});
  const purpose=operation==="start"?"office-start":operation==="status"?"office-status":"office-progress";
  claim=await verifyBridge(header.slice(7),"crm","consultas",purpose);
  if(claim.partner!==CRM_ORG||!claim.officeAccess||!claim.payloadHash)return reply(403,{ok:false});
  const raw=await readBody(request);
  if(await officePayloadHash(raw)!==claim.payloadHash)return reply(403,{ok:false});
  body=JSON.parse(raw);
 }catch{return reply(403,{ok:false});}
 try{
  const owner=await resolveOfficeOwner(claim);
  if(!owner)return reply(403,{ok:false});
  if(operation==="status"){
   const parsed=identifier.parse(body);
   return reply(200,{ok:true,order:await realPilotStatus(owner,parsed.id)});
  }
  // Consume each write assertion before invoking any operation. New assertions still use the same persistent attempt/order.
  const data=operation==="start"?start.parse(body):identifier.parse(body);
  const db=await admin();
  const {data:consumed,error}=await db.rpc("tv_crm_sso_consume" as never,{_nonce:claim.nonce,_expires:new Date(claim.exp*1000).toISOString()} as never);
  if(error||consumed!==true)return reply(403,{ok:false});
  if(operation==="start"&&"slug" in data)return reply(200,{ok:true,...await beginRealPilot(owner,data)});
  if(operation==="progress"&&"id" in data)return reply(200,{ok:true,order:await advanceRealPilot(owner,data.id)});
  return reply(400,{ok:false});
 }catch{return reply(409,{ok:false});}
}
