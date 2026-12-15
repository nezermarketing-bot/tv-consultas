import {verifyBridge} from "./crm-bridge.server";
import {readProductionPreflight} from "./partnerhub-preflight.server";
const CRM_ORG="f8fe3549-4229-4de7-b363-9f4a34a284fd";
/** Only a server-to-server, authenticated read. No document, report, payment or execution operation. */
export async function receiveOfficeOverview(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 if(new URL(request.url).origin!=="https://consultas.tvbancario.com.br")return reply(403,{ok:false});
 try{
  const header=request.headers.get("authorization")??"";
  if(!header.startsWith("Bearer "))return reply(403,{ok:false});
  // The existing bridge's partner field binds this purpose to the fixed office org, not a partner account.
  const c=await verifyBridge(header.slice(7),"crm","consultas","office-overview");
  if(c.partner!==CRM_ORG)return reply(403,{ok:false});
 }catch{return reply(403,{ok:false});}
 try{
  const data=await readProductionPreflight();
  if(!data.ok)return reply(503,{ok:false});
  return reply(200,{ok:true,balanceCents:data.balanceCents,products:[
   {slug:"diagnostico-seis-bases",name:"Diagnóstico 6 bases",costCents:data.d6.costCents,documents:data.d6.documents,sufficientBalance:data.d6.sufficientBalance},
   {slug:"rating",name:"Rating",costCents:data.rating.costCents,documents:data.rating.documents,sufficientBalance:data.rating.sufficientBalance},
  ],executionEnabled:false});
 }catch{return reply(503,{ok:false});}
}
