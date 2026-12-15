import { D6_NAME } from "./five-bases";
import { isRating, ratingPresentation } from "./rating-report";
import { fiveBaseReport, coverage, brl, type BaseReport } from "./five-bases-report";
// Relatório derivado; o documento original da fonte permanece intacto.
// PDF A4, fontes padrão PDF (Times e Helvetica), sem dependências externas.
export { GROUP_LOGO_DATA_URL } from "./group-brand";
export type ReportValue = string | number | boolean | null | ReportValue[] | { [key: string]: ReportValue | undefined };
export interface ReportInput {
  product: string; titular: string | null; document: string; protocol: string;
  purpose: string; date: string; test: boolean; status: string;
  verdict: { tom: string; titulo: string; texto: string } | null;
  score: ReportValue;
  indicators: { rotulo: string; valor: string; tom?: string }[];
  tables: { titulo: string; colunas: string[]; linhas: ReportValue[][]; total?: ReportValue }[];
  diagnostic: ReportValue;
}
export type ReportLogo = {width:number;height:number} & ({jpeg:Uint8Array;rgb?:never;alpha?:never}|{rgb:Uint8Array;alpha:Uint8Array;jpeg?:never});
const W=595, H=842, M=43, CW=W-2*M, BOTTOM=64;
// Converted from official site's navy-ink / gold / bone OKLCH tokens.
const NAVY="0.0066 0.0704 0.1485", GOLD="0.7848 0.6528 0.3836", INK="0.09 0.14 0.21";
const enc = new TextEncoder();
const cp: Record<string, number> = {"€":128,"‚":130,"ƒ":131,"„":132,"…":133,"†":134,"‡":135,"ˆ":136,"‰":137,"Š":138,"‹":139,"Œ":140,"Ž":142,"‘":145,"’":146,"“":147,"”":148,"•":149,"–":150,"—":151,"˜":152,"™":153,"š":154,"›":155,"œ":156,"ž":158,"Ÿ":159};
function literal(s: string) {
  return Array.from(s.normalize("NFC")).map(c=>{
    const v=c.charCodeAt(0), n=cp[c]??(v>=32&&v<=255?v:63);
    return n<127 && n>=32 && ![40,41,92].includes(n)?String.fromCharCode(n):"\\"+n.toString(8).padStart(3,"0");
  }).join("");
}
function visible(v:unknown):boolean { return v!==null&&v!==undefined&&!(typeof v==="string"&&/^(?:\s*|[-—]+|n[aã]o informad[oa]|valor n[aã]o informado|n[aã]o dispon[ií]vel|n[aã]o apurado|nao_apurado|nao_incluido|n\/a)$/i.test(v.trim())); }
function plain(v: unknown): string {
  return !visible(v)?" ":typeof v==="object"?JSON.stringify(v):String(v);
}
// Estimativas conservadoras para as fontes PDF padrão: medição por glifo, não por número de caracteres.
function measure(s:string,size:number,font="F1"){
  let units=0;
  for(const c of s.normalize("NFD").replace(/[\u0300-\u036f]/g,"")){
    if("ilI.,:;!|'".includes(c))units+=0.34;
    else if(c===" ")units+=0.30;
    else if("mwMW@%&".includes(c))units+=1.02;
    else if(/[A-Z]/.test(c))units+=0.77;
    else if(/[0-9]/.test(c))units+=0.60;
    else units+=0.64;
  }
  return units*size*(font==="F3"?1.04:1);
}
function wrap(s:string,size:number,width:number,font="F1"){
  const lines:string[]=[];
  for(const paragraph of s.replace(/\r/g,"").split("\n")){
    let line="";
    for(const word of paragraph.split(/\s+/)){
      if(!word)continue;
      const trial=line?line+" "+word:word;
      if(measure(trial,size,font)<=width){line=trial;continue;}
      if(line){lines.push(line);line="";}
      for(const char of word){
        if(line&&measure(line+char,size,font)>width){lines.push(line);line="";}
        line+=char;
      }
    }
    lines.push(line);
  }
  return lines;
}

