import { GROUP_LOGO_DATA_URL } from "@/lib/group-brand";
export function BrandLogo({className="h-auto w-64"}:{className?:string}){
  return <img src={GROUP_LOGO_DATA_URL} alt="Thiago Vieira Group — Soluções Financeiras" width={400} height={81} className={className+" object-contain"} />;
}
export function BrandMark({className="h-8 w-8"}:{className?:string}){
 return <span className={className+" inline-flex shrink-0 items-center justify-center rounded-md border border-gold/40 font-serif font-semibold text-gold"} aria-label="TV Consultas">TV</span>;
}
