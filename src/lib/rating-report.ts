import type {ReportInput,ReportValue} from "./institutional-report";
type Indicator=ReportInput["indicators"][number];
const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export const isRating=(r:ReportInput)=>/^rating(?:\b|$)/i.test(r.product.trim());
const obj=(v:ReportValue|undefined):{[key:string]:ReportValue|undefined}|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v:null;
const scalar=(v:unknown):string|null=>typeof v==="number"&&Number.isFinite(v)?String(v):typeof v==="string"&&v.trim()?v.trim():null;
function explicit(i:Indicator[],names:string[]){return i.find(x=>names.includes(norm(x.rotulo)));}
export function ratingModel(r:ReportInput){
 const d=obj(r.diagnostic),s=obj(r.score);
 const grade=explicit(r.indicators,["nota de risco","classe de rating","rating calculado","rating","classe rating","classificacao de risco","classe de risco"]);
 const rawGrade=scalar(grade?.valor)?.split(/\s*[•·]\s*/)[0]??scalar(d?.["rating"])??scalar(d?.["classificacaoRisco"])??scalar(d?.["classeRating"]);
 const classLabel=rawGrade&&/^(?:classe\s+)?(?:AAA|AA|A|BBB|BB|B|C|D|E)(?:[+-])?$/i.test(rawGrade)?rawGrade.replace(/^classe\s+/i,"").toUpperCase():null;
 const score=scalar(s?.["valor"])??scalar(r.score)??scalar(explicit(r.indicators,["score","score de credito","score bureau"])?.valor);
 const max=scalar(s?.["maximo"])??scalar(s?.["max"])??scalar(s?.["escala"]);
 const match=score?.match(/^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
 const value=match?Number(match[1]!.replace(",",".")):score&&/^\d+(?:[.,]\d+)?$/.test(score)?Number(score.replace(",",".")):null;
 const limit=match?Number(match[2]!.replace(",",".")):max&&/^\d+(?:[.,]\d+)?$/.test(max)?Number(max.replace(",",".")):null;
 const fraction=value!==null&&limit!==null&&Number.isFinite(value)&&Number.isFinite(limit)&&limit>0&&value>=0&&value<=limit?value/limit:null;
 const groups=[
  {title:"Bureaus e restritivos",items:r.indicators.filter(x=>/^(serasa|spc|scpc|boa vista|protestos|pendencias financeiras|restricoes|negativacoes|acoes civeis|cheques)/.test(norm(x.rotulo)))},
  {title:"BACEN / SCR",items:r.indicators.filter(x=>/^(bacen|scr|rating bacen|rating bancario|credito a vencer|a vencer|credito vencido|vencido|prejuizo|instituicoes|operacoes ativas|operacoes|limite de credito scr|limite de credito|coobrigacao|data base|inicio do relacionamento)/.test(norm(x.rotulo)))},
  {title:"Perfil financeiro",items:r.indicators.filter(x=>/^(renda|comprometimento|capacidade de pagamento|pontualidade|endividamento|classificacao financeira|limite de credito sugerido|credito sugerido|parcela sugerida|quantidade parcelas)/.test(norm(x.rotulo)))},
 ];
 const remaining=r.indicators.filter(i=>!groups.some(g=>g.items.includes(i)));
 return {classLabel,score,limit,fraction,groups,remaining,grade};
}

// Presentation aliases are explicit; never infer scores, grades, probabilities or approval.
const absent=(s:string|null)=>!s||/^(?:n[aã]o informad[oa]|n[aã]o dispon[ií]vel|n\/a|[-—]+)$/i.test(s);
export function ratingPresentation(r:ReportInput){
 const model=ratingModel(r);
 const find=(names:string[])=>explicit(r.indicators,names);
 const bacen=find(["rating bacen","rating bancario"]);
 const scr=find(["score scr bacen","score bacen","score scr"]);
 const risk=find(["score risco","score de risco"]);
 const note=find(["nota de risco","rating calculado","classificacao de risco","classe de risco"]);
 const read=(i:Indicator|undefined)=>{const x=scalar(i?.valor);return absent(x)?null:x;};
 const rawNote=read(note);
 const noteMatch=rawNote?.match(/^(AAA|AA|A|BBB|BB|B|C|D|E)(?:[+-])?\s*[•·]\s*(\d+)\s*(?:de|\/)\s*(\d+)$/i);
 const grade=model.classLabel;
 const ratings:{label:string;score:ReportValue}[]=[];
 if(noteMatch&&Number(noteMatch[2])<=Number(noteMatch[3])&&Number(noteMatch[3])>0)ratings.push({label:"Nota de risco calculada",score:{valor:Number(noteMatch[2]),maximo:Number(noteMatch[3]),faixa:grade??noteMatch[1]}});
 else if(model.score!==null)ratings.push({label:"Score informado",score:model.limit!==null&&model.fraction!==null?{valor:Math.round(model.fraction*model.limit*10000)/10000,maximo:model.limit}:model.score});
 const scrValue=read(scr);
 if(scrValue!==null){
  const n=/^\d+$/.test(scrValue)?Number(scrValue):null;
  // The documented SCR score has a 0–1000 scale; do not apply it to other scores.
  ratings.push({label:"Score SCR BACEN",score:n!==null&&n>=0&&n<=1000?{valor:n,maximo:1000}:scrValue});
 }
 const summaryNames=["chance de inadimplencia","probabilidade inadimplencia","probabilidade de inadimplencia","chance estimada de atraso grave","chance de aprovacao","confianca da nota","nivel de confianca","sugestao de negocio","rating bacen","rating bancario","score risco","score de risco"];
 const summary=r.indicators.filter(i=>summaryNames.includes(norm(i.rotulo))&&!absent(read(i)));
 const chanceTables=r.tables.filter(t=>norm(t.titulo).includes("chance")&&norm(t.titulo).includes("aprovacao"));
 const chances=chanceTables.flatMap(t=>{
  const pi=t.colunas.findIndex(c=>norm(c)==="produto"),ci=t.colunas.findIndex(c=>["chance","probabilidade","chance de aprovacao"].includes(norm(c))),si=t.colunas.findIndex(c=>norm(c)==="situacao"),oi=t.colunas.findIndex(c=>norm(c)==="observacao");
  if(pi<0||ci<0)return [];
  return t.linhas.flatMap(row=>{
   const product=scalar(row[pi]),chance=scalar(row[ci]),m=chance?.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
   if(!product||!m)return [];
   const value=Number(m[1]!.replace(",","."));
   if(!Number.isFinite(value)||value<0||value>100)return [];
   return [{product,chance:chance!,value,status:si>=0?scalar(row[si]):null,observation:oi>=0?scalar(row[oi]):null}];
  });
 });
 const used=new Set([note,model.grade,scr,...summary].filter(Boolean));
 return {model,grade,ratings,summary,chances,used,bacen:read(bacen),risk:read(risk)};
}
