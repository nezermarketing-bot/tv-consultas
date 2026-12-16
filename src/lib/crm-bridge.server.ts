// Shared protocol. No password, email, access token or CRM JWT crosses this boundary.
import {z} from "zod";
const uuid=z.string().uuid();
export const claimSchema=z.object({iss:z.enum(["crm","consultas"]),aud:z.enum(["crm","consultas"]),purpose:z.enum(["login","status","office-overview","office-history","office-start","office-status","office-progress","office-recharge-create","office-recharge-status"]),sub:uuid,partner:uuid,nonce:uuid,iat:z.number().int(),exp:z.number().int(),name:z.string().max(200).optional(),identity:z.string().regex(/^[a-f0-9]{64}$/).optional(),payloadHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),officeAccess:z.enum(["staff","admin"]).optional()}).strict();
export type BridgeClaim=z.infer<typeof claimSchema>;
export function bridgeSecret(){const s=process.env["TV_CONSULTAS_CRM_SSO_SECRET"]??"";if(s.length<43)throw Error("Integração CRM ainda não configurada.");return s;}
const enc=new TextEncoder();
function b64(v:Uint8Array){return btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
function decode(s:string){if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error("Token inválido.");return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
async function key(secret:string){return crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
export async function signBridge(claim:BridgeClaim,secret=bridgeSecret()){const p=b64(enc.encode(JSON.stringify(claimSchema.parse(claim))));const mac=await crypto.subtle.sign("HMAC",await key(secret),enc.encode(p));return p+"."+b64(new Uint8Array(mac));}
export async function verifyBridge(token:string,iss:BridgeClaim["iss"],aud:BridgeClaim["aud"],purpose:BridgeClaim["purpose"],secret=bridgeSecret(),now=Math.floor(Date.now()/1000)){
 if(token.length>4096)throw Error("Token inválido.");const parts=token.split(".");if(parts.length!==2)throw Error("Token inválido.");
 const p=parts[0]!,sig=decode(parts[1]!);if(sig.length!==32||!await crypto.subtle.verify("HMAC",await key(secret),sig,enc.encode(p)))throw Error("Token inválido.");
 const c=claimSchema.parse(JSON.parse(new TextDecoder().decode(decode(p))));
 if(c.iss!==iss||c.aud!==aud||c.purpose!==purpose||c.exp<=now||c.iat>now+5||c.iat<now-90||c.exp-c.iat>60||c.exp<=c.iat)throw Error("Token inválido ou expirado.");return c;
}
export function freshClaim(iss:BridgeClaim["iss"],aud:BridgeClaim["aud"],purpose:BridgeClaim["purpose"],sub:string,partner:string,name?:string):BridgeClaim{const iat=Math.floor(Date.now()/1000);return {iss,aud,purpose,sub,partner,nonce:crypto.randomUUID(),iat,exp:iat+45,...(name?{name}:{})};}

/** Purpose-separated proof of a confirmed account address; no plaintext email crosses the bridge. */
export async function officeIdentityProof(email:string,secret=bridgeSecret()){
 const mac=await crypto.subtle.sign("HMAC",await key(secret),enc.encode("tv-office-identity:v1:"+email.trim().toLowerCase()));
 return Array.from(new Uint8Array(mac),v=>v.toString(16).padStart(2,"0")).join("");
}

export async function officePayloadHash(raw:string){
 const digest=await crypto.subtle.digest("SHA-256",enc.encode(raw));
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
}
