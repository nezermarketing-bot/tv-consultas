import {webcrypto} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {freshClaim,signBridge} from "@/lib/crm-bridge.server";
import {verifyOfficeRequest} from "@/lib/crm-office-auth.server";
const org="f8fe3549-4229-4de7-b363-9f4a34a284fd",actor="11111111-1111-4111-8111-111111111111";
const secret="fixture-not-a-real-secret-012345678901234567890123456789";
const url="https://consultas.tvbancario.com.br/api/crm-office/overview";
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET",secret);});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
const claim=()=>({...freshClaim("crm","consultas","office-overview",actor,org),officeAccess:"staff" as const});
const req=(headers:Record<string,string>,address=url)=>new Request(address,{method:"POST",headers});
async function denial(headers:Record<string,string>,address=url){
 const result=await verifyOfficeRequest(req(headers,address),"office-overview");
 if(!("response" in result))throw Error("Unexpected access");
 expect(result.response.status).toBe(403);
 return result.response.headers.get("X-TV-Office-Denial");
}
describe("Dedicated office assertion transport",()=>{
 it("accepts the dedicated header and legacy bearer with unchanged signed claims",async()=>{
  const token=await signBridge(claim());
  const transports:Record<string,string>[]=[{"X-TV-Office-Assertion":token},{Authorization:"Bearer "+token}];
  for(const headers of transports){
   const result=await verifyOfficeRequest(req(headers),"office-overview");
   expect("claim" in result&&result.claim.sub).toBe(actor);
  }
 });
 it("fails closed for missing, invalid, conflicting, wrong scope or wrong origin",async()=>{
  const token=await signBridge(claim());
  expect(await denial({})).toBe("missing");
  expect(await denial({"X-TV-Office-Assertion":await signBridge(claim(),secret+"other")})).toBe("signature");
  expect(await denial({"X-TV-Office-Assertion":token,Authorization:"Bearer invalid"})).toBe("signature");
  expect(await denial({"X-TV-Office-Assertion":await signBridge({...claim(),partner:actor})})).toBe("scope");
  expect(await denial({"X-TV-Office-Assertion":token},"https://example.invalid/api/crm-office/overview")).toBe("origin");
  vi.stubEnv("TV_CONSULTAS_CRM_SSO_SECRET","");
  expect(await denial({"X-TV-Office-Assertion":token})).toBe("configuration");
 });
});