const WHITE="1 1 1", PAPER="0.985 0.982 0.971", SOFT="0.935 0.942 0.949", BLUE="0.045 0.12 0.205";
const BORDER="0.84 0.86 0.88", MUTED="0.29 0.34 0.40";
const TONES:Record<string,{label:string;ink:string;fill:string}>={
  positivo:{label:"Favorável",ink:"0.075 0.36 0.24",fill:"0.91 0.96 0.93"},
  alerta:{label:"Atenção",ink:"0.48 0.28 0.035",fill:"0.99 0.95 0.86"},
  negativo:{label:"Desfavorável",ink:"0.54 0.15 0.18",fill:"0.99 0.93 0.93"},
  neutro:{label:"Informativo",ink:BLUE,fill:SOFT},
};
const toneFor=(v?:string)=>v&&TONES[v]?TONES[v]!:TONES['neutro']!;
const productFamily=(name:string)=>{
  const n=name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
  if(/bacen|scr/.test(n))return "SISTEMA FINANCEIRO";
  if(/rating/.test(n))return "CLASSIFICAÇÃO DE CRÉDITO";
  if(/processo|judicia/.test(n))return "REGISTROS JUDICIAIS";
  if(/cenprot|protest/.test(n))return "REGISTROS CARTORÁRIOS";
  if(/cadin/.test(n))return "REGISTROS DO SETOR PÚBLICO";
  if(/diagnostico|dividas/.test(n))return "DIAGNÓSTICO FINANCEIRO";
  return "INFORMAÇÕES CADASTRAIS E DE CRÉDITO";
};
export function buildInstitutionalPdf(r:ReportInput,logo:ReportLogo):Uint8Array {
  if(!(logo.rgb??logo.jpeg)?.length||!Number.isSafeInteger(logo.width)||!Number.isSafeInteger(logo.height)||logo.width<=0||logo.height<=0)throw new Error("Logo institucional indisponível.");
  const bundle=fiveBaseReport(r),rating=isRating(r),d6=r.product===D6_NAME;
  const pages:string[][]=[];
  let p:string[]=[],y=0,sectionCount=0;
  const bottom=H-BOTTOM;
  const rect=(x:number,top:number,w:number,h:number,color:string)=>p.push(color+" rg "+x+" "+(H-top-h)+" "+w+" "+h+" re f");
  const rule=(x:number,top:number,w:number,color=BORDER)=>rect(x,top,w,0.7,color);
  const outline=(x:number,top:number,w:number,h:number,color=BORDER)=>p.push(color+" RG 0.65 w "+x+" "+(H-top-h)+" "+w+" "+h+" re S");
  const segment=(x1:number,t1:number,x2:number,t2:number,color:string,width=0.7)=>p.push(color+" RG "+width+" w "+x1+" "+(H-t1)+" m "+x2+" "+(H-t2)+" l S");
  const text=(s:string,x:number,top:number,size=10,font="F1",color=INK,spacing=0)=>p.push("BT /"+font+" "+size+" Tf "+spacing+" Tw "+color+" rg 1 0 0 1 "+x+" "+(H-top-size)+" Tm ("+literal(s)+") Tj ET");
  const right=(s:string,x:number,top:number,size=10,font="F1",color=INK)=>text(s,x-measure(s,size,font),top,size,font,color);
  function image(x:number,top:number,w:number,maxH:number){
    const h=Math.min(maxH,w*logo.height/logo.width),actualW=h*logo.width/logo.height;
    p.push("q "+actualW+" 0 0 "+h+" "+x+" "+(H-top-h)+" cm /Logo Do Q");
  }
  function footer(n:number,total:number,cover:boolean){
    const c=cover?"0.82 0.86 0.90":MUTED;
    rule(M,H-49,CW,cover?GOLD:BORDER);
    text("tvbancario.com.br",M,H-38,8,"F2",c);
    text("Confidencial | uso restrito",M+115,H-38,8,"F1",c);
    if(r.test)text("TESTE — DADOS FICTÍCIOS",M+235,H-38,8,"F2",cover?GOLD:TONES["alerta"]!.ink);
    right("Página "+n+" de "+total,W-M,H-38,8,"F1",c);
  }
  function bodyPage(){
    p=[];pages.push(p);rect(0,0,W,H,PAPER);
    rect(0,0,W,74,NAVY);image(M,12,134,48);
    right("RELATÓRIO DE CONSULTA",W-M,19,9,"F2",WHITE);
    right(r.document,W-M,36,9,"F1","0.82 0.86 0.90");
    rect(0,74,W,2,GOLD);y=99;
  }
  function ensure(h:number){if(y+h>bottom)bodyPage();}
  function line(s:string,size=10,font="F1",color=INK,indent=0,justify=false){
    const width=CW-indent;
    const ls=wrap(s,size,width,font),step=size+5;
    // Mantém parágrafos curtos inteiros; em textos longos evita linhas órfãs/viúvas.
    const freshCapacity=Math.floor((bottom-99)/step);
    if(ls.length<=freshCapacity&&y+ls.length*step>bottom)bodyPage();
    let at=0;
    while(at<ls.length){
      let capacity=Math.floor((bottom-y)/step);
      if(capacity<=0||(capacity===1&&ls.length-at>1)){bodyPage();continue;}
      let count=Math.min(capacity,ls.length-at);
      if(ls.length-at-count===1&&count>2)count--;
      if(ls.length-at-count===1&&count===2&&at===0&&y>(r.test?132:99)){bodyPage();continue;}
      for(let j=0;j<count;j++){
        const i=at+j,t=ls[i]!;
        const spaces=t.split(" ").length-1;
        const extra=justify&&i<ls.length-1&&spaces>2?Math.max(0,Math.min(1.5,(width-measure(t,size,font))/spaces)):0;
        text(t,M+indent,y,size,font,color,extra);y+=step;
      }
      at+=count;
      if(at<ls.length)bodyPage();
    }
  }
  function section(s:string,followingHeight=0){
    const ls=wrap(s,22,CW-54,"F3");
    ensure(Math.max(72+ls.length*25,38+Math.max(32,ls.length*26)+followingHeight));
    y+=14;rule(M,y,CW,GOLD);y+=11;
    const number=String(++sectionCount).padStart(2,"0");
    rect(M,y,36,32,NAVY);text(number,M+8,y+7,14,"F2",GOLD);
    ls.forEach((t,i)=>text(t,M+48,y+i*26,22,"F3",INK));y+=Math.max(32,ls.length*26)+13;
  }
  function pair(k:string,v:unknown){
    if(!visible(v))return;
    const value=plain(v),labelLines=wrap(k,9,CW,"F2");
    ensure(24+Math.min(labelLines.length,3)*12);
    line(k,9,"F2",MUTED);line(value,11,"F1",INK);y+=6;
  }
  type Metric={label:string;value:unknown;tone?:string | undefined};
  const explanations:Record<string,string>={
    "negativacoes":"Registros de débitos em atraso.",
    "valor negativado":"Valor dos débitos registrados nesta consulta.",
    "protestos":"Títulos registrados em cartório por falta de pagamento.",
    "cheques sem fundo":"Cheques devolvidos registrados na base.",
    "cheques sem fundo (bacen)":"Cheques devolvidos registrados na base.",
    "acoes civeis":"Processos cíveis identificados na consulta.",
    "dividas inscritas":"Registros de débitos junto ao setor público.",
    "valor consolidado":"Valor consolidado informado nesta base.",
    "renda presumida":"Estimativa informada; não equivale a renda comprovada.",
    "consultas recentes":"Consultas registradas no período informado."
  };
  const explanation=(label:string)=>explanations[label.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase()];

  function metricGrid(metrics:Metric[],compact=false){
    metrics=metrics.filter(m=>visible(m.value));
    const gap=12,w=(CW-gap)/2,pad=12;
    for(let i=0;i<metrics.length;i+=2){
      const group=metrics.slice(i,i+2);
      const info=group.map(c=>{
        const size=(rating||d6)?(compact?13:16):(compact?11:15), step=(rating||d6)?(compact?17:20):(compact?15:19);
        const lbl=wrap(c.label,9,w-2*pad,"F2"),val=wrap(plain(c.value),size,w-2*pad,"F2");
        const t=c.tone&&TONES[c.tone]?TONES[c.tone]:null;
        const desc=explanation(c.label);const notes=desc?wrap(desc,9,w-2*pad):[];
        return {c,lbl,val,t,size,step,notes,h:24+lbl.length*12+val.length*step+(t?16:0)+notes.length*12};
      });
      // Conteúdo excepcionalmente longo não é cortado nem reduzido a fonte ilegível.
      if(info.some(x=>x.h>225)){
        for(const c of group){pair(c.label,c.value);if(c.tone&&TONES[c.tone])line(TONES[c.tone]!.label,9,"F2",TONES[c.tone]!.ink);}
        continue;
      }
      const h=Math.max(compact?55:70,...info.map(x=>x.h));ensure(h+gap);
      info.forEach((a,j)=>{
        const x=M+j*(w+gap);rounded(x,y,w,h,a.t?.fill??WHITE,a.t?.ink??BORDER,7);rect(x+7,y+10,3,h-20,a.t?.ink??GOLD);
        a.lbl.forEach((s,k)=>text(s,x+pad,y+12+k*12,9,"F2",MUTED));
        const vtop=y+14+a.lbl.length*12;
        a.val.forEach((s,k)=>text(s,x+pad,vtop+k*a.step,a.size,"F2",a.t?.ink??INK));
        if(a.t)text(a.t.label,x+pad,vtop+a.val.length*a.step+2,9,"F2",a.t.ink);
        a.notes.forEach((n,k)=>text(n,x+pad,vtop+a.val.length*a.step+(a.t?18:2)+k*12,9,"F1",MUTED));
      });
      y+=h+gap;
    }
  }

  function rounded(x:number,t:number,w:number,h:number,fill:string,stroke=BORDER,rad=8){
    const a=H-t,b=a-h,k=rad*.55228475;
    p.push(fill+" rg "+stroke+" RG 0.65 w "+(x+rad)+" "+a+" m "+(x+w-rad)+" "+a+" l "+(x+w-rad+k)+" "+a+" "+(x+w)+" "+(a-rad+k)+" "+(x+w)+" "+(a-rad)+" c "+(x+w)+" "+(b+rad)+" l "+(x+w)+" "+(b+rad-k)+" "+(x+w-rad+k)+" "+b+" "+(x+w-rad)+" "+b+" c "+(x+rad)+" "+b+" l "+(x+rad-k)+" "+b+" "+x+" "+(b+rad-k)+" "+x+" "+(b+rad)+" c "+x+" "+(a-rad)+" l "+x+" "+(a-rad+k)+" "+(x+rad-k)+" "+a+" "+(x+rad)+" "+a+" c h B");
  }
  function scoreModel(v:ReportValue){
    const o=v&&typeof v==="object"&&!Array.isArray(v)?v:null;
    const val=o?.["valor"]??(typeof v==="number"||typeof v==="string"?v:null);
    const max=o?.["maximo"]??o?.["max"];
    const min=o?.["minimo"]??o?.["min"]??0;
    const n=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:typeof x==="string"&&/^\d+(?:[.,]\d+)?$/.test(x.trim())?Number(x.replace(",",".")):null;
    const a=n(val),b=n(max),c=n(min);
    return {value:visible(val)&&typeof val!=="object"?String(val):null,max:b,min:c,ratio:a!==null&&b!==null&&c!==null&&b>c&&a>=c&&a<=b?(a-c)/(b-c):null,range:typeof o?.["faixa"]==="string"?o["faixa"]:null};
  }
  function scoreCards(entries:{label:string;score:ReportValue}[]){
    const models=entries.map(e=>({...e,...scoreModel(e.score)})).filter(e=>e.value!==null);
    if(!models.length)return;
    const gap=12,w=(CW-gap)/2;
    for(let i=0;i<models.length;i+=2){
      const row=models.slice(i,i+2),gauged=row.some(m=>m.ratio!==null),h=gauged?138:77;ensure(h+gap);
      row.forEach((m,j)=>{
        const x=M+j*(w+gap),cx=x+w/2,cy=y+77;
        rounded(x,y,w,h,WHITE,BORDER,9);
        text(m.label,x+13,y+10,10,"F2",MUTED);
        if(m.ratio!==null){
          const R=52;
          // Neutral position scale: color never implies a risk category without source evidence.
          for(let k=0;k<48;k++){
            const a=Math.PI-(k/48)*Math.PI,b=Math.PI-((k+1)/48)*Math.PI;
            segment(cx+R*Math.cos(a),cy-R*Math.sin(a),cx+R*Math.cos(b),cy-R*Math.sin(b),k/48<m.ratio?GOLD:BORDER,9);
          }
          const a=Math.PI*(1-m.ratio);
          segment(cx,cy,cx+42*Math.cos(a),cy-42*Math.sin(a),NAVY,2.5);
          text(String(m.min),cx-57,cy+8,8,"F1",MUTED);right(String(m.max),cx+57,cy+8,8,"F1",MUTED);
        }
        const v=m.value!,shown=v.length<=18?v:"Ver detalhes";
        text(shown,cx-measure(shown,23,"F2")/2,y+(gauged?94:28),23,"F2",NAVY);
        if(m.range&&m.range.length<40)text(m.range,cx-measure(m.range,9,"F1")/2,y+(gauged?122:55),9,"F1",MUTED);
      });y+=h+gap;
      for(const m of row){
        if(m.value&&m.value.length>18)pair(m.label,m.value);
        if(m.range&&m.range.length>=40)pair("Faixa informada",m.range);
      }
    }
  }
  function verdict(){
    const v=r.verdict,t=toneFor(v?.tom);
    const heading=v?.titulo??(r.status==="no_records"?"Nada consta na consulta":"Resultado da consulta");
    const details=v?.texto??"";
    const title=wrap(heading,22,CW-32,"F3"),desc=wrap(details,11,CW-32);
    const h=55+title.length*27+desc.length*16;
    if(h>270){line(v?t.label:"Resultado da consulta",10,"F2",t.ink);line(heading,20,"F3");if(details)line(details,11,"F1",INK,0,true);return;}
    ensure(h+10);rect(M,y,CW,h,t.fill);rect(M,y,4,h,t.ink);
    text(v?"RESULTADO INFORMADO • "+t.label.toUpperCase():"RESULTADO DA CONSULTA",M+16,y+12,9,"F2",t.ink);
    let top=y+32;
    title.forEach(s=>{text(s,M+16,top,22,"F3",INK);top+=27;});
    if(details)desc.forEach(s=>{text(s,M+16,top+4,11,"F1",INK);top+=16;});
    y+=h+13;
  }
  function table(t:ReportInput["tables"][number]){
    if(!t.linhas.some(row=>row.some(visible)))return;
    // Empty columns are omitted; blank cells do not imply zero or absence of a record.
    const indices=Array.from({length:Math.max(t.colunas.length,...t.linhas.map(row=>row.length))},(_,i)=>i).filter(i=>t.linhas.some(row=>visible(row[i])));
    t={...t,colunas:indices.map(i=>t.colunas[i]??"Campo "+(i+1)),linhas:t.linhas.filter(row=>row.some(visible)).map(row=>indices.map(i=>row[i]??null))};
    const n=Math.max(t.colunas.length,...t.linhas.map(row=>row.length),1);
    const cols=Array.from({length:n},(_,i)=>t.colunas[i]??"Campo "+(i+1));
    const numeric=cols.map(s=>/valor|total|saldo|quantia|montante|score|limite|parcela/i.test(s));
    const weights=cols.map((s,i)=>Math.max(0.9,Math.min(2.1,measure(s,9,"F2")/70+0.8,numeric[i]?1.3:2.1)));
    const sum=weights.reduce((a,b)=>a+b,0),widths=weights.map(w=>CW*w/sum);
    const headingLines=cols.map((s,i)=>wrap(s,9,widths[i]!-14,"F2"));
    ensure(93);line(t.titulo,15,"F3");line(t.linhas.length+" registro(s) informado(s)",9,"F1",MUTED);
    if(visible(t.total))pair("Total informado",t.total);
    if(!t.linhas.length){line("Nenhum registro informado nesta tabela.",10,"F1",MUTED);y+=12;return;}
    if(n>5||headingLines.some(ls=>ls.length>4)){
      for(const [i,row] of t.linhas.entries()){
        ensure(65);rect(M,y,CW,24,SOFT);text("REGISTRO "+(i+1),M+9,y+6,10,"F2",BLUE);y+=33;
        cols.forEach((s,k)=>pair(s,row[k]));rule(M,y,CW);y+=12;
      }
      return;
    }
    const headerH=Math.max(...headingLines.map(ls=>ls.length))*13+14;
    function header(){
      rect(M,y,CW,headerH,NAVY);let x=M;
      headingLines.forEach((ls,i)=>{ls.forEach((s,j)=>text(s,x+7,y+7+j*13,9,"F2",WHITE));x+=widths[i]!;});
      y+=headerH;
    }
    function continued(){bodyPage();line(t.titulo+" — continuação",12,"F2");header();}
    if(y+headerH+32>bottom)continued();else header();
    for(const [idx,row] of t.linhas.entries()){
      const cells=cols.map((_,i)=>wrap(plain(row[i]),9.5,widths[i]!-14));
      const max=Math.max(...cells.map(ls=>ls.length),1);
      let at=0;
      // Mantém linhas comuns inteiras; fragmenta apenas registros maiores que a área útil.
      if(y+max*14+14>bottom&&max*14+14<bottom-200&&y>200)continued();
      while(at<max){
        if(y+28>bottom)continued();
        const count=Math.min(max-at,Math.max(1,Math.floor((bottom-y-14)/14)));
        const h=count*14+14;rect(M,y,CW,h,idx%2===0?WHITE:SOFT);let x=M;
        cells.forEach((ls,i)=>{
          const w=widths[i]!;
          ls.slice(at,at+count).forEach((s,j)=>{
            if(numeric[i])right(s,x+w-7,y+7+j*14,9.5,"F1");else text(s,x+7,y+7+j*14,9.5);
          });x+=w;
        });
        rule(M,y+h,CW);y+=h;at+=count;
        if(at<max)continued();
      }
    }
    y+=15;
  }


  // Editorial treatment for the composite. Never sum overlapping records or infer a risk score.

  function composite(bases:BaseReport[]){
    const cov=coverage(bases);
    const green=TONES['positivo']!,red=TONES['negativo']!,amber=TONES['alerta']!,neutral=TONES['neutro']!;
    const toneText=(b:BaseReport)=>!b.informed?"Sem retorno":b.tone==="negativo"?"Desfavorável":b.tone==="positivo"?"Favorável":b.tone==="alerta"?"Atenção":"Informativo";
    const label=(str:string)=>str.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/^./,c=>c.toUpperCase());
    function fieldTree(v:ReportValue,path:string[]=[]){
      if(v==null)return;
      if(Array.isArray(v)){for(const [i,item] of v.entries())fieldTree(item,[...path,"Registro "+(i+1)]);return;}
      if(typeof v==="object"){for(const [k,item] of Object.entries(v))if(item!=null)fieldTree(item,[...path,label(k)]);return;}
      pair(path.join(" · ")||"Informação complementar",v);
    }
    function kpi(label:string,value:string,sub:string,x:number,w:number,color:string){
      rounded(x,y,w,65,NAVY,color,7);
      text(label,x+12,y+11,9,"F2","0.78 0.82 0.87");
      text(value,x+12,y+22,24,"F3",WHITE);
      text(sub,x+12,y+50,8,"F1","0.82 0.86 0.90");
    }
    section("Resumo executivo");
    const headline=cov.negative>0?"Pontos de atenção identificados":cov.positive===5&&cov.informed===5?"Resultados favoráveis informados":"Resultados por base";
    const head=wrap(headline,20,CW-30,"F3"),heroH=36+head.length*24;
    ensure(heroH+10);rect(M,y,CW,heroH,NAVY);rect(M,y,4,heroH,GOLD);
    text(d6?"PANORAMA EXECUTIVO  /  D6":"PANORAMA EXECUTIVO  /  CINCO BASES",M+15,y+12,9,"F2",GOLD);
    head.forEach((l,i)=>text(l,M+15,y+27+i*24,20,"F3",WHITE));y+=heroH+12;
    const kw=(CW-20)/3;
    kpi(d6?"CONSULTAS COM RETORNO":"BASES COM RETORNO",cov.informed+"/5",d6?"Cinco consultas / 6 bases":"Cobertura do relatório",M,kw,GOLD);
    kpi("DESFAVORÁVEIS",String(cov.negative),d6?"Consultas com restrições":"Bases com restrições",M+kw+10,kw,red.ink);
    kpi("FAVORÁVEIS",String(cov.positive),"Conforme resultado",M+2*(kw+10),kw,green.ink);y+=77;
    if(d6)line("Mapa das seis bases • SPC + Serasa: um retorno combinado",10,"F2",MUTED);
    scoreCards(bases.map(b=>({label:"Score • "+b.name,score:b.score})));
    if(bases.some(b=>scoreModel(b.score).value!==null))line("Scores individuais das consultas. Não representam uma média do diagnóstico.",9,"F1",MUTED);
    line("Matriz de resultados",15,"F3");y+=4;ensure(70);
    const matrixHeader=()=>{
      rect(M,y,CW,25,NAVY);text(d6?"CONSULTA / BASE":"BASE CONSULTADA",M+10,y+7,9,"F2",WHITE);
      text("RESULTADO PRINCIPAL",M+182,y+7,8.5,"F2",WHITE);text("SITUAÇÃO",M+397,y+7,8.5,"F2",WHITE);y+=25;
    };
    matrixHeader();
    for(const [i,b] of bases.entries()){
      const t=toneFor(b.tone),name=wrap(b.name,11,166,"F2");
      const rawVals=wrap(b.informed&&visible(b.summary)?b.summary:"Sem retorno",10,203,"F2");
      const vals=rawVals.length>2?["Consultar análise individual"]:rawVals;
      const amount=b.indicators.find(k=>/^(valor negativado|valor consolidado)$/i.test(k.rotulo.trim())&&/^R\$\s*[\d.,]+$/.test(k.valor.trim()));
      const detail=amount?wrap(amount.rotulo+": "+amount.valor,8.5,203):[];
      const h=Math.max(37,17+Math.max(name.length*14,vals.length*14+detail.length*12));
      if(y+h>bottom){bodyPage();line("Matriz de resultados — continuação",12,"F2");matrixHeader();}
      rect(M,y,CW,h,i%2===0?WHITE:SOFT);rect(M,y,3,h,t.ink);
      name.forEach((v,j)=>text(v,M+10,y+9+j*14,11,"F2",INK));
      vals.forEach((v,j)=>text(v,M+182,y+9+j*14,10,"F2",INK));
      detail.forEach((v,j)=>text(v,M+182,y+9+vals.length*14+j*12,8.5,"F1",MUTED));
      rounded(M+390,y+8,115,22,t.fill,t.ink,5);text(b.informed?toneText(b):"Sem retorno",M+397,y+11,8.5,"F2",t.ink);rule(M,y+h,CW);y+=h;
    }
    y+=12;
    line("Uma mesma dívida pode constar em diferentes bases; os valores não são somados.",9,"F1",MUTED);
    section("Painel analítico");
    if(cov.amounts)line(d6?"Comparativo financeiro por consulta":"Comparativo financeiro por base",17,"F3");
    const max=Math.max(0,...bases.map(b=>b.cents??0));
    if(cov.amounts){
      const comparable=bases.filter(b=>b.cents!==null);const chartH=comparable.length*38+30;ensure(chartH);rect(M,y,CW,chartH,WHITE);outline(M,y,CW,chartH);
      const top=y+13,x=M+145,barW=CW-265;
      for(const [i,b] of comparable.entries()){
        const yy=top+i*38,t=toneFor(b.tone);
        text(b.name,M+12,yy+5,10,"F2",INK);rect(x,yy+8,barW,12,SOFT);
        if(b.cents!==null&&max>0&&b.cents>0)rect(x,yy+8,barW*b.cents/max,12,t.ink);
        if(b.cents!==null)right(brl(b.cents),M+CW-12,yy+5,10,"F2",INK);
        rule(M+12,yy+33,CW-24);
      }
      text("Escala proporcional ao maior valor informado; não representa o total de dívidas.",M+12,y+chartH-17,8,"F1",MUTED);y+=chartH+15;
    }
    line(d6?"Distribuição dos cinco retornos":"Distribuição dos resultados por base",15,"F3");
    const groups=[{n:cov.negative,name:"Desfavoráveis",color:red.ink},{n:cov.positive,name:"Favoráveis",color:green.ink},{n:cov.attention,name:"Atenção",color:amber.ink},{n:5-cov.negative-cov.positive-cov.attention,name:"Outros / não informados",color:MUTED}];
    ensure(75);let gx=M;for(const g of groups){if(g.n){rect(gx,y,CW*g.n/5,22,g.color);gx+=CW*g.n/5;}}
    y+=31;
    for(const [i,g] of groups.filter(g=>g.n>0).entries()){
      const x=M+(i%2)*(CW/2),yy=y+Math.floor(i/2)*21;rect(x,yy+3,8,8,g.color);text(g.name+": "+g.n,x+14,yy,10,"F2",INK);
    }
    y+=52;
    line("Distribuição por consulta, sem classificação de risco própria.",9,"F1",MUTED);
    section(d6?"Análise individual por consulta":"Análise individual por base",180);
    for(const [i,b] of bases.entries()){
      const t=toneFor(b.tone),heading=wrap(b.name,17,CW-70,"F3"),h=34+heading.length*21;
      ensure(h+155);rect(M,y,CW,h,NAVY);rect(M,y,4,h,GOLD);
      text(String(i+1).padStart(2,"0"),M+12,y+12,12,"F2",GOLD);
      heading.forEach((v,j)=>text(v,M+44,y+8+j*21,17,"F3",WHITE));
      text("RESULTADO  /  "+toneText(b).toUpperCase(),M+44,y+h-17,8,"F2",GOLD);y+=h+10;
      if(b.informed)line(b.summary,12,"F2",t.ink);else line("Sem retorno confirmado nesta consulta.",10,"F1",MUTED);
      if(b.verdictText)line(b.verdictText,10,"F1",INK);
      if(b.indicators.length)metricGrid(b.indicators.map(a=>({label:a.rotulo,value:a.valor,tone:a.tom})),true);
      if(b.score!=null&&typeof b.score==="object"){const sv=b.score;if(!Array.isArray(sv)){const rest=Object.fromEntries(Object.entries(sv).filter(([k])=>!["valor","maximo","max","minimo","min","faixa"].includes(k)));if(Object.keys(rest).length){line("Detalhes do score",12,"F2");fieldTree(rest);}}}
      if(b.tables.length){for(const t of b.tables)table(t);}

      if(b.diagnostic!=null){line("Informações complementares",12,"F2");fieldTree(b.diagnostic);}
      y+=8;rule(M,y,CW);y+=13;
    }
    const extraIndicators=r.indicators.filter(i=>!bases.some(b=>i.rotulo===b.name||i.rotulo.startsWith(b.name+" — ")));
    const extraTables=r.tables.filter(t=>!bases.some(b=>t.titulo.startsWith(b.name+" — ")));
    if(extraIndicators.length||extraTables.length){section("Informações adicionais");if(extraIndicators.length)metricGrid(extraIndicators.map(i=>({label:i.rotulo,value:i.valor,tone:i.tom})),true);for(const t of extraTables)table(t);}
    section("Identificação e rastreabilidade");
    const identity=[["Titular",r.titular??""],["Documento",r.document],["Data da consulta",r.date],["Finalidade",r.purpose],["Protocolo",r.protocol],["Produto",r.product]] as const;
    for(const [k,v] of identity){
      if(!visible(v))continue;
      const ls=wrap(v,10,CW-145,"F1"),h=Math.max(22,10+ls.length*13);ensure(h+1);rect(M,y,CW,h,WHITE);text(k,M+9,y+6,9,"F2",MUTED);ls.forEach((l,i)=>text(l,M+135,y+5+i*13,10,"F1",INK));rule(M,y+h,CW);y+=h;
    }
    section("Orientações para conferência");
    const steps=[
      ["01","Conferir os registros","Verifique se reconhece as informações. Em caso de divergência, solicite esclarecimentos diretamente à base ou ao responsável pelo registro."],
      ["02","Confirmar valores atualizados","Antes de negociar, confirme credor, contrato, exigibilidade e valor atualizado. O relatório não substitui documentos comprobatórios."],
      ["03","Planejar a regularização","Avalie as condições oferecidas pelos credores e preserve comprovantes de eventual acordo. A atualização dos registros pode não ser imediata."]
    ] as const;
    for(const [n,title,desc] of steps){ensure(60);text(n,M,y+1,12,"F2",GOLD);line(title,12,"F2",INK,30);line(desc,10,"F1",MUTED,30);y+=7;}
    // A identificação de homologação fica no rodapé de cada página.
  }


  function ratingDashboard(){
    const view=ratingPresentation(r),m=view.model;
    section("Resumo executivo");
    verdict();
    if(view.grade){
      ensure(85);rounded(M,y,CW,71,NAVY,GOLD,9);
      text("CLASSE DE RATING INFORMADA",M+16,y+12,10,"F2",GOLD);
      text(view.grade,M+16,y+30,26,"F2",WHITE);
      text("Classificação recebida na consulta",M+160,y+37,10,"F1","0.82 0.86 0.90");
      y+=83;
    }
    scoreCards(view.ratings);
    if(view.summary.length){
      section("Indicadores de crédito",70);
      metricGrid(view.summary.map(i=>({label:i.rotulo,value:i.valor,tone:i.tom})),true);
      if(view.bacen&&view.grade)line("Rating BACEN e a classe de risco calculada são indicadores distintos.",9,"F1",MUTED);
      line("Probabilidades e sugestões são estimativas recebidas na consulta, não aprovação efetiva.",9,"F1",MUTED);
    }
    const profile=m.groups.find(g=>g.title==="Perfil financeiro");
    const groups=[...(profile?[profile]:[]),...m.groups.filter(g=>g!==profile)];
    for(const group of groups){
      const items=group.items.filter(i=>!view.used.has(i));
      if(!items.length)continue;
      section(group.title,60);
      metricGrid(items.map(i=>({label:i.rotulo,value:i.valor,tone:i.tom})),true);
    }
    if(view.chances.length){
      section("Chance de aprovação por produto",80);
      line("Estimativas informadas na consulta. A decisão cabe ao concedente.",9,"F1",MUTED);
      for(const item of view.chances){
        const label=wrap(item.product,11,CW-115,"F2"),obs=item.observation?wrap(item.observation,9,CW-24):[];
        const h=54+label.length*14+obs.length*12;ensure(h+8);
        rounded(M,y,CW,h,WHITE,BORDER,8);
        label.forEach((l,i)=>text(l,M+12,y+10+i*14,11,"F2",INK));
        right(item.chance,M+CW-12,y+10,14,"F2",NAVY);
        const top=y+18+label.length*14;
        rect(M+12,top,CW-24,9,SOFT);if(item.value>0)rect(M+12,top,(CW-24)*item.value/100,9,GOLD);
        if(item.status)text(item.status,M+12,top+15,9,"F2",INK);
        obs.forEach((l,i)=>text(l,M+12,top+28+i*12,9,"F1",MUTED));
        y+=h+8;
      }
    }
    const other=m.remaining.filter(i=>!view.used.has(i));
    if(other.length){section("Outros indicadores");metricGrid(other.map(i=>({label:i.rotulo,value:i.valor,tone:i.tom})),true);}
    const clean=(s:string)=>s.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ").replace(/^./,c=>c.toUpperCase());
    function fields(v:ReportValue,path:string[]=[],depth=0){
      if(v==null)return;
      if(depth>25){pair(path.join(" · "),v);return;}
      if(Array.isArray(v)){v.forEach((a,i)=>fields(a,[...path,"Registro "+(i+1)],depth+1));return;}
      if(typeof v==="object"){Object.entries(v).forEach(([k,a])=>{if(a!=null)fields(a,[...path,clean(k)],depth+1);});return;}
      pair(path.join(" · ")||"Informação complementar",v);
    }
    if(r.score!==null&&typeof r.score==="object"){section("Detalhes do score");fields(r.score);}
    if(r.tables.length){section("Registros detalhados",150);for(const t of r.tables)table(t);}
    if(r.diagnostic!=null){section("Informações complementares");fields(r.diagnostic);}
    section("Identificação e rastreabilidade",130);
    const identity=[["Titular",r.titular??""],["Documento",r.document],["Data",r.date],["Finalidade",r.purpose],["Protocolo",r.protocol]] as const;
    for(const [k,v] of identity){if(!visible(v))continue;const ls=wrap(v,10,CW-140),h=Math.max(23,10+ls.length*13);ensure(h);rect(M,y,CW,h,WHITE);text(k,M+10,y+6,9,"F2",MUTED);ls.forEach((l,i)=>text(l,M+130,y+5+i*13,10,"F1",INK));rule(M,y+h,CW);y+=h;}
    section("Como interpretar o resultado",80);
    line("O Rating e o score reproduzem os dados informados, sem representar decisão da TV Consultas nem garantia de aprovação. Dados ausentes não equivalem a nada consta. Confira os registros e confirme os valores com as instituições responsáveis.",10);
  }

  // Capa editorial: geometria vetorial discreta, logo oficial e identificação.
  p=[];pages.push(p);rect(0,0,W,H,NAVY);
  rect(W-124,0,124,H,BLUE);
  for(let i=0;i<6;i++)segment(W-125+i*21,0,W-125+i*21,H,"0.09 0.18 0.26",0.5);
  segment(W-124,0,W-124,H,GOLD,1);
  for(let i=0;i<4;i++){segment(W-124,510+i*46,W,405+i*46,"0.23 0.30 0.37",0.6);}
  // Logotipo em resolução nativa, com transparência quando disponível.
  image(M,42,205,65);
  const coverW=CW-84;
  text(productFamily(r.product),M,185,9,"F2",GOLD);
  rect(M,211,54,3,GOLD);
  text(rating?"Rating":bundle?"Diagnóstico":"Relatório",M,231,44,"F3",WHITE);
  text(rating?"de crédito":bundle?"Financeiro":"de Consulta",M,282,44,"F3",WHITE);
  let cy=350;
  const bounded=(s:string,size:number,font:string,max:number,color:string)=>{
    const ls=wrap(s,size,coverW,font);
    ls.slice(0,max).forEach((t,i)=>text(t+(i===max-1&&ls.length>max?"…":""),M,cy+i*(size+7),size,font,color));
    cy+=Math.min(ls.length,max)*(size+7);
  };
  bounded(r.product,22,"F3",3,WHITE);cy+=15;
  rule(M,cy,coverW,"0.31 0.37 0.44");cy+=17;
  text("TITULAR CONSULTADO",M,cy,9,"F2",GOLD);cy+=17;
  bounded(r.titular??"Titular não informado",15,"F2",3,WHITE);
  bounded(r.document,12,"F1",1,"0.82 0.86 0.90");cy+=12;
  bounded("Protocolo: "+r.protocol,10,"F1",2,"0.82 0.86 0.90");
  bounded("Consulta: "+r.date,10,"F1",1,"0.82 0.86 0.90");
  text("THIAGO VIEIRA GROUP | SOLUÇÕES FINANCEIRAS",M,H-108,9,"F2",GOLD);
  text(d6?"D6 • Inteligência cadastral e financeira":bundle?"Relatório analítico institucional • 5 bases":"Inteligência cadastral e financeira",M,H-91,10,"F1","0.82 0.86 0.90");
  bodyPage();

  if(bundle)composite(bundle);
  else if(rating&&(r.status!=="no_records"||r.score!=null||r.indicators.length||r.tables.length||r.diagnostic!=null))ratingDashboard();
  else {
  section("Resumo executivo");
  verdict();
  const metrics:Metric[]=[];
  if(r.score!=null)scoreCards([{label:"Score informado",score:r.score}]);
  metrics.push(...r.indicators.map(i=>({label:i.rotulo,value:i.valor,tone:i.tom})));
  if(metrics.length)metricGrid(metrics);
  if(r.score!=null&&typeof r.score==="object")pair("Detalhes do score",r.score);
  section("Identificação e rastreabilidade");
  metricGrid([{label:"Documento consultado",value:r.document},{label:"Protocolo",value:r.protocol},{label:"Data da consulta",value:r.date},{label:"Finalidade",value:r.purpose}],true);
  pair("Titular",r.titular);pair("Produto",r.product);
  if(r.tables.length){section("Registros detalhados");for(const t of r.tables)table(t);}
  if(r.diagnostic!=null){section("Diagnóstico da consulta");
    function visit(v:unknown,path:string,depth:number){
      if(depth>30){pair(path,v);return;}
      if(v&&typeof v==="object"){const entries=Object.entries(v);if(!entries.length)pair(path,v);else for(const [k,item] of entries)visit(item,path?path+" / "+k:k,depth+1);}
      else pair(path||"Valor",v);
    }
    visit(r.diagnostic,"",0);
  }
  }
  // Avisos institucionais: seção e conteúdo permanecem juntos, sem detalhes comerciais internos.
  const notice="Uso confidencial e restrito à finalidade informada, conforme a LGPD (Lei 13.709/2018). Os resultados refletem os registros disponíveis na data da consulta e podem mudar. Não constituem garantia de crédito nem parecer jurídico.";
  const noticeHeight=wrap(notice,10,CW).length*15;
  section("Avisos de utilização",noticeHeight);
  line(notice,10,"F1",INK,0,true);
  pages.forEach((page,i)=>{p=page;footer(i+1,pages.length,i===0);});
  // Objetos PDF e xref com offsets em bytes; o JPEG não é recompactado.
  const objects:Uint8Array[]=[];
  const put=(v:string)=>objects.push(enc.encode(v));
  const join=(parts:Uint8Array[])=>{const out=new Uint8Array(parts.reduce((s,b)=>s+b.length,0));let at=0;for(const b of parts){out.set(b,at);at+=b.length;}return out;};
  put("<< /Type /Catalog /Pages 2 0 R >>");
  put("<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(7+i*2)+" 0 R").join(" ")+"] >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /"+"Helvetica-Bold"+" /Encoding /WinAnsiEncoding >>");
  const maskId=7+pages.length*2;
  const pixels=logo.rgb??logo.jpeg;
  if(!pixels)throw Error("Logo inválida.");
  if(logo.rgb&&(logo.rgb.length!==logo.width*logo.height*3||logo.alpha.length!==logo.width*logo.height))throw Error("Dimensões da logo inválidas.");
  objects.push(join([enc.encode("<< /Type /XObject /Subtype /Image /Width "+logo.width+" /Height "+logo.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 "+(logo.rgb?"/SMask "+maskId+" 0 R ":"/Filter /DCTDecode ")+"/Length "+pixels.length+" >>\nstream\n"),pixels,enc.encode("\nendstream")]));
  pages.forEach((page,i)=>{const id=7+i*2;put("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Logo 6 0 R >> >> /Contents "+(id+1)+" 0 R >>");const stream=page.join("\n");put("<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"\nendstream");});
  if(logo.alpha)objects.push(join([enc.encode("<< /Type /XObject /Subtype /Image /Width "+logo.width+" /Height "+logo.height+" /ColorSpace /DeviceGray /BitsPerComponent 8 /Length "+logo.alpha.length+" >>\nstream\n"),logo.alpha,enc.encode("\nendstream")]));
  const parts=[enc.encode("%PDF-1.4\n")];let offset=parts[0]!.length;const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(offset);const bytes=join([enc.encode((i+1)+" 0 obj\n"),obj,enc.encode("\nendobj\n")]);parts.push(bytes);offset+=bytes.length;});
  parts.push(enc.encode("xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+offset+"\n%%EOF\n"));
  return join(parts);
}
