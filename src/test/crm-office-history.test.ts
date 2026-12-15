import {webcrypto} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {freshClaim,signBridge} from "@/lib/crm-bridge.server";
import {receiveOfficeHistory} from "@/lib/crm-office-history.server";
import {admin,loadActor} from "@/lib/actor.server";
import {listRealPilotOrders} from "@/lib/real-pilot.server";
vi.mock("@/lib/actor.server",()=>({admin:vi.fn(),loadActor:vi.fn()}));
vi.mock("@/lib/real-pilot.server",()=>({listRealPilotOrders:vi.fn()}));
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd",crmUser="11111111-1111-4111-8111-111111111111",localOrg="507f0db1-74a3-4177-a64a-763fa695bc48",localUser="3430b12d-19fb-4094-9d58-7611d7b384b4",other="44444444-4444-4444-8444-444444444444";
const secret="fixture-not-a-real-secret-012345678901234567890123456789";
const url="https://consultas.tvbancario.com.br/api/crm-office/history";
function fixture(confirmed=true,role="admin"){
 const chain={select:()=>chain,eq:()=>chain,single:async()=>({data:{id:localOrg},error:null})};
 const db={from:()=>chain,auth:{admin:{getUserById:async()=>({data:{user:{id:localUser,email_confirmed_at:confirmed?"2026-01-01":null}},error:null})}}};
 vi.mocked(admin).mockResolvedValue(db as never);
 vi.mocked(loadActor).mockResolvedValue({userId:localUser,orgId:localOrg,role,partnerAccountId:null,email:null} as never);
 vi.mocked(listRealPilotOrders).mockResolvedValue([]);
}
async function req(sub=crmUser,organization=org,officeAccess:"staff"|"admin"|undefined="staff"){
 const token=await signBridge({...freshClaim("crm","consultas","office-history",sub,organization),officeAccess});
 return new Request(url,{method:"POST",headers:{Authorization:"Bearer "+token}});
}
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);});
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("Office master and CRM operator scope",()=>{
 it("maps distinct signed employees to the same confirmed provider master",async()=>{
  fixture();
  expect((await receiveOfficeHistory(await req())).status).toBe(200);
  expect(listRealPilotOrders).toHaveBeenCalledWith({userId:localUser,orgId:localOrg,crmActorId:crmUser,crmAdmin:false});
  expect((await receiveOfficeHistory(await req(other,org,"admin"))).status).toBe(200);
  expect(listRealPilotOrders).toHaveBeenCalledWith({userId:localUser,orgId:localOrg,crmActorId:other,crmAdmin:true});
 });
 it("rejects foreign tenant, unconfirmed master and revoked master role",async()=>{
  fixture(false);
  expect((await receiveOfficeHistory(await req())).status).toBe(403);
  expect((await receiveOfficeHistory(await req(crmUser,localOrg))).status).toBe(403);
  fixture(true,"parceiro");
  expect((await receiveOfficeHistory(await req())).status).toBe(403);
  expect(listRealPilotOrders).not.toHaveBeenCalled();
 });
 it("rejects missing and wrong-purpose tokens before database lookup",async()=>{
  const wrong=await signBridge(freshClaim("crm","consultas","office-overview",crmUser,org));
  const old=await signBridge(freshClaim("crm","consultas","office-history",crmUser,org));
  for(const token of ["",wrong,old])expect((await receiveOfficeHistory(new Request(url,{method:"POST",headers:{Authorization:"Bearer "+token}}))).status).toBe(403);
  expect(admin).not.toHaveBeenCalled();
 });
});
