import {webcrypto} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {createPartnerHubAdapter,PARTNER_HUB_BASE} from "@/lib/providers/partnerhub.server";
import {freshClaim,officePayloadHash,signBridge} from "@/lib/crm-bridge.server";
import {receiveOfficeRecharge} from "@/lib/crm-office-recharge.server";
import {resolveOfficeOwner} from "@/lib/crm-office-history.server";
import {admin} from "@/lib/actor.server";
vi.mock("@/lib/crm-office-history.server",()=>({resolveOfficeOwner:vi.fn()}));
vi.mock("@/lib/actor.server",()=>({admin:vi.fn()}));
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd",staff="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
const owner={orgId:org,userId:staff,crmActorId:staff,crmAdmin:false};
const secret="fixture-not-a-real-secret-for-offline-tests-1234567890",key="phk_fixture_not_real";
const pix={copiaCola:"00020126000000000000000000",qrCodeBase64:"iVBORw0KGgoAAAB=",expiraEm:"2099-12-16T15:00:00.000Z"};
const created={id:321,situacao:"aguardando",valorCentavos:10000,saldo:"api",pix,criadoEm:"2099-12-16T14:30:00.000Z",pagoEm:null,saldoCentavos:15230,teste:false,recarga:"https://example.invalid/ignored"};
const paid={...created,situacao:"pago",pix:null,pagoEm:"2099-12-16T14:35:00.000Z",saldoCentavos:25230};
const fetcher=vi.fn(),rpc=vi.fn();
function response(body:unknown,status=200){return Response.json(body,{status});}
async function request(op:"create"|"status",body:unknown,user=staff,signed:unknown=body){
 const raw=JSON.stringify(body),token=await signBridge({...freshClaim("crm","consultas",op==="create"?"office-recharge-create":"office-recharge-status",user,org),officeAccess:"staff",payloadHash:await officePayloadHash(JSON.stringify(signed))});
 return new Request("https://consultas.tvbancario.com.br/api/crm-office/recharge-"+op,{method:"POST",headers:{"X-TV-Office-Assertion":token,"Content-Type":"application/json"},body:raw});
}
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.stubGlobal("fetch",fetcher);vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);vi.stubEnv("PARTNER_HUB_PROD_API_KEY",key);vi.mocked(resolveOfficeOwner).mockResolvedValue(owner);rpc.mockResolvedValue({data:true,error:null});vi.mocked(admin).mockResolvedValue({rpc} as never);});
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("Partner Hub master recharge adapter (mock fetch only)",()=>{
 it("posts the exact amount once to the fixed production base",async()=>{
  fetcher.mockResolvedValueOnce(response(created,201));
  const r=await createPartnerHubAdapter(key).createRecharge(10000);
  expect(r).toMatchObject({ok:true,data:{id:321,valorCentavos:10000,situacao:"aguardando",pix}});
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(PARTNER_HUB_BASE+"/recargas",expect.objectContaining({method:"POST",body:JSON.stringify({valorCentavos:10000}),redirect:"manual",headers:expect.objectContaining({Authorization:"Bearer "+key})}));
  if(r.ok)expect(r.data).not.toHaveProperty("recarga");
 });
 it.each([{saldo:"painel"},{valorCentavos:99},{teste:true},{pix:{...pix,qrCodeBase64:"<svg/>"}},{situacao:"pago"}])("rejects invalid create response %j",async patch=>{
  fetcher.mockResolvedValueOnce(response({...created,...patch},201));
  expect((await createPartnerHubAdapter(key).createRecharge(10000)).ok).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it("never retries POST on timeout, HTTP failure or redirect",async()=>{
  fetcher.mockRejectedValueOnce(new Error("network"));
  const a=createPartnerHubAdapter(key);expect((await a.createRecharge(10000)).ok).toBe(false);
  fetcher.mockResolvedValueOnce(response({},503));expect((await a.createRecharge(10000)).ok).toBe(false);
  fetcher.mockResolvedValueOnce(new Response(null,{status:302,headers:{Location:"https://example.invalid"}}));expect((await a.createRecharge(10000)).ok).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(3);
 });
 it("read-only status confirms payment and rejects a different amount/id",async()=>{
  const a=createPartnerHubAdapter(key);
  fetcher.mockResolvedValueOnce(response(paid));expect(await a.getRecharge(321,10000)).toMatchObject({ok:true,data:{situacao:"pago",pix:null}});
  fetcher.mockResolvedValueOnce(response({situacao:"expirado",pix:null}));expect(await a.getRecharge(321,10000)).toMatchObject({ok:true,data:{situacao:"expirado",id:321,valorCentavos:10000}});
  fetcher.mockResolvedValueOnce(response({...paid,id:322}));expect((await a.getRecharge(321,10000)).ok).toBe(false);
  expect(fetcher).toHaveBeenCalledWith(PARTNER_HUB_BASE+"/recargas/321",expect.objectContaining({method:"GET"}));
 });
});
describe("signed office recharge endpoints",()=>{
 const input={valorCentavos:10000,confirmar:true};
 it("requires signed request, confirmed owner and explicit generation",async()=>{
  expect((await receiveOfficeRecharge(await request("create",{...input,valorCentavos:1},staff,input),"create")).status).toBe(403);
  vi.mocked(resolveOfficeOwner).mockResolvedValueOnce(null);
  expect((await receiveOfficeRecharge(await request("create",input),"create")).status).toBe(403);
  expect((await receiveOfficeRecharge(await request("create",{...input,confirmar:false}),"create")).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
 });
 it("consumes one-time assertion and binds status receipt to the authenticated creator",async()=>{
  fetcher.mockResolvedValueOnce(response(created,201));
  const req=await request("create",input),replay=req.clone();
  const res=await receiveOfficeRecharge(req,"create");expect(res.status).toBe(201);const body=await res.json();expect(body.receipt).toMatchObject({id:321,valorCentavos:10000,proof:expect.stringMatching(/^[a-f0-9]{64}$/)});
  rpc.mockResolvedValueOnce({data:false,error:null});
  expect((await receiveOfficeRecharge(replay,"create")).status).toBe(403);
  expect((await receiveOfficeRecharge(await request("status",body.receipt,other),"status")).status).toBe(403);
  expect((await receiveOfficeRecharge(await request("status",{...body.receipt,id:322}),"status")).status).toBe(403);
  fetcher.mockResolvedValueOnce(response(paid));
  const status=await receiveOfficeRecharge(await request("status",body.receipt),"status");
  expect(status.status).toBe(200);expect(await status.json()).toMatchObject({ok:true,recharge:{id:321,situacao:"pago"}});
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenCalledTimes(2);
 });
 it("refuses missing production credential without calling provider",async()=>{
  vi.stubEnv("PARTNER_HUB_PROD_API_KEY","");
  expect((await receiveOfficeRecharge(await request("create",input),"create")).status).toBe(503);expect(fetcher).not.toHaveBeenCalled();
 });
});
