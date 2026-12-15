import {describe,it,expect} from "vitest";
import {ratingModel} from "../lib/rating-report";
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
