import {describe,it,expect} from "vitest";
import {buildInstitutionalPdf,type ReportInput} from "../lib/institutional-report";
import {fiveBaseReport,coverage,parsePendingAmount} from "../lib/five-bases-report";
import {BUNDLE_NAME,BUNDLE_MEMBERS,D6_NAME,D6_MEMBERS} from "../lib/five-bases";

const logo={jpeg:new Uint8Array([255,216,255,217]),width:1,height:1};
const report:ReportInput={product:BUNDLE_NAME,titular:"PESSOA FICTÍCIA DE TESTE",document:"***.456.789-**",protocol:"QA-5-BASES",purpose:"Consulta do próprio titular (teste)",date:"10/12/2026",test:true,status:"success",verdict:{tom:"neutro",titulo:"Cinco bases consultadas",texto:"Não somar valores entre bases."},score:null,indicators:BUNDLE_MEMBERS.flatMap(b=>[{rotulo:b.name,valor:"2 restrições (dados fictícios)"},{rotulo:b.name+" — Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"},{rotulo:b.name+" — Protestos",valor:"Nada consta",tom:"positivo"}]),tables:[],diagnostic:BUNDLE_MEMBERS.map(b=>({base:b.name,veredito:{tom:"negativo",titulo:"2 restrições (dados fictícios)",texto:"Dados fictícios de teste. Somam R$ 1.850,40."},score:null,diagnostico:null}))};
describe("five-base premium report",()=>{
 it("parses only explicit counts and Brazilian currency",()=>{
  expect(parsePendingAmount("2 · R$ 1.850,40")).toEqual({count:2,cents:185040});
  expect(parsePendingAmount("0 · R$ 0,00")).toEqual({count:0,cents:0});
  for(const s of ["Nada consta","R$ 100,00","1.850","2 · R$ 1.85,40","2 · R$ -1,00"])expect(parsePendingAmount(s)).toEqual({count:null,cents:null});
 });
 it("uses independent base results and distinguishes missing from zero",()=>{
  const bases=fiveBaseReport(report)!;
  expect(bases).toHaveLength(5);
  expect(coverage(bases)).toEqual({informed:5,negative:5,positive:0,attention:0,amounts:5});
  expect(bases.every(b=>b.cents===185040&&b.count===2)).toBe(true);
  const absent=fiveBaseReport({...report,indicators:[],diagnostic:null})!;
  expect(coverage(absent)).toEqual({informed:0,negative:0,positive:0,attention:0,amounts:0});
  expect(absent.every(b=>b.cents===null&&b.tone==="neutro")).toBe(true);
 });
 it("renders dashboard, graphics, notices and no raw technical fields or total across bases",()=>{
  const pdf=new TextDecoder().decode(buildInstitutionalPdf(report,logo));
  expect(pdf).toContain("Resumo executivo");
  expect(pdf).toContain("Painel anal");
  expect(pdf).toContain("Matriz de resultados");
  expect(pdf).toContain("Comparativo financeiro por base");
  expect(pdf).toContain("Serasa");
  expect(pdf).toContain("CENPROT");
  expect(pdf).toContain("R$ 1.850,40");
  expect(pdf).not.toContain("R$ 9.252,00");
  expect(pdf).not.toContain("0 / veredito / tom");
  expect(pdf).not.toContain("Score informado pela consulta");
  expect(pdf).toContain("LGPD");
  expect(pdf).toContain("DADOS FICT");
 });
 it("preserves original tables and score when supplied",()=>{
  const pdf=new TextDecoder().decode(buildInstitutionalPdf({...report,tables:[{titulo:"Serasa — Credores",colunas:["Contrato","Valor"],linhas:[["CONTRATO-EXATO","R$ 123,45"]]}],diagnostic:[{base:"Serasa",score:{valor:780,escala:"0 a 1000"},diagnostico:{observacao:"DETALHE-EXATO"}}]},logo));
  expect(pdf).toContain("CONTRATO-EXATO");
  expect(pdf).toContain("780");
  expect(pdf).toContain("DETALHE-EXATO");
 });
 it("keeps the single-product generator independent",()=>expect(fiveBaseReport({...report,product:"Serasa"})).toBeNull());
});

