import { describe,it,expect } from "vitest";
import { restrictProductionFraming } from "@/lib/frame-policy";
const req=new Request("https://consultas.tvbancario.com.br/consultas/nova");
describe("production framing",()=>{
 it("allows only the official CRM and own origin on HTML, preserving existing security headers",async()=>{
  const response=new Response("<p>Fixture</p>",{status:200,headers:{"content-type":"text/html; charset=utf-8","content-security-policy":"default-src 'self'","x-frame-options":"DENY","cache-control":"no-store"}});
  const out=restrictProductionFraming(req,response);
  expect(out.headers.get("content-security-policy")).toContain("default-src 'self'");
  expect(out.headers.get("content-security-policy")).toContain("frame-ancestors 'self' https://crm.tvbancario.com.br");
  expect(out.headers.get("x-frame-options")).toBe("DENY");
  expect(out.headers.get("cache-control")).toBe("no-store");
  expect(await out.text()).toBe("<p>Fixture</p>");
 });
 it("does not alter API responses, previews or untrusted lookalike origins",()=>{
  const json=new Response("{}",{headers:{"content-type":"application/json"}});
  expect(restrictProductionFraming(req,json)).toBe(json);
  const html=new Response("fixture",{headers:{"content-type":"text/html"}});
  expect(restrictProductionFraming(new Request("https://preview.example/"),html)).toBe(html);
  expect(restrictProductionFraming(new Request("https://consultas.tvbancario.com.br.example/"),html)).toBe(html);
 });
});
