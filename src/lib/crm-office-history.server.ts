import {admin,loadActor} from "./actor.server";
import {type BridgeClaim} from "./crm-bridge.server";
import {listRealPilotOrders} from "./real-pilot.server";
import {verifyOfficeRequest,officeDenied} from "./crm-office-auth.server";
const CRM_ORG="f8fe3549-4229-4de7-b363-9f4a34a284fd";
const MASTER_ORG="507f0db1-74a3-4177-a64a-763fa695bc48";
const MASTER_USER="3430b12d-19fb-4094-9d58-7611d7b384b4";
/** The provider credential and existing local master remain fixed; the signed CRM subject is the actual operator. */
export async function resolveOfficeOwner(claim:Pick<BridgeClaim,"partner"|"sub"|"officeAccess">){
 if(claim.partner!==CRM_ORG||!claim.officeAccess)return null;
 const db=await admin();
 const {data:org,error}=await db.from("orgs").select("id").eq("id",MASTER_ORG).eq("slug","tvbancario").single();
 if(error||!org||org.id!==MASTER_ORG)throw Error("Organização mestre indisponível.");
 const actor=await loadActor(MASTER_USER);
 if(!actor||actor.userId!==MASTER_USER||actor.orgId!==MASTER_ORG||actor.role!=="admin")return null;
 const {data:auth,error:authError}=await db.auth.admin.getUserById(MASTER_USER);
 if(authError||!auth.user?.email_confirmed_at)return null;
 return {userId:MASTER_USER,orgId:MASTER_ORG,crmActorId:claim.sub,crmAdmin:claim.officeAccess==="admin"};
}
export async function receiveOfficeHistory(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 const verified=await verifyOfficeRequest(request,"office-history");
 if("response" in verified)return verified.response;
 const {claim}=verified;
 try{
  const owner=await resolveOfficeOwner(claim);
  if(!owner)return officeDenied("master");
  return reply(200,{ok:true,orders:await listRealPilotOrders(owner)});
 }catch{return reply(503,{ok:false});}
}
