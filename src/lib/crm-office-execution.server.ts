import {z} from "zod";
import {admin} from "./actor.server";
import {officePayloadHash} from "./crm-bridge.server";
import {resolveOfficeOwner} from "./crm-office-history.server";
import {beginRealPilot,advanceRealPilot,realPilotStatus} from "./real-pilot.server";
import {verifyOfficeRequest,officeDenied} from "./crm-office-auth.server";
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
 const purpose=operation==="start"?"office-start":operation==="status"?"office-status":"office-progress";
 const verified=await verifyOfficeRequest(request,purpose);
 if("response" in verified)return verified.response;
 const {claim}=verified;
 let body:unknown;
 try{
  if(!claim.payloadHash)return officeDenied("payload");
  // Read-only order lookup travels without a request body, just like overview/history.
  // The ID is still bound to the signed SHA-256 payload. Legacy body transport remains supported.
  const lookup=operation==="status"?request.headers.get("x-tv-office-order"):null;
  const raw=lookup!==null?JSON.stringify(identifier.parse({id:lookup})):await readBody(request);
  if(await officePayloadHash(raw)!==claim.payloadHash)return officeDenied("payload");
  body=JSON.parse(raw);
 }catch{return officeDenied("payload");}
 try{
  const owner=await resolveOfficeOwner(claim);
  if(!owner)return officeDenied("master");
  if(operation==="status"){
   const parsed=identifier.parse(body);
   return reply(200,{ok:true,order:await realPilotStatus(owner,parsed.id)});
  }
  // Consume each write assertion before invoking any operation. New assertions still use the same persistent attempt/order.
  const data=operation==="start"?start.parse(body):identifier.parse(body);
  const db=await admin();
  const {data:consumed,error}=await db.rpc("tv_crm_sso_consume" as never,{_nonce:claim.nonce,_expires:new Date(claim.exp*1000).toISOString()} as never);
  if(error||consumed!==true)return officeDenied("replay");
  if(operation==="start"&&"slug" in data)return reply(200,{ok:true,...await beginRealPilot(owner,data)});
  if(operation==="progress"&&"id" in data)return reply(200,{ok:true,order:await advanceRealPilot(owner,data.id)});
  return reply(400,{ok:false});
 }catch(error){
  // Only allowlisted, confirmed start rejections may unlock the user's intent.
  const reason=error instanceof Error?error.message:"";
  const denial=operation==="status"?"order-read":operation==="start"&&reason==="OFFICE_START_REVIEW"?"start-review":operation==="start"&&reason==="OFFICE_START_RECENT"?"start-recent":operation==="start"&&reason==="OFFICE_START_ACTIVE"?"start-active":operation==="start"&&reason==="OFFICE_START_REJECTED"?"start-rejected":"operation";
  return Response.json({ok:false},{status:409,headers:{"Cache-Control":"private, no-store","X-TV-Office-Denial":denial}});
 }
}
