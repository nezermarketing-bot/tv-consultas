import { BUNDLE_NAME, D6_NAME, BUNDLE_SLUG, D6_SLUG, membersFor } from "./five-bases";
import type { ReportInput, ReportValue } from "./institutional-report";

type Indicator=ReportInput["indicators"][number];
type Dict={ [key:string]:ReportValue|undefined };
const object=(v:unknown):Dict|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Dict:null;
const str=(v:unknown):string|null=>typeof v==="string"&&v.trim()?v:null;
const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
export type BaseTone="negativo"|"positivo"|"alerta"|"neutro";
const tone=(v:unknown):BaseTone=>v==="positivo"||v==="negativo"||v==="alerta"?v:"neutro";
export interface BaseReport {
 name:string; summary:string; tone:BaseTone; verdictText:string|null;
 indicators:Indicator[]; count:number|null; cents:number|null; protests:Indicator|null;
 score:ReportValue; diagnostic:ReportValue; tables:ReportInput["tables"];
 informed:boolean;
}
/** Parse only the unambiguous provider format, never infer a missing value or aggregate across bases. */
export function parsePendingAmount(value:string):{count:number|null;cents:number|null}{
 const match=value.trim().match(/^(\d+)\s*[·•]\s*R\$\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})$/);
 if(!match)return {count:null,cents:null};
 const count=Number(match[1]),cents=Number(match[2]!.replace(/\./g,"").replace(",",""));
 return Number.isSafeInteger(count)&&Number.isSafeInteger(cents)?{count,cents}:{count:null,cents:null};
}
export const brl=(cents:number)=>"R$ "+(cents/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
export function fiveBaseReport(r:ReportInput):BaseReport[]|null{
 if(r.product!==BUNDLE_NAME&&r.product!==D6_NAME)return null;
 const rows=Array.isArray(r.diagnostic)?r.diagnostic.map(object).filter((v):v is Dict=>v!==null):[];
 return membersFor(r.product===D6_NAME?D6_SLUG:BUNDLE_SLUG).map(b=>{
  const row=rows.find(x=>x["base"]===b.name),v=object(row?.["veredito"]);
  const headline=r.indicators.find(i=>i.rotulo===b.name);
  const indicators=r.indicators.filter(i=>i.rotulo.startsWith(b.name+" — ")).map(i=>({...i,rotulo:i.rotulo.slice(b.name.length+3)}));
  const pending=indicators.find(i=>normal(i.rotulo)==="pendencias financeiras");
  const parsed=pending?parsePendingAmount(pending.valor):{count:null,cents:null};
  const summary=headline?.valor??str(v?.["titulo"])??"Resultado não informado";
  const explicitTone=tone(v?.["tom"]);
  // An explicit "nada consta" is not the same as an absent result.
  const resultTone=explicitTone!=="neutro"?explicitTone:normal(summary)==="nada consta"?"positivo":"neutro";
  return {name:b.name,summary,tone:resultTone,verdictText:str(v?.["texto"]),indicators,...parsed,
   protests:indicators.find(i=>normal(i.rotulo)==="protestos")??null,
   score:row?.["score"]??null,diagnostic:row?.["diagnostico"]??null,
   tables:r.tables.filter(t=>t.titulo.startsWith(b.name+" — ")).map(t=>({...t,titulo:t.titulo.slice(b.name.length+3)})),
   informed:!!headline||!!v||indicators.length>0||r.tables.some(t=>t.titulo.startsWith(b.name+" — "))};
 });
}
export function coverage(bases:BaseReport[]){
 return {informed:bases.filter(b=>b.informed).length,negative:bases.filter(b=>b.tone==="negativo").length,positive:bases.filter(b=>b.tone==="positivo").length,attention:bases.filter(b=>b.tone==="alerta").length,amounts:bases.filter(b=>b.cents!==null).length};
}
