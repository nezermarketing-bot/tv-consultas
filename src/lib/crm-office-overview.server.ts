import {verifyOfficeRequest} from "./crm-office-auth.server";
import {officeReviewExposure} from "./real-pilot.server";
import {readProductionPreflight} from "./partnerhub-preflight.server";
/** Only a server-to-server, authenticated read. No document, report, payment or execution operation. */
export async function receiveOfficeOverview(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 const verified=await verifyOfficeRequest(request,"office-overview");
 if("response" in verified)return verified.response;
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
