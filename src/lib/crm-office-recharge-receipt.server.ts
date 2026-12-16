import {bridgeSecret} from "./crm-bridge.server";
import {rechargeReceipt,type RechargeReceipt} from "./partnerhub-recharge-contract";
type Scope={sub:string;partner:string};
const encoder=new TextEncoder();
const bytes=(scope:Scope,id:number,amount:number)=>encoder.encode(JSON.stringify(["tv-office-recharge-receipt-v1",scope.sub,scope.partner,id,amount]));
async function key(){return crypto.subtle.importKey("raw",encoder.encode(bridgeSecret()),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
export async function issueRechargeReceipt(scope:Scope,id:number,valorCentavos:number):Promise<RechargeReceipt>{
 const mac=await crypto.subtle.sign("HMAC",await key(),bytes(scope,id,valorCentavos));
 return rechargeReceipt.parse({id,valorCentavos,proof:Array.from(new Uint8Array(mac),v=>v.toString(16).padStart(2,"0")).join("")});
}
export async function verifyRechargeReceipt(scope:Scope,input:unknown):Promise<boolean>{
 const parsed=rechargeReceipt.safeParse(input);if(!parsed.success)return false;
 const {id,valorCentavos,proof}=parsed.data;
 const mac=Uint8Array.from(proof.match(/../g)!,v=>parseInt(v,16));
 return crypto.subtle.verify("HMAC",await key(),mac,bytes(scope,id,valorCentavos));
}
