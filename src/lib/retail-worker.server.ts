import {z} from "zod";
import {admin} from "./actor.server";
import {advanceRetailOrder,loadRetailOrder,retailEnabled} from "./retail-orders.server";
async function rpc(name:string,args:Record<string,unknown>){const db=await admin();const {data,error}=await db.rpc(name as never,args as never);if(error)throw Error("Operação de fila não confirmada.");return data;}
export async function sendRetailReadyEmail(id:string){
 const key=process.env["RESEND_API_KEY"],from=process.env["TV_CONSULTAS_RESEND_FROM"];
 if(!key||!from)return false;
 const claimed=await rpc("tv_retail_email_claim",{_id:id});
 if(!claimed)return false;
 const item=z.object({id:z.string().uuid(),email:z.string().email()}).parse(claimed);
 let accepted=false;
 try{
  const link="https://consultas.tvbancario.com.br/?pedido="+item.id;
  const res=await fetch("https://api.resend.com/emails",{method:"POST",redirect:"manual",signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"tv-consultas-retail-"+item.id},body:JSON.stringify({from,to:[item.email],subject:"Seu diagnóstico de teste está pronto | Thiago Vieira Group",html:'<div style="background:#021226;color:#f6f1e7;padding:32px;font-family:Arial,sans-serif"><p style="color:#c8a761">THIAGO VIEIRA GROUP · SOLUÇÕES FINANCEIRAS</p><h1>Seu diagnóstico está disponível.</h1><p>Consulte o relatório de teste na área privada com seu e-mail verificado. Nenhum dado financeiro é enviado por e-mail.</p><p><a href="'+link+'" style="display:inline-block;padding:14px 22px;background:#c8a761;color:#021226;text-decoration:none">Acessar meu diagnóstico</a></p><p>Ambiente de teste. Não utilizar em decisões reais.</p></div>'})});
  accepted=res.ok;
 }catch{/* no blind retry on ambiguous external response */}
 await rpc("tv_retail_email_finish",{_id:id,_status:accepted?"sent":"review"});
 return accepted;
}
export async function runRetailWorker(request:Request){
 const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(request.method!=="POST")return reply(405,{ok:false});
 const secret=process.env["TV_CONSULTAS_WORKER_SECRET"]??"",auth=request.headers.get("authorization")??"";
 if(secret.length<43||auth.length>512)return reply(403,{ok:false});
 // HMAC compares fixed-length digests instead of a timing-sensitive string comparison.
 const enc=new TextEncoder(),k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
 const signature=await crypto.subtle.sign("HMAC",k,enc.encode("Bearer "+secret));
 if(!await crypto.subtle.verify("HMAC",k,signature,enc.encode(auth)))return reply(403,{ok:false});
 if(!retailEnabled())return reply(503,{ok:false});
 const db=await admin();
 const [{data:pending,error:pErr},{data:mail,error:mErr}]=await Promise.all([
  db.from("retail_orders" as never).select("id").in("status",["awaiting_payment","paid","processing"]).order("created_at",{ascending:true}).limit(5),
  db.from("retail_email_outbox" as never).select("order_id").in("status",["pending","sending"]).order("updated_at",{ascending:true}).limit(5)
 ]);
 if(pErr||mErr)return reply(503,{ok:false});
 let progressed=0,sent=0,errors=0;
 for(const {id} of z.array(z.object({id:z.string().uuid()})).parse(pending??[])){try{await advanceRetailOrder(await loadRetailOrder(id));progressed++;}catch{errors++;}}
 for(const {order_id} of z.array(z.object({order_id:z.string().uuid()})).parse(mail??[])){try{if(await sendRetailReadyEmail(order_id))sent++;}catch{errors++;}}
 return reply(200,{ok:true,progressed,sent,errors});
}
