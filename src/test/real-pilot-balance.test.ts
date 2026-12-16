import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {admin} from "@/lib/actor.server";
import {createPartnerHubAdapter} from "@/lib/providers/partnerhub.server";
import {beginRealPilot,advanceRealPilot} from "@/lib/real-pilot.server";
vi.mock("@/lib/actor.server",()=>({admin:vi.fn()}));
vi.mock("@/lib/providers/partnerhub.server",()=>({createPartnerHubAdapter:vi.fn()}));
vi.mock("@/lib/documents",()=>({parseDocument:()=>({type:"cpf",canonical:"00000000001",masked:"***.000.000-**"})}));
vi.mock("@/lib/sandbox-fixtures",()=>({isSandboxFixture:()=>false}));
const id="11111111-1111-4111-8111-111111111111";
const owner={orgId:id,userId:id,crmActorId:id};
const input={slug:"rating" as const,document:"mock-document",authorizationRef:"fixture authorization",attempt:id,expectedCost:2200};
const item={slug:"rating",cost_cents:2200,status:"pending",protocol:null,result:null,updated_at:"2026-12-15T00:00:00Z"};
const order={id,slug:"rating",document_canonical:"00000000001",document_masked:"***.000.000-**",document_type:"cpf",cost_cents:2200,status:"queued",created_at:"2026-12-15T00:00:00Z",retention_until:null};
const listProducts=vi.fn(),getBalance=vi.fn(),submit=vi.fn(),rpc=vi.fn();
const orderQuery={select:()=>orderQuery,eq:()=>orderQuery,single:async()=>({data:order,error:null})};
const db={rpc,from:(table:string)=>table==="tv_real_pilot_orders"?orderQuery:{select:()=>({eq:async()=>({data:[item],error:null})})}};
beforeEach(()=>{
 vi.stubEnv("PARTNER_HUB_PROD_API_KEY","phk_mock_commercial");
 vi.mocked(admin).mockResolvedValue(db as never);
 vi.mocked(createPartnerHubAdapter).mockReturnValue({listProducts,getBalance,submit} as never);
 listProducts.mockResolvedValue({ok:true,data:[{slug:"rating",documentos:["cpf"],precoCentavos:2200}]});
 getBalance.mockResolvedValue({ok:true,data:{saldoCentavos:2857}});
 submit.mockResolvedValue({ok:false,status:402,error:"mock response",retryAfter:null});
 rpc.mockImplementation(async(name:string)=>({data:name==="tv_office_review_exposure"?2200:name==="tv_real_pilot_claim"?item:id,error:null}));
});
afterEach(()=>{vi.unstubAllEnvs();vi.resetAllMocks();});
describe("office uses the full confirmed supplier balance",()=>{
 it.each([2857,2200])("authorizes order with %i cents even when review exposure is 2200",async(saldoCentavos)=>{
  getBalance.mockResolvedValueOnce({ok:true,data:{saldoCentavos}});
  await expect(beginRealPilot(owner,input)).resolves.toEqual({id});
  expect(rpc).toHaveBeenCalledWith("tv_office_begin_for_crm",expect.objectContaining({_cost:2200}));
  expect(submit).not.toHaveBeenCalled();
 });
 it.each([["P0001","Documento com consulta em revisão; não reenviar","OFFICE_START_REVIEW"],["P0001","consulta recente; verifique histórico","OFFICE_START_RECENT"],["P0001","Consulta em andamento","OFFICE_START_ACTIVE"],["P0001","intenção divergente","OFFICE_START_REJECTED"],["08006","network","Operação não confirmada"]])("distinguishes DB rollback from transport uncertainty (%s, %s)",async(code,message,expected)=>{
  rpc.mockResolvedValueOnce({data:0,error:null}).mockResolvedValueOnce({data:null,error:{code,message}});
  await expect(beginRealPilot(owner,input)).rejects.toThrow(expected);
  expect(submit).not.toHaveBeenCalled();
 });
 it("rejects an order exceeding actual balance",async()=>{
  getBalance.mockResolvedValueOnce({ok:true,data:{saldoCentavos:2199}});
  await expect(beginRealPilot(owner,input)).rejects.toThrow("Saldo da API comercial insuficiente");
  expect(rpc).not.toHaveBeenCalledWith("tv_office_begin_for_crm",expect.anything());
 });
 it("submits a claimed component once using the provider balance despite review exposure",async()=>{
  await advanceRealPilot(owner,id);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({produto:"rating",autorizacao:true,permitirRepetida:false}));
  expect(rpc).toHaveBeenCalledWith("tv_real_pilot_save",expect.objectContaining({_status:"failed"}));
 });
 it("does not claim or submit when actual balance is insufficient",async()=>{
  getBalance.mockResolvedValueOnce({ok:true,data:{saldoCentavos:2199}});
  await expect(advanceRealPilot(owner,id)).rejects.toThrow("Saldo ou custo alterado");
  expect(rpc).not.toHaveBeenCalledWith("tv_real_pilot_claim",expect.anything());
  expect(submit).not.toHaveBeenCalled();
 });
 it("still fails closed if review infrastructure is unavailable",async()=>{
  rpc.mockResolvedValueOnce({data:null,error:{message:"missing migration"}});
  await expect(beginRealPilot(owner,input)).rejects.toThrow("Controle de exposição");
  expect(submit).not.toHaveBeenCalled();
 });
});
