import type {ReportInput,ReportValue} from "./institutional-report";
type Indicator=ReportInput["indicators"][number];
const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export const isRating=(r:ReportInput)=>/^rating(?:\b|$)/i.test(r.product.trim());
const obj=(v:ReportValue|undefined):{[key:string]:ReportValue|undefined}|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v:null;
const scalar=(v:unknown):string|null=>typeof v==="number"&&Number.isFinite(v)?String(v):typeof v==="string"&&v.trim()?v.trim():null;
function explicit(i:Indicator[],names:string[]){return i.find(x=>names.includes(norm(x.rotulo)));}
export function ratingModel(r:ReportInput){
 const d=obj(r.diagnostic),s=obj(r.score);
 const grade=explicit(r.indicators,["rating","rating bancario","classe rating","classificacao de risco","classe de risco"]);
 const rawGrade=scalar(grade?.valor)??scalar(d?.["rating"])??scalar(d?.["classificacaoRisco"])??scalar(d?.["classeRating"]);
 const classLabel=rawGrade&&/^(?:classe\s+)?(?:AAA|AA|A|BBB|BB|B|C|D|E)(?:[+-])?$/i.test(rawGrade)?rawGrade.replace(/^classe\s+/i,"").toUpperCase():null;
 const score=scalar(s?.["valor"])??scalar(r.score)??scalar(explicit(r.indicators,["score","score de credito","score bureau"])?.valor);
 const max=scalar(s?.["maximo"])??scalar(s?.["max"])??scalar(s?.["escala"]);
 const match=score?.match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
 const value=match?Number(match[1]!.replace(",",".")):score&&/^\d+(?:[.,]\d+)?$/.test(score)?Number(score.replace(",",".")):null;
 const limit=match?Number(match[2]!.replace(",",".")):max&&/^\d+(?:[.,]\d+)?$/.test(max)?Number(max.replace(",",".")):null;
 const fraction=value!==null&&limit!==null&&Number.isFinite(value)&&Number.isFinite(limit)&&limit>0&&value>=0&&value<=limit?value/limit:null;
 const groups=[
  {title:"Bureaus e restritivos",items:r.indicators.filter(x=>/^(serasa|spc|scpc|boa vista|protestos|pendencias financeiras|restricoes|cheques)/.test(norm(x.rotulo)))},
  {title:"BACEN / SCR",items:r.indicators.filter(x=>/^(bacen|scr|credito a vencer|credito vencido|prejuizo|instituicoes|operacoes ativas|limite de credito scr)/.test(norm(x.rotulo)))},
  {title:"Perfil financeiro",items:r.indicators.filter(x=>/^(renda|comprometimento|capacidade de pagamento|pontualidade|endividamento|classificacao financeira|limite de credito sugerido)/.test(norm(x.rotulo)))},
 ];
 const remaining=r.indicators.filter(i=>!groups.some(g=>g.items.includes(i)));
 return {classLabel,score,limit,fraction,groups,remaining,grade};
}
