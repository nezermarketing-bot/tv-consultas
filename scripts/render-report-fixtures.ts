import { BUNDLE_NAME, BUNDLE_MEMBERS, D6_NAME, D6_MEMBERS } from "../src/lib/five-bases";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { buildInstitutionalPdf, GROUP_LOGO_DATA_URL, type ReportInput } from "../src/lib/institutional-report";

// Amostras fictícias; marca oficial incorporada, sem requisições externas.
const source=Buffer.from(GROUP_LOGO_DATA_URL.split(",")[1]!,"base64");
const jpeg=execFileSync("convert",["webp:-","-background","#021226","-alpha","remove","-alpha","off","-resize","1200x1200>","-quality","96","jpeg:-"],{input:source});
const dims=execFileSync("identify",["-format","%w %h","jpeg:-"],{input:jpeg}).toString().trim().split(" ").map(Number);
const logo={jpeg:new Uint8Array(jpeg),width:dims[0]!,height:dims[1]!};
const base:ReportInput={product:"Diagnóstico Nacional de Dívidas",titular:"PESSOA FICTÍCIA PARA HOMOLOGAÇÃO",document:"***.456.789-**",protocol:"QA-001",purpose:"Análise de crédito",date:"09/12/2026, 15:36",test:true,status:"success",verdict:{tom:"negativo",titulo:"2 restrições (dados fictícios)",texto:"Demonstração de layout com registros fictícios, sem validade para decisões reais."},score:{valor:650,observacao:"Exemplo fictício"},indicators:[{rotulo:"Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"},{rotulo:"Protestos",valor:"Nada consta",tom:"positivo"}],tables:[{titulo:"Pendências financeiras",colunas:["Data","Credor","Contrato","Valor"],linhas:[["15/03/2025","EMPRESA FICTÍCIA S.A.","TESTE-0001","R$ 1.200,00"],["02/08/2025","LOJA FICTÍCIA LTDA","TESTE-0002","R$ 650,40"]],total:"R$ 1.850,40"}],diagnostic:null};
const five:ReportInput={...base,product:BUNDLE_NAME,protocol:"QA-5-BASES",score:null,tables:[],verdict:{tom:"neutro",titulo:"Cinco bases consultadas",texto:"Não somar valores entre bases."},indicators:BUNDLE_MEMBERS.flatMap(b=>[{rotulo:b.name,valor:"2 restrições (dados fictícios)"},{rotulo:b.name+" — Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"},{rotulo:b.name+" — Protestos",valor:"Nada consta",tom:"positivo"}]),diagnostic:BUNDLE_MEMBERS.map(b=>({base:b.name,veredito:{tom:"negativo",titulo:"2 restrições (dados fictícios)",texto:"Dados fictícios de teste. Somam R$ 1.850,40."},score:null,diagnostico:null}))};
// Synthetic layout test only; no personal or financial records from reference PDFs.
const rating:ReportInput={...base,product:"Rating",protocol:"QA-RATING-001",score:{valor:620,maximo:1000},verdict:{tom:"alerta",titulo:"Resultado ilustrativo de análise",texto:"Exemplo exclusivamente sintético para avaliar o design. Não representa decisão de crédito."},indicators:[{rotulo:"Classificação de risco",valor:"BB"},{rotulo:"Pendências financeiras",valor:"2 registros",tom:"negativo"},{rotulo:"Protestos",valor:"Nada consta",tom:"positivo"},{rotulo:"Crédito a vencer",valor:"R$ 8.500,00"},{rotulo:"Crédito vencido",valor:"R$ 500,00",tom:"alerta"},{rotulo:"Comprometimento de renda",valor:"35%"},{rotulo:"Renda presumida",valor:"R$ 6.000,00"},{rotulo:"Capacidade de pagamento",valor:"R$ 900,00"},{rotulo:"Pontualidade de pagamento",valor:"82%"}],diagnostic:null};
const d6:ReportInput={...five,product:D6_NAME,protocol:"QA-D6",indicators:D6_MEMBERS.flatMap(b=>[{rotulo:b.name,valor:"Consulta concluída"},{rotulo:b.name+" — Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"}]),diagnostic:D6_MEMBERS.map(b=>({base:b.name,veredito:{tom:"negativo",titulo:"Resultado de teste",texto:"Dados sintéticos para homologação."},score:null,diagnostico:null}))};
// Fictional but commercially worded sample. The identical PDF generator handles live data.
const d6Client:ReportInput={...d6,titular:"MARCOS ALMEIDA — TITULAR FICTÍCIO",protocol:"D6-20261210-0001",purpose:"Análise de crédito",date:"10/12/2026, 18:30",verdict:{tom:"neutro",titulo:"Diagnóstico financeiro consolidado",texto:""},indicators:[
 {rotulo:"SPC/Serasa",valor:"Com pendências financeiras"},
 {rotulo:"SPC/Serasa — Pendências financeiras",valor:"2 · R$ 4.850,40",tom:"negativo"},
 {rotulo:"SPC/Serasa — Protestos",valor:"Nada consta",tom:"positivo"},
 {rotulo:"SCPC / Boa Vista",valor:"Com pendências financeiras"},
 {rotulo:"SCPC / Boa Vista — Pendências financeiras",valor:"1 · R$ 1.280,00",tom:"negativo"},
 {rotulo:"QUOD",valor:"Com pendências financeiras"},
 {rotulo:"QUOD — Pendências financeiras",valor:"1 · R$ 890,00",tom:"negativo"},
 {rotulo:"CENPROT",valor:"Nada consta"},
 {rotulo:"CENPROT — Protestos",valor:"Nada consta",tom:"positivo"},
 {rotulo:"CADIN",valor:"Nada consta"},
 {rotulo:"CADIN — Registros",valor:"Nada consta",tom:"positivo"},
 ],tables:[
 {titulo:"SPC/Serasa — Pendências financeiras",colunas:["Data","Credor","Contrato","Valor"],linhas:[["15/03/2025","FINANCEIRA MODELO S.A.","CT-0001","R$ 3.570,40"],["02/08/2025","COMERCIAL MODELO LTDA.","CT-0002","R$ 1.280,00"]],total:"R$ 4.850,40"},
 {titulo:"SCPC / Boa Vista — Pendências financeiras",colunas:["Data","Credor","Contrato","Valor"],linhas:[["02/08/2025","COMERCIAL MODELO LTDA.","CT-0002","R$ 1.280,00"]],total:"R$ 1.280,00"},
 {titulo:"QUOD — Pendências financeiras",colunas:["Data","Credor","Contrato","Valor"],linhas:[["19/09/2025","SERVIÇOS MODELO LTDA.","CT-0003","R$ 890,00"]],total:"R$ 890,00"},
 ],diagnostic:D6_MEMBERS.map((b,i)=>({base:b.name,veredito:{tom:i<3?"negativo":"positivo",titulo:i<3?"Com pendências financeiras":"Nada consta",texto:null},score:null,diagnostico:null}))};
