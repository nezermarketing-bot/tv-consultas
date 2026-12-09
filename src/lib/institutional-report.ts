// Relatório derivado; o documento original da fonte permanece intacto.
// PDF A4, fontes padrão PDF (Times e Helvetica), sem dependências externas.
export const BRAND_LOGO_URL = "https://tvbancario.com.br/__l5e/assets-v1/4519258f-7777-41c5-8ef2-3206abbbfe63/logo-horizontal.png";
export type ReportValue = string | number | boolean | null | ReportValue[] | { [key: string]: ReportValue | undefined };
export interface ReportInput {
  product: string; titular: string | null; document: string; protocol: string;
  purpose: string; date: string; test: boolean; status: string;
  verdict: { tom: string; titulo: string; texto: string } | null;
  score: ReportValue;
  indicators: { rotulo: string; valor: string; tom?: string }[];
  tables: { titulo: string; colunas: string[]; linhas: ReportValue[][]; total?: ReportValue }[];
  diagnostic: ReportValue;
  source: string;
}
export interface ReportLogo { jpeg: Uint8Array; width: number; height: number }
const W=595, H=842, M=43, CW=W-2*M, BOTTOM=64;
// Converted from official site's navy-ink / gold / bone OKLCH tokens.
const NAVY="0.0066 0.0704 0.1485", GOLD="0.7848 0.6528 0.3836", INK="0.09 0.14 0.21", GRAY="0.33 0.38 0.45", LIGHT="0.9654 0.9546 0.9327";
const enc = new TextEncoder();
const cp: Record<string, number> = {"€":128,"‚":130,"ƒ":131,"„":132,"…":133,"†":134,"‡":135,"ˆ":136,"‰":137,"Š":138,"‹":139,"Œ":140,"Ž":142,"‘":145,"’":146,"“":147,"”":148,"•":149,"–":150,"—":151,"˜":152,"™":153,"š":154,"›":155,"œ":156,"ž":158,"Ÿ":159};
function literal(s: string) {
  return Array.from(s.normalize("NFC")).map(c=>{
    const v=c.charCodeAt(0), n=cp[c]??(v>=32&&v<=255?v:63);
    return n<127 && n>=32 && ![40,41,92].includes(n)?String.fromCharCode(n):"\\"+n.toString(8).padStart(3,"0");
  }).join("");
}
function plain(v: unknown): string {
  return v==null?"Não informado":typeof v==="object"?JSON.stringify(v):String(v);
}
function wrap(s: string, size: number, width: number) {
  // Conservative line width; long uninterrupted values split without dropping characters.
  const limit=Math.max(8,Math.floor(width/(size*0.61)));
  const lines:string[]=[];
  for(const paragraph of s.replace(/\r/g,"").split("\n")){
    let line="";
    for(const word of paragraph.split(/\s+/)){
      if(!word)continue;
      if(line && line.length+word.length+1>limit){lines.push(line);line="";}
      let tail=word;
      while(tail.length>limit){lines.push(tail.slice(0,limit));tail=tail.slice(limit);}
      line+=(line?" ":"")+tail;
    }
    lines.push(line);
  }
  return lines;
}
export function buildInstitutionalPdf(r:ReportInput, logo:ReportLogo):Uint8Array {
  if(!logo.jpeg.length||logo.width<=0||logo.height<=0)throw new Error("Logo institucional indisponível.");
  const pages:string[][]=[];
  let p:string[]=[], y=0;
  const rect=(x:number,top:number,w:number,h:number,color:string)=>p.push(color+" rg "+x+" "+(H-top-h)+" "+w+" "+h+" re f");
  const text=(s:string,x:number,top:number,size=10,font="F1",color=INK)=>p.push("BT /"+font+" "+size+" Tf "+color+" rg 1 0 0 1 "+x+" "+(H-top-size)+" Tm ("+literal(s)+") Tj ET");
  function line(s:string,size=10,font="F1",color=INK,indent=0){
    for(const t of wrap(s,size,CW-indent)){ensure(size+5);text(t,M+indent,y,size,font,color);y+=size+5;}
  }
  function image(x:number,top:number,w:number,maxH:number){
    const h=Math.min(maxH,w*logo.height/logo.width), actualW=h*logo.width/logo.height;
    p.push("q "+actualW+" 0 0 "+h+" "+x+" "+(H-top-h)+" cm /Logo Do Q");
  }
  function footer(n:number,total:number,cover:boolean){
    rect(M,H-49,CW,0.7,cover?GOLD:LIGHT);
    text("tvbancario.com.br | Confidencial",M,H-41,8,"F1",cover?"0.9 0.9 0.9":GRAY);
    text("Página "+n+" de "+total,W-113,H-41,8,"F1",cover?"0.9 0.9 0.9":GRAY);
  }
  function bodyPage(){
    p=[];pages.push(p);
    rect(0,0,W,78,NAVY);image(M,8,165,58);
    text("RELATÓRIO DE CONSULTA",W-190,22,9,"F2","1 1 1");
    text(r.document,W-190,39,9,"F1","1 1 1");
    rect(0,78,W,2,GOLD); y=99;
    if(r.test){rect(M,y,CW,22,LIGHT);text("AMBIENTE DE TESTE — DADOS FICTÍCIOS",M+8,y+5,10,"F2");y+=31;}
  }
  function ensure(h:number){if(y+h>H-BOTTOM)bodyPage();}
  function section(s:string){
    ensure(58);y+=12;rect(M,y,CW,1,GOLD);y+=8;line(s,19,"F3");y+=5;
  }
  function pair(k:string,v:unknown){line(k+" : "+plain(v),10);y+=3;}
  function tableRow(values:unknown[], widths:number[], header=false){
    const cells=values.map((v,i)=>wrap(plain(v),9,(widths[i]??CW)-14));
    const max=Math.max(1,...cells.map(c=>c.length));
    let offset=0;
    while(offset<max){
      ensure(32);
      const count=Math.min(max-offset,Math.max(1,Math.floor((H-BOTTOM-y-12)/13)));
      const h=count*13+12;
      rect(M,y,CW,h,header?NAVY:LIGHT);
      let x=M;
      widths.forEach((w,i)=>{(cells[i]??[]).slice(offset,offset+count).forEach((t,j)=>text(t,x+7,y+6+j*13,9,header?"F2":"F1",header?"1 1 1":INK));x+=w;});
      y+=h+2;offset+=count;
      if(offset<max)bodyPage();
    }
  }
  // Capa institucional.
  p=[];pages.push(p);rect(0,0,W,H,NAVY);image(M,35,240,140);
  rect(M,204,46,3,GOLD);
  text("THIAGO VIEIRA | ADVOCACIA BANCÁRIA",M,222,10,"F2",GOLD);
  text("Relatório de Consulta",M,248,34,"F3","1 1 1");
  let cy=310;
  for(const s of wrap(r.product,19,CW)){text(s,M,cy,19,"F3","1 1 1");cy+=25;}
  cy+=15;
  for(const s of [r.titular??"Titular não informado",r.document,"Protocolo: "+r.protocol,"Finalidade: "+r.purpose,"Consulta: "+r.date]){
    for(const t of wrap(s,12,CW)){if(cy>H-180)break;text(t,M,cy,12,"F1","1 1 1");cy+=18;}
  }
  if(r.test)text("TESTE — DADOS FICTÍCIOS",M,H-145,13,"F2",GOLD);
  text("Relatório institucional derivado dos dados da fonte.",M,H-104,10,"F1","1 1 1");
  bodyPage();
  section("01  Resumo da consulta");
  pair("Titular",r.titular);pair("Documento",r.document);pair("Produto",r.product);pair("Protocolo",r.protocol);pair("Data da consulta",r.date);pair("Finalidade",r.purpose);
  if(r.verdict){ensure(54);line(r.verdict.titulo,14,"F2");line(r.verdict.texto);pair("Classificação informada",r.verdict.tom);}
  else line(r.status==="no_records"?"Nada consta no retorno da fonte.":"Conclusão detalhada não informada pela fonte.");
  if(r.score!=null)pair("Score informado",r.score);
  if(r.indicators.length){section("02  Indicadores avaliados");for(const i of r.indicators){pair(i.rotulo,i.valor);}}
  if(r.tables.length){section("03  Registros encontrados");for(const t of r.tables){
    ensure(70);line(t.titulo,13,"F2");if(t.total!=null)pair("Total informado",t.total);
    const cols=t.colunas;const n=Math.max(cols.length,...t.linhas.map(row=>row.length),1);
    if(n<=5){const widths=Array(n).fill(CW/n) as number[];const headings=Array.from({length:n},(_,i)=>cols[i]??"Campo "+(i+1));tableRow(headings,widths,true);for(const row of t.linhas){if(y+42>H-BOTTOM){bodyPage();tableRow(headings,widths,true);}tableRow(Array.from({length:n},(_,i)=>row[i]),widths);}}
    else {for(const [index,row] of t.linhas.entries()){ensure(48);line("Registro "+(index+1),11,"F2");row.forEach((v,i)=>pair(cols[i]??"Campo "+(i+1),v));}}
    if(!t.linhas.length)line("Nenhum registro informado nesta tabela.");y+=8;
  }}
  if(r.diagnostic!=null){section("04  Diagnóstico informado pela fonte");
    function visit(v:unknown,path:string,depth:number){if(depth>30){pair(path,v);return;}if(v&&typeof v==="object"){const entries=Object.entries(v);if(!entries.length)pair(path,v);else for(const [k,item] of entries)visit(item,path?path+" / "+k:k,depth+1);}else pair(path||"Valor",v);}
    visit(r.diagnostic,"",0);
  }
  section("Avisos e origem dos dados");
  line("Fonte dos dados: "+r.source+". Documento institucional derivado do resultado estruturado recebido, não é o PDF original da fonte. Campos adicionais que não estejam no retorno estruturado podem constar apenas no original arquivado.");
  line("Documento confidencial, de uso restrito à finalidade informada. Os registros refletem a consulta na data indicada e podem mudar. Este relatório auxilia a análise, não constitui garantia de crédito nem parecer jurídico. Trate os dados conforme a Lei 13.709/2018 (LGPD).");
  if(r.test)line("ATENÇÃO: dados fictícios de sandbox. Não utilizar em decisões reais.",11,"F2");
  pages.forEach((page,i)=>{p=page;footer(i+1,pages.length,i===0);});
  // Objetos PDF e xref com offsets em bytes; o JPEG não é recompactado.
  const objects:Uint8Array[]=[];
  const put=(v:string)=>objects.push(enc.encode(v));
  const join=(parts:Uint8Array[])=>{const out=new Uint8Array(parts.reduce((s,b)=>s+b.length,0));let at=0;for(const b of parts){out.set(b,at);at+=b.length;}return out;};
  put("<< /Type /Catalog /Pages 2 0 R >>");
  put("<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(7+i*2)+" 0 R").join(" ")+"] >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  put("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
  objects.push(join([enc.encode("<< /Type /XObject /Subtype /Image /Width "+logo.width+" /Height "+logo.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+logo.jpeg.length+" >>\nstream\n"),logo.jpeg,enc.encode("\nendstream")]));
  pages.forEach((page,i)=>{const id=7+i*2;put("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Logo 6 0 R >> >> /Contents "+(id+1)+" 0 R >>");const stream=page.join("\n");put("<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"\nendstream");});
  const parts=[enc.encode("%PDF-1.4\n")];let offset=parts[0]!.length;const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(offset);const bytes=join([enc.encode((i+1)+" 0 obj\n"),obj,enc.encode("\nendobj\n")]);parts.push(bytes);offset+=bytes.length;});
  parts.push(enc.encode("xref\n0 "+offsets.length+"\n0000000000 65535 f \n"+offsets.slice(1).map(x=>String(x).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+offset+"\n%%EOF\n"));
  return join(parts);
}
