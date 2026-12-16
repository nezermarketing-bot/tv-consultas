import {describe,expect,it} from "vitest";
import {institutionalReportFilename} from "@/lib/report-filename";
describe("institutional report filenames",()=>{
 const titular="João da Silva Júnior";
 it.each([
  ["D6 — Diagnóstico Completo de 6 Bases","DE-CREDITO-D6"],
  ["D6 — Diagnóstico 6 bases","DE-CREDITO-D6"],
  ["Diagnóstico Completo — 5 Bases","DE-CREDITO-D5"],
  ["Rating","DE-RATING"],
  ["SPC/Serasa","SPC-SERASA"],
  ["SCPC / Boa Vista","SCPC-BOA-VISTA"],
  ["QUOD","QUOD"],["CENPROT","CENPROT"],["CADIN","CADIN"],["Serasa","SERASA"],
 ])("formats %s with the full titular", (product,label)=>{
  expect(institutionalReportFilename({product,titular})).toBe("THIAGO-VIEIRA-RELATORIO-"+label+"-JOAO-DA-SILVA-JUNIOR.pdf");
 });
 it("normalizes multiple spaces, punctuation and accents",()=>{
  expect(institutionalReportFilename({product:"Rating",titular:"  Ana  D'Ávila / Souza " })).toBe("THIAGO-VIEIRA-RELATORIO-DE-RATING-ANA-D-AVILA-SOUZA.pdf");
 });
 it("does not invent a name if the supplier has none",()=>{
  expect(institutionalReportFilename({product:"Rating",titular:null})).toBe("THIAGO-VIEIRA-RELATORIO-DE-RATING-TITULAR-NAO-INFORMADO.pdf");
 });
 it("keeps pathological names portable",()=>{
  const filename=institutionalReportFilename({product:"Rating",titular:"A".repeat(400)});
  expect(filename.length).toBeLessThan(255);
  expect(filename).toMatch(/^[A-Z0-9-]+\.pdf$/);
 });
});
