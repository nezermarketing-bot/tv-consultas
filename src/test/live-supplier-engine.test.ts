import { describe, expect, it, vi } from "vitest";
import { advanceLiveSupplier, classifyLiveResult, quoteLiveD6, type LiveClaim, type LiveQueue } from "@/lib/live-supplier-engine";
import { D6_MEMBERS, D6_SLUG } from "@/lib/five-bases";
import type { ProviderAdapter, ProviderConsultation, ProviderProduct } from "@/lib/providers/types";

const products: ProviderProduct[] = D6_MEMBERS.map(({slug})=>({slug,nome:slug,categoria:null,descricao:null,documentos:["cpf"],precoCentavos:200,pedeAutorizacao:true}));
const claim: LiveClaim = {orderId:"synthetic-order",token:"synthetic-claim",slug:"quod",cost:200,document:"00000000001",protocol:null,action:"submit"};
const result: ProviderConsultation = {id:"synthetic-protocol",produto:{slug:"quod",nome:"Quod"},tipoDocumento:"cpf",documentoMascarado:"***.000.000-**",situacao:"concluida",precoCentavos:200,criadoEm:null,concluidoEm:null,finalidade:"analise_credito",mensagem:null,relatorio:{titular:null,veredito:null,score:null,indicadores:[],tabelas:[]},diagnostico:null,temPdf:false,teste:false};
function harness(c: LiveClaim = claim) {
 const queue: LiveQueue = {claim:vi.fn().mockResolvedValueOnce(c).mockResolvedValue(null),finish:vi.fn().mockResolvedValue(undefined)};
 const provider: ProviderAdapter = {id:"mock",supportsAlphanumericCnpj:false,
 listProducts:vi.fn().mockResolvedValue({ok:true,status:200,data:products,retryAfter:null}),
 getBalance:vi.fn().mockResolvedValue({ok:true,status:200,data:{saldoCentavos:1000},retryAfter:null}),
 submit:vi.fn().mockResolvedValue({ok:true,status:201,data:result,retryAfter:null}),
 getConsultation:vi.fn().mockResolvedValue({ok:true,status:200,data:result,retryAfter:null}),
 listConsultations:vi.fn(),getPdf:vi.fn()};
 return {queue,provider};
}
describe("commercial D6 supplier engine (mock only)",()=>{
 it("quotes exactly five distinct calls and validates cost and available balance",()=>{
  expect(quoteLiveD6(D6_SLUG,products,1000,1000)).toHaveLength(5);
  for(const items of [products.slice(1),[...products,products[0]!]]) expect(()=>quoteLiveD6(D6_SLUG,items,1000,1000)).toThrow();
  expect(()=>quoteLiveD6(D6_SLUG,products,999,1000)).toThrow();
  expect(()=>quoteLiveD6(D6_SLUG,products,1000,999)).toThrow();
  expect(()=>quoteLiveD6("rating",products,1000,1000)).toThrow();
 });
 it("rejects wrong environment, cost, purpose, product, protocol and document",()=>{
  expect(classifyLiveResult(result,claim).status).toBe("success");
  for(const patch of [{teste:true},{precoCentavos:201},{finalidade:"outra"},{produto:null},{documentoMascarado:"***.111.000-**"},{relatorio:null}])
   expect(classifyLiveResult({...result,...patch},claim).status).toBe("review");
  expect(classifyLiveResult(result,{...claim,protocol:"other"}).status).toBe("review");
 });
 it("does not submit twice on an uncertain response",async()=>{
  const {queue,provider}=harness();
  vi.mocked(provider.submit).mockRejectedValueOnce(new Error("timeout"));
  await advanceLiveSupplier(queue,provider);
  expect(queue.finish).toHaveBeenCalledWith(claim,expect.objectContaining({status:"review",reason:"submit_unconfirmed"}));
  expect(await advanceLiveSupplier(queue,provider)).toBe(false);
  expect(provider.submit).toHaveBeenCalledTimes(1);
 });
 it("preflight failure stops the paid call",async()=>{
  const {queue,provider}=harness();
  vi.mocked(provider.getBalance).mockResolvedValueOnce({ok:true,status:200,data:{saldoCentavos:0},retryAfter:null});
  await advanceLiveSupplier(queue,provider);
  expect(provider.submit).not.toHaveBeenCalled();
  expect(queue.finish).toHaveBeenCalledWith(claim,expect.objectContaining({status:"review",reason:"preflight_failed"}));
 });
 it("polls existing protocol without a fresh submission",async()=>{
  const c:LiveClaim={...claim,action:"poll",protocol:result.id};
  const {queue,provider}=harness(c);
  await advanceLiveSupplier(queue,provider);
  expect(provider.getConsultation).toHaveBeenCalledWith(result.id);
  expect(provider.submit).not.toHaveBeenCalled();
  expect(queue.finish).toHaveBeenCalledWith(c,expect.objectContaining({status:"success",protocol:result.id}));
 });
 it("surfaces a database save failure without retrying the supplier",async()=>{
  const {queue,provider}=harness();
  vi.mocked(queue.finish).mockRejectedValueOnce(new Error("database unavailable"));
  await expect(advanceLiveSupplier(queue,provider)).rejects.toThrow("database unavailable");
  expect(provider.submit).toHaveBeenCalledTimes(1);
  expect(queue.finish).toHaveBeenCalledTimes(1);
 });
});
