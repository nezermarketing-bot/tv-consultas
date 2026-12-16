import {describe,it,expect} from "vitest";
import {parseCreatedRecharge,parseRechargeStatus} from "./partnerhub-recharge";
import {createPartnerHubAdapter} from "./partnerhub.server";
const code="0002012600006304ABCD";
const pix={copiaCola:code,qrCodeBase64:"iVBORw0KGgoAAAA",expiraEm:"2026-12-16T15:00:00.000Z"};
const base={id:321,situacao:"aguardando",valorCentavos:5000,saldo:"api",pix,teste:false,criadoEm:"2026-12-16T14:30:00.000Z",pagoEm:null,saldoCentavos:15230};
describe("compatibilidade Pix Partner Hub",()=>{
 it("aceita o retorno documentado de produção",()=>expect(parseCreatedRecharge(base,201,5000).pix?.copiaCola).toBe(code));
 it("normaliza uma imagem PNG em data URL",()=>expect(parseCreatedRecharge({...base,pix:{...pix,qrCodeBase64:"data:image/png;base64,"+pix.qrCodeBase64}},201,5000).pix?.qrCodeBase64).toBe(pix.qrCodeBase64));
 it("mantém código e vencimento se a imagem for omitida ou não for PNG",()=>{
  for(const q of [undefined,null,"data:image/svg+xml;base64,AAAA"]){
   const r=parseCreatedRecharge({...base,pix:{...pix,qrCodeBase64:q}},200,5000);
   expect(r.pix?.copiaCola).toBe(code);expect(r.pix?.qrCodeBase64).toBeUndefined();
  }
 });
 it("não depende de metadados de criação ou saldo atual para apresentar o Pix",()=>expect(parseCreatedRecharge({...base,criadoEm:undefined,saldoCentavos:undefined,pagoEm:undefined},201,5000).id).toBe(321));
 it("rejeita ambiente teste, saldo divergente, valor divergente, vencimento ausente e estado incompatível",()=>{
  for(const patch of [{teste:true},{saldo:"outro"},{valorCentavos:10000},{pix:{...pix,expiraEm:undefined}},{situacao:"pago"}])expect(()=>parseCreatedRecharge({...base,...patch},201,5000)).toThrow();
 });
 it("confirma pagamento apenas por estado pago e Pix nulo",()=>expect(parseRechargeStatus({id:321,valorCentavos:5000,situacao:"pago",pix:null},200,321,5000).situacao).toBe("pago"));
 it("não repete POST ou envia valor em reais",async()=>{
  const calls:string[]=[];
  const adapter=createPartnerHubAdapter("phk_fixture",{fetch:async(url,init)=>{calls.push(String(url));expect(init?.method).toBe("POST");expect(init?.body).toBe(JSON.stringify({valorCentavos:5000}));return new Response(JSON.stringify({...base,pix:{...pix,qrCodeBase64:null}}),{status:201});}});
  const r=await adapter.createRecharge(5000);expect(r.ok).toBe(true);expect(calls).toEqual(["https://partnerhubsolucoes.com.br/api/v1/recargas"]);
 });
});
