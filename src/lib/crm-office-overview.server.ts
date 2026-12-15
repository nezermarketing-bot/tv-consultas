import {verifyBridge} from "./crm-bridge.server";
import {officeReviewExposure} from "./real-pilot.server";
import {readProductionPreflight} from "./partnerhub-preflight.server";
import {officeOriginAllowed} from "./crm-office-origin.server";
const CRM_ORG="f8fe3549-4229-4de7-b363-9f4a34a284fd";
/** Only a server-to-server, authenticated read. No document, report, payment or execution operation. */
export async function receiveOfficeOverview(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 if(!officeOriginAllowed(request))return reply(403,{ok:false});
 try{
  const header=request.headers.get("authorization")??"";
  if(!header.startsWith("Bearer "))return reply(403,{ok:false});
  // The existing bridge's partner field binds this purpose to the fixed office org, not a partner account.
  const c=await verifyBridge(header.slice(7),"crm","consultas","office-overview");
  if(c.partner!==CRM_ORG||!c.officeAccess)return reply(403,{ok:false});
 }catch{return reply(403,{ok:false});}
 try{
  const data=await readProductionPreflight();
  if(!data.ok)return reply(503,{ok:false});
  let reviewExposureCents=0,executionEnabled=false;
  try{reviewExposureCents=await officeReviewExposure();executionEnabled=true;}catch{/* missing migration: read-only */}
  const available=Math.max(0,data.balanceCents-reviewExposureCents);
  const canAfford=(cost:number|null)=>executionEnabled&&cost!==null&&cost>0&&available>=cost;
  return reply(200,{ok:true,balanceCents:data.balanceCents,reviewExposureCents,products:[
   {slug:"diagnostico-seis-bases",name:"Diagnóstico 6 bases",costCents:data.d6.costCents,documents:data.d6.documents,sufficientBalance:canAfford(data.d6.costCents)},
   {slug:"rating",name:"Rating",costCents:data.rating.costCents,documents:data.rating.documents,sufficientBalance:canAfford(data.rating.costCents)},
   ...data.individual.map(p=>({slug:p.slug,name:p.name,costCents:p.costCents,documents:p.documents,sufficientBalance:canAfford(p.costCents)})),
  ],executionEnabled});
 }catch{return reply(503,{ok:false});}
}
