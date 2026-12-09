import { buildInstitutionalPdf, type ReportInput } from "./institutional-report";

export async function downloadInstitutionalReport(report: ReportInput, logoDataUrl: string, id: string) {
  const img = new Image();
  await new Promise<void>((resolve,reject)=>{
    img.onload=()=>resolve();
    img.onerror=()=>reject(new Error("Não foi possível decodificar a logo oficial."));
    img.src=logoDataUrl;
  });
  if(!img.naturalWidth || !img.naturalHeight) throw new Error("Logo oficial inválida.");
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1200/img.naturalWidth,1200/img.naturalHeight);
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext("2d");
  if(!ctx)throw new Error("Não foi possível preparar a logo.");
  ctx.fillStyle="#021226";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const jpeg=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Não foi possível preparar a imagem.")),"image/jpeg",0.96));
  const pdf=buildInstitutionalPdf(report,{jpeg:new Uint8Array(await jpeg.arrayBuffer()),width:canvas.width,height:canvas.height});
  const blob=new Blob([new Uint8Array(pdf)],{type:"application/pdf"});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement("a");
  anchor.href=url;
  anchor.download="Thiago-Vieira-Relatorio-"+id+".pdf";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
