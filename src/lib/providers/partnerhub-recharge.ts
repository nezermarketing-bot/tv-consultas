import {z} from "zod";
import {rechargeId,rechargeAmount,rechargeState,pixPayload,rechargeResult,type RechargeResult} from "../partnerhub-recharge-contract";

// The copy/paste code and explicit expiration are authoritative. A provider may
// return its QR image as raw PNG, a PNG data URL, another image, or omit it.
// Never reject a valid charge solely because the optional presentation image differs.
const providerPix=z.object({
 copiaCola:z.string().trim().min(10).max(4096).regex(/^[\x20-\x7e]+$/),
 qrCodeBase64:z.unknown().optional(),
 expiraEm:z.string().datetime({offset:true}),
}).transform(p=>{
 // Raw markup is not a supported image format and must never be accepted.
 if(typeof p.qrCodeBase64==="string"&&p.qrCodeBase64.trim().startsWith("<"))throw Error("Imagem Pix inválida.");
 const candidate=typeof p.qrCodeBase64==="string"?p.qrCodeBase64.trim().replace(/^data:image\/png;base64,/i,""):undefined;
 const qrCodeBase64=candidate&&candidate.length<=1_000_000&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(candidate)?candidate:undefined;
 return pixPayload.parse({copiaCola:p.copiaCola,expiraEm:p.expiraEm,...(qrCodeBase64?{qrCodeBase64}:{})});
});
const providerCreate=z.object({id:rechargeId,situacao:z.literal("aguardando"),valorCentavos:rechargeAmount,saldo:z.literal("api"),pix:providerPix,pagoEm:z.null().optional(),teste:z.literal(false)});
// GET is documented to return status and pix. Validate identity/environment
// fields when present; use the signed receipt for omitted id/amount.
const providerStatus=z.object({id:rechargeId.optional(),situacao:rechargeState,valorCentavos:rechargeAmount.optional(),saldo:z.literal("api").optional(),pix:providerPix.nullable(),teste:z.literal(false).optional(),pagoEm:z.string().datetime({offset:true}).nullable().optional()});
export function parseCreatedRecharge(raw:unknown,status:number,amount:number):RechargeResult{
 if(status!==201&&status!==200)throw Error("Recarga não confirmada.");
 const r=providerCreate.parse(raw);
 if(r.valorCentavos!==amount)throw Error("Valor da recarga divergente.");
 return rechargeResult.parse(r);
}
export function parseRechargeStatus(raw:unknown,status:number,id:number,amount:number):RechargeResult{
 if(status!==200)throw Error("Estado da recarga não confirmado.");
 const r=providerStatus.parse(raw);
 if((r.id!==undefined&&r.id!==id)||(r.valorCentavos!==undefined&&r.valorCentavos!==amount)||(r.situacao==="pago"&&r.pagoEm===null))throw Error("Recarga divergente.");
 return rechargeResult.parse({...r,id,valorCentavos:amount});
}
