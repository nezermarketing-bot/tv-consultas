import {webcrypto} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {freshClaim,signBridge,officeIdentityProof} from "@/lib/crm-bridge.server";
import {receiveOfficeHistory} from "@/lib/crm-office-history.server";
import {admin,loadActor} from "@/lib/actor.server";
import {listRealPilotOrders} from "@/lib/real-pilot.server";
vi.mock("@/lib/actor.server",()=>({admin:vi.fn(),loadActor:vi.fn()}));
vi.mock("@/lib/real-pilot.server",()=>({listRealPilotOrders:vi.fn()}));
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd",crmUser="11111111-1111-4111-8111-111111111111",localOrg="22222222-2222-4222-8222-222222222222",localUser="33333333-3333-4333-8333-333333333333",other="44444444-4444-4444-8444-444444444444";
const secret="fixture-not-a-real-secret-012345678901234567890123456789",email="admin@example.invalid";
const url="https://consultas.tvbancario.com.br/api/crm-office/history";
function fixture(users:Array<{id:string;email:string;confirmed:boolean}>,role="admin"){
 const memberships={data:users.map(u=>({user_id:u.id})),error:null};
 const chain={select:()=>chain,eq:()=>chain,is:()=>chain,single:async()=>({data:{id:localOrg},error:null}),limit:async()=>memberships};
 const db={from:()=>chain,auth:{admin:{getUserById:async(id:string)=>{const u=users.find(x=>x.id===id);return {data:{user:u?{id:u.id,email:u.email,email_confirmed_at:u.confirmed?"2026-01-01":null}:null},error:null};}}}};
 vi.mocked(admin).mockResolvedValue(db as never);
 vi.mocked(loadActor).mockResolvedValue({userId:localUser,orgId:localOrg,role,partnerAccountId:null,email} as never);
 vi.mocked(listRealPilotOrders).mockResolvedValue([]);
}
async function req(address=email,organization=org){
 const token=await signBridge({...freshClaim("crm","consultas","office-history",crmUser,organization),identity:await officeIdentityProof(address)});
 return new Request(url,{method:"POST",headers:{Authorization:"Bearer "+token}});
}
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);});
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("Office history identity and scope",()=>{
 it("maps only the confirmed local administrator and preserves ownership",async()=>{
  fixture([{id:localUser,email,confirmed:true},{id:other,email:"other@example.invalid",confirmed:true}]);
  const result=await receiveOfficeHistory(await req(" Admin@example.invalid "));
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(listRealPilotOrders).toHaveBeenCalledWith({userId:localUser,orgId:localOrg});
  expect(await result.json()).toEqual({ok:true,orders:[]});
 });
 it("rejects wrong tenant, unconfirmed address, ambiguous match and revoked role",async()=>{
  fixture([{id:localUser,email,confirmed:false}]);
  expect((await receiveOfficeHistory(await req())).status).toBe(403);
  expect((await receiveOfficeHistory(await req(email,localOrg))).status).toBe(403);
  fixture([{id:localUser,email,confirmed:true},{id:other,email,confirmed:true}]);
  expect((await receiveOfficeHistory(await req())).status).toBe(403);
  fixture([{id:localUser,email,confirmed:true}],"parceiro");
  expect((await receiveOfficeHistory(await req())).status).toBe(403);
  expect(listRealPilotOrders).not.toHaveBeenCalled();
 });
 it("rejects missing and wrong-purpose tokens before database lookup",async()=>{
  const wrong=await signBridge(freshClaim("crm","consultas","office-overview",crmUser,org));
  for(const token of ["",wrong])expect((await receiveOfficeHistory(new Request(url,{method:"POST",headers:{Authorization:"Bearer "+token}}))).status).toBe(403);
  expect(admin).not.toHaveBeenCalled();
 });
});
