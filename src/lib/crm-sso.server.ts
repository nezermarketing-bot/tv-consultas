import {z} from "zod";
import {createClient} from "@supabase/supabase-js";
import {admin} from "./actor.server";
import {freshClaim,signBridge,verifyBridge} from "./crm-bridge.server";
const linkSchema=z.object({crm_user_id:z.string().uuid(),crm_partner_id:z.string().uuid(),local_user_id:z.string().uuid(),org_id:z.string().uuid(),partner_account_id:z.string().uuid()});
export async function getCrmLink(localUserId:string){
 const db=await admin();const {data,error}=await db.from("crm_partner_links" as never).select("*").eq("local_user_id",localUserId).maybeSingle();
 if(error)throw Error("Não foi possível verificar vínculo CRM.");return data?linkSchema.parse(data):null;
}
async function crmActive(user:string,partner:string){
 const token=await signBridge(freshClaim("consultas","crm","status",user,partner));
 const res=await fetch("https://crm.tvbancario.com.br/api/tv-consultas/partner-status",{method:"POST",redirect:"manual",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+token}});
 if(!res.ok)return false;return z.object({active:z.literal(true)}).safeParse(await res.json()).success;
}
export async function verifyLocalCrmPartner(user:string,org:string,partner:string){
 const l=await getCrmLink(user);
 if(!l)return process.env["TV_CONSULTAS_CRM_SSO_REQUIRED"]!=="true";
 return l.org_id===org&&l.partner_account_id===partner&&await crmActive(l.crm_user_id,l.crm_partner_id);
}
export async function exchangeCrmAssertion(request:Request):Promise<Response>{
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 if(request.headers.get("origin")!=="https://consultas.tvbancario.com.br")return reply(403,{ok:false});
 try{
  if(!request.body)return reply(400,{ok:false});
  const reader=request.body.getReader();let raw="",size=0;const decoder=new TextDecoder();
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192)return reply(413,{ok:false});raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
  const {assertion}=z.object({assertion:z.string().max(4096)}).strict().parse(JSON.parse(raw));
  const c=await verifyBridge(assertion,"crm","consultas","login");
  if(!await crmActive(c.sub,c.partner))return reply(403,{ok:false});
  const db=await admin();const {data:consumed,error}=await db.rpc("tv_crm_sso_consume" as never,{_nonce:c.nonce,_expires:new Date(c.exp*1000).toISOString()} as never);
  if(error||consumed!==true)return reply(403,{ok:false});
  const alias="crm-"+c.sub+"@auth.consultas.tvbancario.com.br";
  const {data:found,error:lookupError}=await db.from("crm_partner_links" as never).select("*").eq("crm_user_id",c.sub).maybeSingle();
  if(lookupError)throw Error("Vínculo indisponível.");
  let localId:string;
  if(found){const l=linkSchema.parse(found);if(l.crm_partner_id!==c.partner)throw Error("Vínculo divergente.");localId=l.local_user_id;}
  else{
   const created=await db.auth.admin.createUser({email:alias,email_confirm:true,app_metadata:{tv_crm_sso:true,crm_user_id:c.sub},user_metadata:{full_name:c.name??"Parceiro CRM"}});
   if(created.error||!created.data.user)throw Error("Não foi possível criar vínculo exclusivo. Solicite revisão.");
   localId=created.data.user.id;
   const provision=await db.rpc("tv_crm_sso_provision" as never,{_crm_user:c.sub,_crm_partner:c.partner,_local_user:localId,_name:c.name??"Parceiro CRM"} as never);
   if(provision.error)throw Error("Provisionamento não confirmado.");
  }
  const {data:u,error:userError}=await db.auth.admin.getUserById(localId);
  if(userError||u.user?.email!==alias||u.user?.app_metadata["tv_crm_sso"]!==true||u.user?.app_metadata["crm_user_id"]!==c.sub)throw Error("Identidade divergente.");
  const linked=await getCrmLink(localId);
  if(!linked||!await verifyLocalCrmPartner(localId,linked.org_id,linked.partner_account_id))throw Error("Vínculo inválido.");
  // Generate a local magic link without sending an email; never use or return the CRM credentials.
  const generated=await db.auth.admin.generateLink({type:"magiclink",email:alias});
  if(generated.error||generated.data.user.id!==localId)throw Error("Sessão indisponível.");
  const url=process.env["SUPABASE_URL"],key=process.env["SUPABASE_PUBLISHABLE_KEY"];
  if(!url||!key)throw Error("Autenticação indisponível.");
  const local=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>{const headers=new Headers(init?.headers);if(key.startsWith("sb_publishable_")&&headers.get("Authorization")==="Bearer "+key)headers.delete("Authorization");headers.set("apikey",key);return fetch(input,{...init,headers});}}});
  const verified=await local.auth.verifyOtp({token_hash:generated.data.properties.hashed_token,type:"magiclink"});
  if(verified.error||!verified.data.session||verified.data.user?.id!==localId)throw Error("Sessão indisponível.");
  const claims=await local.auth.getClaims(verified.data.session.access_token);
  const sessionId=z.string().uuid().parse(claims.data?.claims["session_id"]);
  if(claims.error)throw Error("Sessão não validada.");
  const sessionWrite=await db.from("crm_sso_sessions" as never).insert({session_id:sessionId,local_user_id:localId,expires_at:new Date(Date.now()+8*3600_000).toISOString()} as never);
  if(sessionWrite.error)throw Error("Sessão não registrada.");
  return reply(200,{access_token:verified.data.session.access_token,refresh_token:verified.data.session.refresh_token});
 }catch{return reply(403,{ok:false});}
}

export async function assertCrmSession(userId:string,sessionId:unknown){
 const link=await getCrmLink(userId);if(!link)return;
 const id=z.string().uuid().safeParse(sessionId);if(!id.success)throw Error("Entre novamente pelo CRM.");
 const db=await admin();const {data,error}=await db.from("crm_sso_sessions" as never).select("session_id").eq("session_id",id.data).eq("local_user_id",userId).gt("expires_at",new Date().toISOString()).maybeSingle();
 if(error||!data)throw Error("Entre novamente pelo CRM.");
}
