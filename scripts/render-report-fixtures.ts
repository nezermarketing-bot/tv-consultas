import { BUNDLE_NAME, BUNDLE_MEMBERS, D6_NAME, D6_MEMBERS } from "../src/lib/five-bases";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { buildInstitutionalPdf, GROUP_LOGO_DATA_URL, type ReportInput } from "../src/lib/institutional-report";

// Amostras fictícias; marca oficial incorporada, sem requisições externas.
const source=Buffer.from(GROUP_LOGO_DATA_URL.split(",")[1]!,"base64");
const jpeg=execFileSync("convert",["webp:-","-background","#021226","-alpha","remove","-alpha","off","-resize","1200x1200>","-quality","96","jpeg:-"],{input:source});
const dims=execFileSync("identify",["-format","%w %h","jpeg:-"],{input:jpeg}).toString().trim().split(" ").map(Number);
const logo={jpeg:new Uint8Array(jpeg),width:dims[0]!,height:dims[1]!};
const base:ReportInput={product:"Diagnóstico Nacional de Dívidas",titular:"PESSOA FICTÍCIA PARA HOMOLOGAÇÃO",document:"***.456.789-**",protocol:"QA-001",purpose:"Análise de crédito",date:"09/12/2026, 15:36",test:true,status:"success",verdict:{tom:"negativo",titulo:"2 restrições financeiras",texto:"Foram identificadas duas pendências financeiras, no valor informado de R$ 1.850,40."},score:{valor:650},indicators:[{rotulo:"Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"},{rotulo:"Protestos",valor:"Nada consta",tom:"positivo"}],tables:[{titulo:"Pendências financeiras",colunas:["Data","Credor","Contrato","Valor"],linhas:[["15/03/2025","EMPRESA FICTÍCIA S.A.","TESTE-0001","R$ 1.200,00"],["02/08/2025","LOJA FICTÍCIA LTDA","TESTE-0002","R$ 650,40"]],total:"R$ 1.850,40"}],diagnostic:null};
const five:ReportInput={...base,product:BUNDLE_NAME,protocol:"QA-5-BASES",score:null,tables:[],verdict:{tom:"neutro",titulo:"Cinco bases consultadas",texto:"Não somar valores entre bases."},indicators:BUNDLE_MEMBERS.flatMap(b=>[{rotulo:b.name,valor:"2 restrições financeiras"},{rotulo:b.name+" — Pendências financeiras",valor:"2 · R$ 1.850,40",tom:"negativo"},{rotulo:b.name+" — Protestos",valor:"Nada consta",tom:"positivo"}]),diagnostic:BUNDLE_MEMBERS.map(b=>({base:b.name,veredito:{tom:"negativo",titulo:"2 restrições financeiras",texto:"Valor informado: R$ 1.850,40."},score:null,diagnostico:null}))};
// Synthetic layout test only; no personal or financial records from reference PDFs.
const rating:ReportInput={...base,product:"Rating",protocol:"QA-RATING-001",score:{valor:620,maximo:1000},verdict:{tom:"alerta",titulo:"Classificação de risco BB",texto:"Score informado de 620 em uma escala de 0 a 1.000."},indicators:[{rotulo:"Classificação de risco",valor:"BB"},{rotulo:"Pendências financeiras",valor:"2 registros",tom:"negativo"},{rotulo:"Protestos",valor:"Nada consta",tom:"positivo"},{rotulo:"Crédito a vencer",valor:"R$ 8.500,00"},{rotulo:"Crédito vencido",valor:"R$ 500,00",tom:"alerta"},{rotulo:"Comprometimento de renda",valor:"35%"},{rotulo:"Renda presumida",valor:"R$ 6.000,00"},{rotulo:"Capacidade de pagamento",valor:"R$ 900,00"},{rotulo:"Pontualidade de pagamento",valor:"82%"}],diagnostic:null};
// Distinct synthetic returns: three negative and two positive. Never use real identifiers.
const d6Rows=[
 {tone:"negativo",title:"2 restrições financeiras",amount:"2 · R$ 1.850,40",text:"Duas pendências financeiras registradas.",rows:[["15/03/2025","EMPRESA FICTÍCIA A S.A.","CT-0001","R$ 1.200,00"],["02/08/2025","LOJA FICTÍCIA B LTDA","CT-0002","R$ 650,40"]]},
 {tone:"negativo",title:"1 restrição financeira",amount:"1 · R$ 480,00",text:"Uma pendência financeira registrada.",rows:[["10/06/2025","EMPRESA FICTÍCIA C LTDA","CT-0003","R$ 480,00"]]},
 {tone:"positivo",title:"Nada consta",amount:"0 · R$ 0,00",text:"Nenhuma pendência financeira localizada.",rows:[]},
 {tone:"positivo",title:"Nada consta",amount:"0 · R$ 0,00",text:"Nenhum protesto localizado.",rows:[]},
 {tone:"negativo",title:"1 registro",amount:"1 · R$ 320,00",text:"Um registro de débito informado.",rows:[["21/04/2025","ÓRGÃO FICTÍCIO","CT-0004","R$ 320,00"]]},
] as const;
const d6:ReportInput={...five,product:D6_NAME,protocol:"QA-D6",indicators:D6_MEMBERS.flatMap((b,i)=>{const row=d6Rows[i]!;return [{rotulo:b.name,valor:row.title},{rotulo:b.name+" — Pendências financeiras",valor:row.amount,tom:row.tone}]}),tables:D6_MEMBERS.flatMap((b,i)=>{const row=d6Rows[i]!;return row.rows.length?[{titulo:b.name+" — Registros",colunas:["Data","Credor","Contrato","Valor"],linhas:row.rows.map(v=>[...v])}]:[]}),diagnostic:D6_MEMBERS.map((b,i)=>{const row=d6Rows[i]!;return {base:b.name,veredito:{tom:row.tone,titulo:row.title,texto:row.text},score:i===0?{valor:350,maximo:1000,faixa:"301 e 400"}:i===1?{valor:442,maximo:1000,faixa:"Classe B"}:null,diagnostico:null}})};
const cases:Record<string,ReportInput>={
 "09-d6-premium":d6,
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
