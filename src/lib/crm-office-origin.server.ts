const PUBLIC_ORIGIN="https://consultas.tvbancario.com.br";
/** Only the custom production domain and an explicitly configured production Lovable hostname.
 * Never accept a preview host, a redirect, or a caller-supplied destination.
 */
export function configuredOfficeOrigin(value:string|undefined=process.env["TV_CONSULTAS_INTERNAL_ORIGIN"]){
 if(!value)return PUBLIC_ORIGIN;
 const url=new URL(value);
 if(url.origin===PUBLIC_ORIGIN&&url.pathname==="/"&&!url.search&&!url.hash)return PUBLIC_ORIGIN;
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.pathname!=="/"||url.search||url.hash||!/^[a-z0-9][a-z0-9-]*\.lovable\.app$/.test(url.hostname)||url.hostname.startsWith("id-preview")||url.hostname.includes("--"))throw Error("Origem interna inválida.");
 return url.origin;
}
export function officeOriginAllowed(request:Request){
 const origin=new URL(request.url).origin;
 if(origin===PUBLIC_ORIGIN)return true;
 try{return origin===configuredOfficeOrigin();}catch{return false;}
}
