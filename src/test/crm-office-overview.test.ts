import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {webcrypto} from "node:crypto";
import {freshClaim,signBridge} from "@/lib/crm-bridge.server";
import {receiveOfficeOverview} from "@/lib/crm-office-overview.server";
import {officeReviewExposure} from "@/lib/real-pilot.server";
import {D6_MEMBERS} from "@/lib/five-bases";
vi.mock("@/lib/real-pilot.server",()=>({officeReviewExposure:vi.fn()}));
import {readProductionPreflight} from "@/lib/partnerhub-preflight.server";
vi.mock("@/lib/partnerhub-preflight.server",()=>({readProductionPreflight:vi.fn()}));
const secret="fixture-not-a-real-secret-012345678901234567890123456789";
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd";
const actor="11111111-1111-4111-8111-111111111111";
const url="https://consultas.tvbancario.com.br/api/crm-office/overview";
const group={missing:[],costCents:1643,documents:["cpf"],requiresAuthorization:true,sufficientBalance:true};
beforeEach(()=>{
 vi.stubGlobal("crypto",webcrypto);
 vi.mocked(officeReviewExposure).mockResolvedValue(2200);
 vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);
 vi.mocked(readProductionPreflight).mockResolvedValue({ok:true,keyStatus:"configurada",balanceCents:2857,d6:group,rating:{...group,costCents:2200},individual:D6_MEMBERS.map(p=>({...p,...group,costCents:200})),executionEnabled:false});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
function request(token:string,method="POST",address=url){return new Request(address,{method,headers:{Authorization:"Bearer "+token}});}
describe("CRM native office read-only endpoint",()=>{
 it("rejects missing, invalid, wrong-purpose and wrong-org assertions without querying provider",async()=>{
  for(const token of ["", "invalid",await signBridge(freshClaim("crm","consultas","login",actor,org)),await signBridge(freshClaim("crm","consultas","office-overview",actor,actor))]){
   expect((await receiveOfficeOverview(request(token))).status).toBe(403);
  }
  expect(readProductionPreflight).not.toHaveBeenCalled();
 });
 it("rejects wrong HTTP method and host",async()=>{
  const token=await signBridge({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff"});
  expect((await receiveOfficeOverview(request(token,"GET"))).status).toBe(405);
  expect((await receiveOfficeOverview(request(token,"POST","https://example.invalid/api/crm-office/overview"))).status).toBe(403);
  expect(readProductionPreflight).not.toHaveBeenCalled();
 });
 it("returns only catalog and balance, not supplier credentials or execution access",async()=>{
  const token=await signBridge({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff"});
  const r=await receiveOfficeOverview(request(token));
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  const data=await r.json();
  expect(Object.keys(data).sort()).toEqual(["balanceCents","executionEnabled","ok","products","reviewExposureCents"]);
  expect(data.executionEnabled).toBe(true);
  expect(data.balanceCents).toBe(2857);
  expect(data.reviewExposureCents).toBe(0);
  expect(data.products).toHaveLength(7);
  expect(data.products.find((p:{slug:string})=>p.slug==="rating").sufficientBalance).toBe(true);
  expect(data.products.every((p:{sufficientBalance:boolean})=>p.sufficientBalance)).toBe(true);
  expect(readProductionPreflight).toHaveBeenCalledTimes(1);
 });
 it.each([2200,2199])("uses only the actual provider balance (%i cents)",async(balanceCents)=>{
  vi.mocked(readProductionPreflight).mockResolvedValueOnce({ok:true,keyStatus:"configurada",balanceCents,d6:group,rating:{...group,costCents:2200},individual:D6_MEMBERS.map(p=>({...p,...group,costCents:200})),executionEnabled:false});
  const token=await signBridge({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff"});
  const data=await (await receiveOfficeOverview(request(token))).json();
  expect(data.products.find((p:{slug:string})=>p.slug==="rating").sufficientBalance).toBe(balanceCents>=2200);
  expect(data.products.find((p:{slug:string})=>p.slug==="diagnostico-seis-bases").sufficientBalance).toBe(true);
 });
 it("disables purchases when migration is absent",async()=>{
  vi.mocked(officeReviewExposure).mockRejectedValueOnce(Error("missing migration"));
  const token=await signBridge({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff"});
  const data=await (await receiveOfficeOverview(request(token))).json();
  expect(data.executionEnabled).toBe(false);
  expect(data.products.every((p:{sufficientBalance:boolean})=>!p.sufficientBalance)).toBe(true);
 });
 it("fails closed when the provider does not return a confirmed balance",async()=>{
  vi.mocked(readProductionPreflight).mockResolvedValueOnce({ok:false,keyStatus:"configurada",reason:"provider_read",catalogStatus:503,balanceStatus:503});
  const token=await signBridge({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff"});
  const r=await receiveOfficeOverview(request(token));
  expect(r.status).toBe(503);
  expect(await r.json()).toEqual({ok:false});
 });
});
