// Pure verification logic: exact bytes, timestamp tolerance, Web Crypto in Cloudflare.
export async function verifyStripeTestSignature(raw:string,header:string|null,secret:string,now=Date.now()):Promise<boolean>{
 if(!header||!secret.startsWith("whsec_")||header.length>4096)return false;
 const parts=header.split(",").map(x=>x.trim());
 const times=parts.filter(x=>x.startsWith("t="));
 if(times.length!==1)return false;
 const stamp=times[0]!.slice(2);
 if(!/^\d{1,12}$/.test(stamp)||Math.abs(Math.floor(now/1000)-Number(stamp))>300)return false;
 const signatures=parts.filter(x=>x.startsWith("v1=")).map(x=>x.slice(3)).filter(x=>/^[0-9a-f]{64}$/i.test(x));
 if(!signatures.length)return false;
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 for(const signature of signatures){
  const bytes=new Uint8Array(signature.match(/../g)!.map(x=>parseInt(x,16)));
  if(await crypto.subtle.verify("HMAC",key,bytes,enc.encode(stamp+"."+raw)))return true;
 }
 return false;
}
export function checkoutUrl(value:unknown):string{
 if(typeof value!=="string")throw Error("Checkout inválido.");
 const u=new URL(value);
 if(u.protocol!=="https:"||u.hostname!=="checkout.stripe.com"||u.port||u.username||u.password)throw Error("Checkout inválido.");
 return u.href;
}
export const TOPUP_MIN=1000, TOPUP_MAX=1000000;
export function validTopupAmount(n:number){return Number.isSafeInteger(n)&&n>=TOPUP_MIN&&n<=TOPUP_MAX;}
