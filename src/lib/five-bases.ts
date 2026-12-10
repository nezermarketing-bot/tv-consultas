export const BUNDLE_SLUG="diagnostico-cinco-bases";
export const BUNDLE_NAME="Diagnóstico Completo — 5 Bases";
export const BUNDLE_MEMBERS=[
 {slug:"serasa",name:"Serasa"},
 {slug:"spc-brasil",name:"SPC/Serasa"},
 {slug:"boa-vista",name:"SCPC / Boa Vista"},
 {slug:"quod",name:"QUOD"},
 {slug:"cenprot",name:"CENPROT"},
] as const;
export function bundleProgress(items:readonly {status:string}[]){
 const complete=items.filter(x=>x.status==="success"||x.status==="no_records").length;
 return {complete,total:5,percent:complete*20,review:items.some(x=>["failed","ambiguous"].includes(x.status)),ready:items.length===5&&complete===5};
}