it("D6 keeps five distinct returns and shows six-base map without double-counting",()=>{
 const d6:ReportInput={...report,product:D6_NAME,indicators:D6_MEMBERS.flatMap(b=>[{rotulo:b.name,valor:"Consulta concluída"},{rotulo:b.name+" — Pendências financeiras",valor:"2 · R$ 1.850,40"}]),diagnostic:D6_MEMBERS.map(b=>({base:b.name,veredito:{tom:"negativo",titulo:"Resultado de teste",texto:"Dados fictícios"},score:null,diagnostico:null}))};
 const rows=fiveBaseReport(d6)!;
 expect(rows.map(r=>r.name)).toEqual(D6_MEMBERS.map(b=>b.name));
 expect(rows).toHaveLength(5);
 const pdf=new TextDecoder().decode(buildInstitutionalPdf(d6,logo));
 expect(pdf).toContain("Mapa das seis bases");
 expect(pdf).toContain("CADIN");
 expect(pdf).toContain("SPC + Serasa: um retorno combinado");
 expect(pdf).not.toContain("/BaseFont /Times-Bold");
 expect(pdf).not.toContain("R$ 9.252,00");
});

it("keeps sandbox and commercial PDF page contents identical except the discreet footer",()=>{
 const input:ReportInput={...report,titular:"PESSOA FICTÍCIA",purpose:"Análise de crédito",verdict:{tom:"negativo",titulo:"2 restrições financeiras",texto:"Duas pendências registradas."},product:"SPC/Serasa",indicators:[{rotulo:"Pendências financeiras",valor:"2 · R$ 1.850,40"}],diagnostic:null};
 for(const sample of [input,{...input,product:D6_NAME},{...input,product:BUNDLE_NAME},{...input,product:"Rating"}]){
  const pages=(test:boolean)=>Array.from(new TextDecoder().decode(buildInstitutionalPdf({...sample,test},logo)).matchAll(/stream\n([\s\S]*?)\nendstream/g),m=>m[1]!).slice(1);
  const demo=pages(true),commercial=pages(false);
  expect(demo.length).toBe(commercial.length);
  expect(demo.length).toBeGreaterThan(0);
  for(let i=0;i<demo.length;i++){
   expect(demo[i]).toContain("DADOS FICT");
   expect(commercial[i]).not.toContain("DADOS FICT");
   expect(demo[i]!.split("\n").filter(l=>!l.includes("DADOS FICT")).join("\n")).toBe(commercial[i]);
   expect(demo[i]).not.toContain("AMBIENTE DE TESTE");
   expect(demo[i]).not.toContain("sandbox");
  }
 }
});

it("does not render empty amount columns or generic unavailable cards; keeps zero and explicit scores",()=>{
 const input:ReportInput={...report,product:D6_NAME,indicators:[{rotulo:"SPC/Serasa",valor:"4 restrições"},{rotulo:"SPC/Serasa — Cheques sem fundo",valor:"0",tom:"positivo"},{rotulo:"SPC/Serasa — Valor não informado",valor:"Não informado"}],tables:[{titulo:"SPC/Serasa — Registros",colunas:["Credor","Valor","Campo ausente"],linhas:[["EMPRESA FICTÍCIA","R$ 50,00",null]]}],diagnostic:[{base:"SPC/Serasa",veredito:{tom:"negativo",titulo:"4 restrições",texto:"Registros encontrados"},score:{valor:350,maximo:1000,faixa:"301 e 400"},diagnostico:null}]};
 const pdf=new TextDecoder().decode(buildInstitutionalPdf(input,logo));
 expect(pdf).toContain("350");expect(pdf).toContain("1000");expect(pdf).toContain("301 e 400");
 expect(pdf).toContain("Cheques sem fundo");expect(pdf).toContain("R$ 50,00");
 expect(pdf).not.toContain("Campo ausente");expect(pdf).not.toContain("Comparativo indispon");
 expect(pdf).not.toContain("Valor n\\343o informado");
 expect(pdf).toContain("Sem retorno");
});
