import {describe,it,expect,vi} from "vitest";
import {readProductionPreflight,productionKeyStatus,assessPriorityProducts} from "@/lib/partnerhub-preflight.server";
import {D6_MEMBERS} from "@/lib/five-bases";
import type {ProviderProduct} from "@/lib/providers/types";
const product=(slug:string,price=200):ProviderProduct=>({slug,nome:slug,categoria:null,descricao:null,documentos:["cpf"],precoCentavos:price,pedeAutorizacao:slug==="rating"});
const products=[...D6_MEMBERS.map(p=>product(p.slug)),product("rating",2200)];
describe("production supplier preflight, never execution",()=>{
 it("requires a separate commercial key and never reads the network without it",async()=>{
  const fetcher=vi.fn();
  expect(productionKeyStatus({PARTNER_HUB_PROD_API_KEY:"phk_teste_example"})).toBe("invalida");
  expect(await readProductionPreflight({},fetcher as never)).toMatchObject({ok:false,reason:"credential"});
  expect(fetcher).not.toHaveBeenCalled();
 });
 it("requires exact five provider calls for D6, not an extra standalone Serasa",()=>{
  expect(assessPriorityProducts([...products,product("serasa",500)],1200)).toMatchObject({d6:{costCents:1000,sufficientBalance:true,documents:["cpf"],missing:[]},rating:{costCents:2200,sufficientBalance:false,requiresAuthorization:true}});
  expect(assessPriorityProducts(products.filter(p=>p.slug!=="cadin"),10000).d6).toMatchObject({costCents:null,missing:["cadin"],sufficientBalance:false});
  expect(assessPriorityProducts([...products,product("quod")],10000).d6.costCents).toBeNull();
 });
 it("only performs fixed GETs and returns costs, never key or personal information",async()=>{
  const key="phk_mock_commercial";
  const f=vi.fn(async(url:string,init:RequestInit)=>{
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    expect((init.headers as Record<string,string>)["Authorization"]).toBe("Bearer "+key);
    if(url.endsWith("/produtos"))return Response.json({produtos:products});
    if(url.endsWith("/saldo"))return Response.json({saldoCentavos:5000});
    throw Error("Unexpected endpoint");
  });
  const r=await readProductionPreflight({PARTNER_HUB_PROD_API_KEY:key},f as never);
  expect(r).toMatchObject({ok:true,balanceCents:5000,executionEnabled:false,d6:{costCents:1000},rating:{costCents:2200}});
  expect(f).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(r)).not.toContain(key);
 });
});