const cases:Record<string,ReportInput>={
 "09-d6-premium":d6,
 "11-d6-experiencia-cliente":d6Client,
 "10-d6-dados-limitados":{...d6,indicators:[],diagnostic:null},
 "07-rating-modern":rating,
 "08-rating-dados-limitados":{...rating,score:null,indicators:[{rotulo:"Pendências financeiras",valor:"2 registros",tom:"negativo"}],tables:[],diagnostic:null},
 "04-cinco-bases-premium":five,
 "05-cinco-bases-incompleto":{...five,indicators:[],diagnostic:null},
 "06-cinco-bases-registros":{...five,tables:[{...base.tables[0]!,titulo:"Serasa — Pendências financeiras"}]},
 "01-diagnostico":base,
 "02-nada-consta":{...base,product:"QUOD",status:"no_records",verdict:null,score:null,indicators:[],tables:[]},
 "03-registros-extensos":{...base,product:"BACEN / SCR",tables:[{...base.tables[0]!,linhas:Array.from({length:90},(_,i)=>["15/03/2025","CREDOR FICTÍCIO "+(i+1),"CONTRATO-"+i,"R$ 1,00"]),total:null}]},
};
mkdirSync("report-preview",{recursive:true});
for(const [name,report] of Object.entries(cases))writeFileSync("report-preview/"+name+".pdf",buildInstitutionalPdf(report,logo));
