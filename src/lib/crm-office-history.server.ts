import {admin,loadActor} from "./actor.server";
import {officeIdentityProof,verifyBridge} from "./crm-bridge.server";
import {listRealPilotOrders} from "./real-pilot.server";
const CRM_ORG="f8fe3549-4229-4de7-b363-9f4a34a284fd";

/** Resolve the existing, independently confirmed local administrator.
 * No automatic creation or account reassignment; ambiguity denies access.
 */
export async function resolveOfficeOwner(identity:string){
 const db=await admin();
 const {data:org,error:orgError}=await db.from("orgs").select("id").eq("slug","tvbancario").single();
 if(orgError||!org)throw Error("Organização indisponível.");
 const {data:members,error}=await db.from("memberships").select("user_id").eq("org_id",org.id).eq("role","admin").eq("active",true).is("revoked_at",null).limit(101);
 if(error||!members||members.length>100)throw Error("Vínculo indisponível.");
 const matches:string[]=[];
 for(const member of members){
  const {data,error:authError}=await db.auth.admin.getUserById(member.user_id);
  if(authError)throw Error("Não foi possível validar identidade.");
  const user=data.user;
  if(user?.email&&user.email_confirmed_at&&await officeIdentityProof(user.email)===identity)matches.push(member.user_id);
 }
 if(matches.length!==1)return null;
 const actor=await loadActor(matches[0]!);
 if(!actor||actor.role!=="admin"||actor.orgId!==org.id)return null;
 return {userId:actor.userId,orgId:actor.orgId};
}

export async function receiveOfficeHistory(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 if(new URL(request.url).origin!=="https://consultas.tvbancario.com.br")return reply(403,{ok:false});
 let identity:string;
 try{
  const header=request.headers.get("authorization")??"";
  if(!header.startsWith("Bearer "))return reply(403,{ok:false});
  const claim=await verifyBridge(header.slice(7),"crm","consultas","office-history");
  if(claim.partner!==CRM_ORG||!claim.identity)return reply(403,{ok:false});
  identity=claim.identity;
 }catch{return reply(403,{ok:false});}
 try{
  const owner=await resolveOfficeOwner(identity);
  if(!owner)return reply(403,{ok:false});
  const orders=await listRealPilotOrders(owner);
  return reply(200,{ok:true,orders});
 }catch{return reply(503,{ok:false});}
}
