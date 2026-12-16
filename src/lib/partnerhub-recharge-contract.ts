import {z} from "zod";
export const rechargeId=z.number().int().positive().safe();
export const rechargeAmount=z.number().int().positive().safe();
export const rechargeState=z.enum(["aguardando","pago","expirado","cancelado"]);
export const pixPayload=z.object({
 copiaCola:z.string().min(10).max(4096).regex(/^[\x20-\x7e]+$/),
 qrCodeBase64:z.string().min(12).max(1_000_000).regex(/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/).optional(),
 expiraEm:z.string().datetime({offset:true}),
});
export const rechargeResult=z.object({id:rechargeId,valorCentavos:rechargeAmount,situacao:rechargeState,pix:pixPayload.nullable()})
 .refine(r=>(r.situacao==="aguardando")===(r.pix!==null),"Estado Pix incompatível");
export const rechargeReceipt=z.object({id:rechargeId,valorCentavos:rechargeAmount,proof:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export const rechargeCreateInput=z.object({valorCentavos:rechargeAmount,confirmar:z.literal(true)}).strict();
export type RechargeResult=z.infer<typeof rechargeResult>;
export type RechargeReceipt=z.infer<typeof rechargeReceipt>;
