import {describe,it,expect,vi,afterEach} from "vitest";
import {webcrypto} from "node:crypto";
import {freshClaim,signBridge,verifyBridge} from "../lib/crm-bridge.server";
import {bundleProgress,BUNDLE_MEMBERS,D6_MEMBERS,D6_SLUG,D6_NAME} from "../lib/five-bases";
import {consolidateBundle} from "../lib/five-bases.server";
afterEach(()=>vi.unstubAllGlobals());
describe("Diagnóstico cinco bases",()=>{
 it("somente conclui com cinco resultados e não trata falha como nada consta",()=>{
  expect(bundleProgress([{status:"success"},{status:"failed"}])).toEqual({complete:1,total:5,percent:20,review:true,ready:false});
  expect(bundleProgress(BUNDLE_MEMBERS.map(()=>({status:"no_records"}))).ready).toBe(true);
 });
 it("preserva valores por base sem soma nem score inventado",()=>{
  const rows=BUNDLE_MEMBERS.map((b,i)=>({slug:b.slug,label:b.name,status:"success",protocol:"qa"+i,updated_at:"2026-12-10",result:{teste:true,situacao:"concluida",relatorio:{titular:"Fixture",veredito:null,score:500+i,indicadores:[{rotulo:"Pendências",valor:"R$ 100,00"}],tabelas:[{titulo:"Registros",colunas:["Valor"],linhas:[["100"]],total:100}]},diagnostico:null}}));
  const report=consolidateBundle("qa",rows);
  expect(report.relatorio?.score).toBeNull();
  expect(report.relatorio?.tabelas).toHaveLength(5);
  expect(report.relatorio?.indicadores.filter(i=>i.valor==="R$ 100,00")).toHaveLength(5);
  expect(report.relatorio?.veredito?.texto).toContain("não foram somados");
  expect(()=>consolidateBundle("qa",rows.slice(1))).toThrow();
 });
});
describe("D6 versioned composition",()=>{
 it("requires CADIN, not the redundant Serasa call",()=>{
  const rows=D6_MEMBERS.map((b,i)=>({slug:b.slug,label:b.name,status:"success",protocol:"d6"+i,updated_at:"2026-12-10",result:{teste:true,situacao:"concluida",relatorio:{titular:"Fixture",veredito:null,score:null,indicadores:[{rotulo:"Pendências",valor:"R$ 100,00"}],tabelas:[]},diagnostico:null}}));
  expect(rows).toHaveLength(5);
  expect(rows.map(x=>String(x.slug))).not.toContain("serasa");
  expect(rows.some(x=>x.slug==="cadin")).toBe(true);
  expect(bundleProgress(rows,D6_SLUG).ready).toBe(true);
  expect(bundleProgress(rows).ready).toBe(false);
  expect(bundleProgress(BUNDLE_MEMBERS.map(b=>({slug:b.slug,status:"success"})),D6_SLUG).ready).toBe(false);
  const report=consolidateBundle("d6",rows,D6_SLUG);
  expect(report.produto?.nome).toBe(D6_NAME);
  expect(report.relatorio?.indicadores.filter(i=>i.valor==="R$ 100,00")).toHaveLength(5);
  expect(report.relatorio?.indicadores.some(i=>i.rotulo==="CADIN")).toBe(true);
  expect(report.relatorio?.indicadores.some(i=>i.rotulo==="Serasa")).toBe(false);
 });
});
describe("SSO CRM",()=>{
 it("rejeita audiência incorreta, finalidade divergente, assinatura alterada e expiração",async()=>{
  vi.stubGlobal("crypto",webcrypto);
  const secret="fixture-secret-not-used-outside-test-"+ "x".repeat(24);
  const id="00000000-0000-4000-8000-000000000001";
  const claim=freshClaim("crm","consultas","login",id,id);
  const token=await signBridge(claim,secret);
  expect((await verifyBridge(token,"crm","consultas","login",secret,claim.iat)).sub).toBe(id);
  await expect(verifyBridge(token,"consultas","crm","status",secret,claim.iat)).rejects.toThrow();
  await expect(verifyBridge(token,"crm","consultas","login",secret,claim.exp)).rejects.toThrow();
  const [p,s]=token.split(".");
  await expect(verifyBridge(p+"."+"A".repeat(s!.length),"crm","consultas","login",secret,claim.iat)).rejects.toThrow();
 });
});
