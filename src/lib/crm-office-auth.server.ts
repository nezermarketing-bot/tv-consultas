import {bridgeSecret,verifyBridge,type BridgeClaim} from "./crm-bridge.server";
import {officeOriginAllowed} from "./crm-office-origin.server";
const OFFICE="f8fe3549-4229-4de7-b363-9f4a34a284fd";
type Failure="origin"|"missing"|"signature"|"scope"|"configuration"|"master"|"payload"|"replay";
export function officeDenied(code:Failure){
 return Response.json({ok:false},{status:403,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-TV-Office-Denial":code}});
}
export async function verifyOfficeRequest(request:Request,purpose:BridgeClaim["purpose"]):Promise<{claim:BridgeClaim}|{response:Response}>{
 if(!officeOriginAllowed(request))return {response:officeDenied("origin")};
 // Dedicated application header avoids intermediaries interpreting our signed
 // assertion as a platform-managed bearer JWT. Legacy transport remains valid.
 const dedicated=request.headers.get("x-tv-office-assertion");
 const legacy=request.headers.get("authorization");
 const bearer=legacy?.startsWith("Bearer ")?legacy.slice(7):null;
 if(dedicated&&bearer&&dedicated!==bearer)return {response:officeDenied("signature")};
 const token=dedicated??bearer;
 if(!token)return {response:officeDenied("missing")};
 let secret:string;
 try{secret=bridgeSecret();}catch{return {response:officeDenied("configuration")};}
 let claim:BridgeClaim;
 try{claim=await verifyBridge(token,"crm","consultas",purpose,secret);}catch{return {response:officeDenied("signature")};}
 if(claim.partner!==OFFICE||!claim.officeAccess)return {response:officeDenied("scope")};
 return {claim};
}
