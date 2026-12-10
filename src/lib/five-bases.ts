// Versioned composition: legacy D5 orders keep their original five component calls.
export const BUNDLE_SLUG="diagnostico-cinco-bases";
export const BUNDLE_NAME="Diagnóstico Completo — 5 Bases";
export const D6_SLUG="diagnostico-seis-bases";
export const D6_NAME="D6 — Diagnóstico Completo de 6 Bases";
export const BUNDLE_MEMBERS=[
 {slug:"serasa",name:"Serasa"},
 {slug:"spc-brasil",name:"SPC/Serasa"},
 {slug:"boa-vista",name:"SCPC / Boa Vista"},
 {slug:"quod",name:"QUOD"},
 {slug:"cenprot",name:"CENPROT"},
] as const;
export const D6_MEMBERS=[BUNDLE_MEMBERS[1],BUNDLE_MEMBERS[2],BUNDLE_MEMBERS[3],BUNDLE_MEMBERS[4],{slug:"cadin",name:"CADIN"}] as const;
export const D6_BASES=["Serasa","SPC","SCPC / Boa Vista","QUOD","CENPROT","CADIN"] as const;
export const isBundle=(slug:string)=>slug===BUNDLE_SLUG||slug===D6_SLUG;
export const membersFor=(slug:string)=>slug===D6_SLUG?D6_MEMBERS:BUNDLE_MEMBERS;
export function bundleProgress(items:readonly {status:string;slug?:string}[],slug=BUNDLE_SLUG){
 const members=membersFor(slug),complete=items.filter(x=>x.status==="success"||x.status==="no_records").length;
 const exact=items.every(x=>x.slug===undefined)||members.every(m=>items.filter(x=>x.slug===m.slug).length===1);
 return {complete,total:members.length,percent:Math.min(100,complete*100/members.length),review:items.some(x=>["failed","ambiguous"].includes(x.status)),ready:items.length===members.length&&complete===members.length&&exact};
}
