// Server-only, GET-only preflight. This cannot activate production or buy consultations.
import {createPartnerHubAdapter} from "./providers/partnerhub.server";
import {D6_MEMBERS} from "./five-bases";
import type {ProviderProduct} from "./providers/types";

export function productionKeyStatus(source: Record<string,string|undefined> = process.env) {
  const key = source["PARTNER_HUB_PROD_API_KEY"] ?? "";
  return !key ? "ausente" as const : /^phk_[A-Za-z0-9_-]+$/.test(key) && !key.startsWith("phk_teste_") ? "configurada" as const : "invalida" as const;
}
export function assessPriorityProducts(products: readonly ProviderProduct[], balanceCents: number) {
  const group = (slugs: readonly string[]) => {
    const matches=slugs.map(slug=>products.filter(p=>p.slug===slug));
    const missing=slugs.filter((_,i)=>matches[i]!.length!==1);
    const items=matches.filter(m=>m.length===1).map(m=>m[0]!);
    const cost=missing.length===0?items.reduce((sum,p)=>sum+p.precoCentavos,0):null;
    const validCost=cost!==null&&Number.isSafeInteger(cost)&&cost>=0?cost:null;
    const documents=["cpf","cnpj"].filter(doc=>items.length===slugs.length&&items.every(p=>p.documentos.includes(doc as "cpf"|"cnpj")));
    return {missing,costCents:validCost,documents,requiresAuthorization:items.some(p=>p.pedeAutorizacao),sufficientBalance:validCost!==null&&Number.isSafeInteger(balanceCents)&&balanceCents>=validCost};
  };
  return {d6:group(D6_MEMBERS.map(p=>p.slug)),rating:group(["rating"]),individual:D6_MEMBERS.map(p=>({...p,...group([p.slug])}))};
}
export async function readProductionPreflight(source: Record<string,string|undefined> = process.env, fetcher?:typeof fetch) {
  const keyStatus=productionKeyStatus(source);
  if(keyStatus!=="configurada") return {ok:false as const,keyStatus,reason:"credential"};
  // Deliberately do not call resolveApiKey("production"); production purchase stays blocked.
  const adapter=createPartnerHubAdapter(source["PARTNER_HUB_PROD_API_KEY"]!,fetcher?{fetch:fetcher}:{});
  const [catalog,balance]=await Promise.all([adapter.listProducts(),adapter.getBalance()]);
  if(!catalog.ok||!balance.ok)return {ok:false as const,keyStatus,reason:"provider_read",catalogStatus:catalog.status,balanceStatus:balance.status};
  const balanceCents=balance.data.saldoCentavos;
  return {ok:true as const,keyStatus,balanceCents,...assessPriorityProducts(catalog.data,balanceCents),executionEnabled:false as const};
}
