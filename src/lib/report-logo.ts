// Preserve the supplied artwork at native resolution. Only remove the legacy navy matte.
export function prepareReportLogo(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  const count=width*height;
  if(!Number.isSafeInteger(count)||width<1||height<1||rgba.length!==count*4)throw Error("Logo oficial inválida.");
  const rgb=new Uint8Array(count*3),alpha=new Uint8Array(count);
  const opaque=!rgba.some((v,i)=>i%4===3&&v!==255);
  const bg=[2,18,38];
  for(let i=0;i<count;i++){
    const at=i*4;
    const a=opaque?Math.max(0,Math.min(1,(rgba[at]!-12)/145)):rgba[at+3]!/255;
    alpha[i]=Math.round(a*255);
    for(let k=0;k<3;k++)rgb[i*3+k]=opaque?Math.round(Math.max(0,Math.min(255,(rgba[at+k]!-bg[k]!*(1-a))/Math.max(a,.001)))):rgba[at+k]!;
  }
  return {rgb,alpha,width,height};
}
