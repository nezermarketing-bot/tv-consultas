import {z} from "zod";
import {rechargeId,rechargeAmount,rechargeState,pixPayload,rechargeResult,type RechargeResult} from "../partnerhub-recharge-contract";
const providerCreate=z.object({id:rechargeId,situacao:z.literal("aguardando"),valorCentavos:rechargeAmount,saldo:z.literal("api"),pix:pixPayload,criadoEm:z.string().datetime({offset:true}),pagoEm:z.null(),saldoCentavos:z.number().int().nonnegative().safe(),teste:z.literal(false)});
// GET is documented to return status and pix. Validate any identity/environment
// fields the provider includes; use the signed receipt for omitted id/amount.
const providerStatus=z.object({id:rechargeId.optional(),situacao:rechargeState,valorCentavos:rechargeAmount.optional(),saldo:z.literal("api").optional(),pix:pixPayload.nullable(),teste:z.literal(false).optional(),pagoEm:z.string().datetime({offset:true}).nullable().optional(),saldoCentavos:z.number().int().nonnegative().safe().optional()});
export function parseCreatedRecharge(raw:unknown,status:number,amount:number):RechargeResult{
 if(status!==201)throw Error("Recarga não confirmada.");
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
