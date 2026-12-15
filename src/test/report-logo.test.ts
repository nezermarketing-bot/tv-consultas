import {describe,it,expect} from "vitest";
import {prepareReportLogo} from "../lib/report-logo";
import {buildInstitutionalPdf,type ReportInput} from "../lib/institutional-report";
describe("transparent PDF branding",()=>{
 it("removes the navy matte while preserving gold artwork",()=>{
  const logo=prepareReportLogo(Uint8Array.from([2,18,38,255,215,185,95,255]),2,1);
  expect([...logo.alpha]).toEqual([0,255]);expect([...logo.rgb.slice(3)]).toEqual([215,185,95]);
 });
 it("retains existing transparency without flattening or changing opaque colors",()=>{
  const logo=prepareReportLogo(Uint8Array.from([0,0,0,0,20,40,60,255]),2,1);
  expect([...logo.alpha]).toEqual([0,255]);expect([...logo.rgb.slice(3)]).toEqual([20,40,60]);
 });
 it("embeds a gray soft mask and valid object reference in PDF",()=>{
  const logo=prepareReportLogo(Uint8Array.from([2,18,38,255,215,185,95,255]),2,1);
  const r:ReportInput={product:"Rating",titular:"QA",document:"***",protocol:"QA",purpose:"Homologação",date:"QA",test:true,status:"success",verdict:null,score:null,indicators:[],tables:[],diagnostic:null};
  const pdf=new TextDecoder().decode(buildInstitutionalPdf(r,logo));
  const match=pdf.match(/\/SMask (\d+) 0 R/);
  expect(match).not.toBeNull();
  expect(pdf).toContain(match![1]+" 0 obj\n<< /Type /XObject /Subtype /Image /Width 2 /Height 1 /ColorSpace /DeviceGray");
 });
});
