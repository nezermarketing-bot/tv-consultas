import {webcrypto} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {freshClaim,signBridge,officePayloadHash} from "@/lib/crm-bridge.server";
import {receiveOfficeOperation} from "@/lib/crm-office-execution.server";
import {resolveOfficeOwner} from "@/lib/crm-office-history.server";
import {admin} from "@/lib/actor.server";
import {beginRealPilot,advanceRealPilot,realPilotStatus} from "@/lib/real-pilot.server";
vi.mock("@/lib/crm-office-history.server",()=>({resolveOfficeOwner:vi.fn()}));
vi.mock("@/lib/actor.server",()=>({admin:vi.fn()}));
vi.mock("@/lib/real-pilot.server",()=>({beginRealPilot:vi.fn(),advanceRealPilot:vi.fn(),realPilotStatus:vi.fn()}));
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd",actor="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222",owner={orgId:org,userId:actor,crmActorId:actor,crmAdmin:false};
const secret="fixture-not-a-real-secret-012345678901234567890123456789";
const intent={slug:"quod",document:"00000000001",authorizationRef:"fixture only",attempt:id,expectedCost:200,confirmRealCharge:true,confirmAuthorization:true};
const url="https://consultas.tvbancario.com.br/api/crm-office/start";
const rpc=vi.fn();
async function request(body:unknown,purpose:"office-start"|"office-progress"|"office-status"="office-start",signedBody:unknown=body){
 const raw=JSON.stringify(body),token=await signBridge({...freshClaim("crm","consultas",purpose,actor,org),officeAccess:"staff",payloadHash:await officePayloadHash(JSON.stringify(signedBody))});
 return new Request(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:raw});
}
beforeEach(()=>{
 vi.stubGlobal("crypto",webcrypto);vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);
 vi.mocked(resolveOfficeOwner).mockResolvedValue(owner);
 rpc.mockResolvedValue({data:true,error:null});vi.mocked(admin).mockResolvedValue({rpc} as never);
 vi.mocked(beginRealPilot).mockResolvedValue({id});
});
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("Office execution bridge, no real provider calls",()=>{
 it("requires matching signed body, correct purpose and confirmed owner",async()=>{
  expect((await receiveOfficeOperation(await request({...intent,expectedCost:300},"office-start",intent),"start")).status).toBe(403);
  expect((await receiveOfficeOperation(await request(intent,"office-status"),"start")).status).toBe(403);
  vi.mocked(resolveOfficeOwner).mockResolvedValueOnce(null);
  expect((await receiveOfficeOperation(await request(intent),"start")).status).toBe(403);
  expect(beginRealPilot).not.toHaveBeenCalled();
 });
 it("requires explicit authorization and charge consent, consumes a write nonce",async()=>{
  expect((await receiveOfficeOperation(await request({...intent,confirmRealCharge:false}),"start")).status).toBe(409);
  const req=await request(intent),replay=req.clone();
  expect(await (await receiveOfficeOperation(req,"start")).json()).toEqual({ok:true,id});
  expect(beginRealPilot).toHaveBeenCalledWith(owner,intent);
  rpc.mockResolvedValueOnce({data:false,error:null});
  expect((await receiveOfficeOperation(replay,"start")).status).toBe(403);
  expect(beginRealPilot).toHaveBeenCalledTimes(1);
 });
 it.each([["OFFICE_START_REVIEW","start-review"],["OFFICE_START_RECENT","start-recent"],["OFFICE_START_ACTIVE","start-active"],["OFFICE_START_REJECTED","start-rejected"],["timeout","operation"]])("reports confirmed refusal separately from uncertainty (%s)",async(reason,denial)=>{
  vi.mocked(beginRealPilot).mockRejectedValueOnce(Error(reason));
  const r=await receiveOfficeOperation(await request(intent),"start");
  expect(r.status).toBe(409);
  expect(r.headers.get("X-TV-Office-Denial")).toBe(denial);
  expect(await r.json()).toEqual({ok:false});
  expect(advanceRealPilot).not.toHaveBeenCalled();
 });
 it("opens a historical order using signed identifier without body or purchase",async()=>{
  const report={product:"D6 — Diagnóstico Completo de 6 Bases",titular:"Fixture",document:"***.000.000-**",protocol:id,purpose:"Análise de crédito autorizada",date:"14/12/2026",test:false,status:"success",verdict:null,score:null,indicators:[],tables:[],diagnostic:[]};
  vi.mocked(realPilotStatus).mockResolvedValue({id,product:report.product,status:"completed",costCents:1643,items:[],report} as never);
  const token=await signBridge({...freshClaim("crm","consultas","office-status",actor,org),officeAccess:"staff",payloadHash:await officePayloadHash(JSON.stringify({id}))});
  const lookup=(value:string)=>new Request("https://consultas.tvbancario.com.br/api/crm-office/status",{method:"POST",headers:{"X-TV-Office-Assertion":token,"X-TV-Office-Order":value}});
  const wrong=await receiveOfficeOperation(lookup(actor),"status");
  expect(wrong.status).toBe(403);
  expect(wrong.headers.get("X-TV-Office-Denial")).toBe("payload");
  expect(realPilotStatus).not.toHaveBeenCalled();
  const response=await receiveOfficeOperation(lookup(id),"status");
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ok:true,order:{id,status:"completed",report}});
  expect(realPilotStatus).toHaveBeenCalledWith(owner,id);
  expect(beginRealPilot).not.toHaveBeenCalled();
  expect(advanceRealPilot).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
 });
 it("never advances a purchase on a read-only status request",async()=>{
  vi.mocked(realPilotStatus).mockResolvedValue({id,product:"QUOD",status:"completed",costCents:200,items:[],report:null});
  const r=await receiveOfficeOperation(await request({id},"office-status"),"status");
  expect(r.status).toBe(200);
  expect(realPilotStatus).toHaveBeenCalledWith(owner,id);
  expect(advanceRealPilot).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
 });
});
