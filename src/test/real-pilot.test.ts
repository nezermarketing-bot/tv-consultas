import {describe,it,expect} from "vitest";
import {exactQuote,validateRealResult} from "@/lib/real-pilot.server";
import {D6_MEMBERS,D6_SLUG} from "@/lib/five-bases";
import type {ProviderConsultation,ProviderProduct} from "@/lib/providers/types";
const p=(slug:string):ProviderProduct=>({slug,nome:slug,categoria:null,descricao:null,documentos:["cpf"],precoCentavos:200,pedeAutorizacao:true});
const result:ProviderConsultation={id:"qa-protocol",produto:{slug:"rating",nome:"Rating"},tipoDocumento:"cpf",documentoMascarado:"***.000.000-**",situacao:"concluida",precoCentavos:2200,criadoEm:null,concluidoEm:null,finalidade:"analise_credito",mensagem:null,relatorio:{titular:"Fixture",veredito:null,score:null,indicadores:[],tabelas:[]},diagnostico:null,temPdf:false,teste:false};
describe("commercial pilot guards (no actual provider calls)",()=>{
 it("quotes exactly the five calls for D6, including CADIN",()=>{
  const products=[...D6_MEMBERS.map(b=>p(b.slug)),p("serasa")];
  expect(exactQuote(products,D6_SLUG,"cpf")).toHaveLength(5);
  expect(exactQuote(products,D6_SLUG,"cpf").map(x=>x.slug)).not.toContain("serasa");
  expect(()=>exactQuote(products.filter(x=>x.slug!=="cadin"),D6_SLUG,"cpf")).toThrow();
  expect(()=>exactQuote([...products,p("quod")],D6_SLUG,"cpf")).toThrow();
  expect(()=>exactQuote(products,D6_SLUG,"cnpj")).toThrow();
 });
 it("rejects incorrect environment, price, purpose, document and protocol",()=>{
  const o={document_canonical:"00000000001",document_type:"cpf" as const},c={slug:"rating",cost_cents:2200,protocol:"qa-protocol"};
  expect(validateRealResult(result,o,c)).toBe(true);
  for(const patch of [{teste:true},{precoCentavos:2201},{finalidade:"outra"},{documentoMascarado:"***.111.000-**"},{documentoMascarado:"***.***.***-**"},{id:"other"},{produto:null},{relatorio:null}]){
   expect(validateRealResult({...result,...patch},o,c)).toBe(false);
  }
 });
});
