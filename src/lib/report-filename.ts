/** Institutional filenames contain only ASCII uppercase words separated by hyphens.
 * Never infer the titular from the authorization reference or document number.
 */
function filenameToken(value:string|null|undefined){
 return (value??"").normalize("NFKD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-Z0-9]+/g,"-").replace(/^-+|-+$/g,"");
}
export function institutionalReportFilename(report:{product:string;titular:string|null}){
 const product=filenameToken(report.product);
 let label:string;
 if(/^D6(?:-|$)/.test(product)||/(?:^|-)6-BASES(?:-|$)/.test(product))label="DE-CREDITO-D6";
 else if(/^D5(?:-|$)/.test(product)||/(?:^|-)5-BASES(?:-|$)/.test(product))label="DE-CREDITO-D5";
 else if(/^RATING(?:-|$)/.test(product))label="DE-RATING";
 else if(product==="SPC-BRASIL"||(/(?:^|-)SPC(?:-|$)/.test(product)&&/(?:^|-)SERASA(?:-|$)/.test(product)))label="SPC-SERASA";
 else if(/(?:^|-)BOA-VISTA(?:-|$)/.test(product)||product==="SCPC")label="SCPC-BOA-VISTA";
 else label=product||"DE-CREDITO";
 const base="THIAGO-VIEIRA-RELATORIO-"+label+"-"+(filenameToken(report.titular)||"TITULAR-NAO-INFORMADO");
 // Keep pathological input within a portable filesystem component limit.
 return base.slice(0,240).replace(/-+$/g,"")+".pdf";
}
