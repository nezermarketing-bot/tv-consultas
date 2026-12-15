import {describe,it,expect} from "vitest";
import {ratingModel,ratingPresentation} from "../lib/rating-report";
import {buildInstitutionalPdf,type ReportInput} from "../lib/institutional-report";
const logo={jpeg:new Uint8Array([255,216,255,217]),width:1,height:1};
const base:ReportInput={product:"Rating",titular:"TITULAR FICTÍCIO QA",document:"***.456.789-**",protocol:"QA-RATING",purpose:"Homologação",date:"10/12/2026",test:true,status:"success",verdict:{tom:"alerta",titulo:"Resultado de teste",texto:"Exemplo sintético, não representa decisão de crédito."},score:{valor:620,maximo:1000},indicators:[{rotulo:"Classificação de risco",valor:"BB"},{rotulo:"Pendências financeiras",valor:"2 registros",tom:"negativo"},{rotulo:"Crédito vencido",valor:"R$ 500,00",tom:"alerta"},{rotulo:"Comprometimento de renda",valor:"35%"},{rotulo:"Renda presumida",valor:"R$ 6.000,00"}],tables:[{titulo:"Registros",colunas:["Credor","Contrato"],linhas:[["EMPRESA FICTÍCIA","QA-CONTRATO-1"]]}],diagnostic:{observacao:"QA-OBSERVACAO"}};
describe("Rating premium",()=>{
 it("uses only explicit class and scale",()=>{
  const m=ratingModel(base);
  expect(m.classLabel).toBe("BB");expect(m.fraction).toBe(.62);expect(m.score).toBe("620");
  const missing=ratingModel({...base,score:620,indicators:[],diagnostic:null});
  expect(missing.classLabel).toBeNull();expect(missing.fraction).toBeNull();
  expect(ratingModel({...base,score:{valor:1200,maximo:1000}}).fraction).toBeNull();
  expect(ratingModel({...base,score:"350 / 1000"}).fraction).toBe(.35);
 });
 it("renders a modern credit map, actual details and sans serif",()=>{
  const pdf=new TextDecoder().decode(buildInstitutionalPdf(base,logo));
  for(const s of ["Resumo executivo","CLASSE DE RATING INFORMADA","Score informado","BACEN / SCR","RESULTADO","620","QA-CONTRATO-1","QA-OBSERVACAO","LGPD"])expect(pdf).toContain(s);
  expect(pdf).not.toContain("/BaseFont /Times-Bold");
  expect(pdf).not.toContain("Crédito Aprovado");
 });
 it("keeps missing information distinct and does not invent a scale",()=>{
  const pdf=new TextDecoder().decode(buildInstitutionalPdf({...base,score:null,indicators:[],verdict:null,tables:[],diagnostic:null},logo));
  expect(pdf).not.toContain("SEM CLASSE");expect(pdf).not.toContain("CLASSE DE RATING INFORMADA");expect(pdf).not.toContain("Posi\\347\\343o na escala informada");expect(pdf).not.toContain("R$ 0,00");
 });
});

describe("commercial Rating report presentation contract",()=>{
 const sample:ReportInput={...base,score:null,indicators:[
  {rotulo:"Nota de risco",valor:"AA • 810 de 1000"},
  {rotulo:"Rating BACEN",valor:"C"},
  {rotulo:"Score SCR BACEN",valor:"740"},
  {rotulo:"Score de risco",valor:"421"},
  {rotulo:"Confiança da nota",valor:"Baixa",tom:"alerta"},
  {rotulo:"Nível de confiança",valor:"Bom"},
  {rotulo:"Negativações",valor:"0"},
  {rotulo:"Crédito sugerido",valor:"R$ 8.000,00"}
 ],tables:[{titulo:"Chance de aprovação por produto",colunas:["Produto","Chance","Situação","Observação"],linhas:[["Cartão de crédito","54%","Média","Apenas estimativa."],["Produto X","110%","Inválido",null]]}]};
 it("keeps the three score concepts and two grades separate",()=>{
  const v=ratingPresentation(sample);
  expect(v.grade).toBe("AA");expect(v.bacen).toBe("C");expect(v.risk).toBe("421");
  expect(v.ratings).toEqual([{label:"Nota de risco calculada",score:{valor:810,maximo:1000,faixa:"AA"}},{label:"Score SCR BACEN",score:{valor:740,maximo:1000}}]);
  expect(v.chances).toEqual([{product:"Cartão de crédito",chance:"54%",value:54,status:"Média",observation:"Apenas estimativa."}]);
  expect(ratingPresentation({...sample,indicators:[{rotulo:"Rating BACEN",valor:"C"}],tables:[]}).grade).toBeNull();
 });
 it("renders known indicators and original tables without inventing other data",()=>{
  const pdf=new TextDecoder().decode(buildInstitutionalPdf(sample,logo));
  for(const t of ["Nota de risco calculada","Score SCR BACEN","810","740","421","Rating BACEN","54%","R$ 8.000,00"])expect(pdf).toContain(t);
  expect(ratingPresentation({...sample,indicators:[],tables:[]}).ratings).toHaveLength(0);
 });
});
