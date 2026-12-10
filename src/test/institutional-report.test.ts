import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildInstitutionalPdf, GROUP_LOGO_DATA_URL, type ReportInput } from "../lib/institutional-report";
const input: ReportInput = {product:"BACEN / SCR",titular:"PESSOA FICTÍCIA DE TESTE",document:"***.456.789-**",protocol:"6",purpose:"Análise de crédito",date:"09/12/2026, 15:36",test:true,status:"success",verdict:{tom:"negativo",titulo:"2 restrições",texto:"Dados fictícios de teste."},score:null,indicators:[{rotulo:"Pendências financeiras",valor:"2 · R$ 1.850,40"}],tables:[{titulo:"Pendências",colunas:["Data","Credor","Contrato","Valor"],linhas:[["15/03/2025","EMPRESA FICTÍCIA","TESTE-0001","R$ 1.200,00"],["02/08/2025","LOJA FICTÍCIA","TESTE-0002","R$ 650,40"]],total:"R$ 1.850,40"}],diagnostic:null};
// Bytes sintéticos somente para validar estrutura PDF, não para verificar renderização JPEG.
const logo={jpeg:new Uint8Array([255,216,255,217]),width:1,height:1};
describe("PDF institucional",()=>{
  it("usa a marca Group incorporada e não omite informações essenciais",()=>{
    expect(GROUP_LOGO_DATA_URL).toMatch(/^data:image\/webp;base64,/);
    const pdf=new TextDecoder().decode(buildInstitutionalPdf(input,logo));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("THIAGO VIEIRA GROUP");
    expect(pdf).not.toContain("ADVOCACIA BANC");
    expect(pdf).toContain("TESTE-0001");
    expect(pdf).toContain("TESTE-0002");
    expect(pdf).toContain("R$ 1.850,40");
    expect(pdf).not.toMatch(/partner\s*hub|partner consultas|PDF original|original arquivado|Fonte dos dados/i);
    expect(pdf).toContain("Avisos de utiliza");
    expect(pdf).toContain("LGPD");
    expect(pdf).toContain("tvbancario.com.br");
    expect(pdf).toContain("DADOS FICT");
    expect(pdf).not.toContain("Custo fornecedor");
  });
  it("pagina resultados extensos e mantém os registros finais",()=>{
    const rows=Array.from({length:180},(_,i)=>["15/03/2025","Credor fictício","REGISTRO-"+i,"R$ 1,00"]);
    const bytes=buildInstitutionalPdf({...input,tables:[{...input.tables[0]!,linhas:rows}]},logo);
    const pdf=new TextDecoder().decode(bytes);
    expect(pdf).toContain("REGISTRO-179");
    expect(Number(pdf.match(/\/Count (\d+)/)?.[1])).toBeGreaterThan(4);
    const offset=Number(pdf.match(/startxref\n(\d+)/)?.[1]);
    expect(new TextDecoder().decode(bytes.slice(offset,offset+4))).toBe("xref");
  });
  it("não emite documento sem logo",()=>{expect(()=>buildInstitutionalPdf(input,{...logo,jpeg:new Uint8Array()})).toThrow();});
});

it("incorpora a marca enviada sem fetch externo e sem substituir a marca do CRM",()=>{
 const source=readFileSync(resolve(process.cwd(),"src/lib/consultas.functions.ts"),"utf8");
 expect(source).toContain("logoDataUrl: GROUP_LOGO_DATA_URL");
 expect(source).not.toContain("fetch(BRAND_LOGO_URL");
 const bytes=Buffer.from(GROUP_LOGO_DATA_URL.split(",")[1]!,"base64");
 expect(bytes.length).toBe(3574);
 expect(createHash("sha256").update(bytes).digest("hex")).toBe("65552a9c99a20c2f7fbb22c34bd7ca8946cae6a9367809a50b88a17287ec9765");
});

describe("Família premium de relatórios",()=>{
  const products=["Diagnóstico Nacional de Dívidas","SPC/Serasa","Serasa","Boa Vista","Cenprot","Rating","Processos Judiciais","Cadin","BACEN / SCR","Dívidas Multi CPF PRO","QUOD"];
  it.each(products)("gera o template compartilhado para %s sem inventar score",product=>{
    const pdf=new TextDecoder().decode(buildInstitutionalPdf({...input,product,score:null,verdict:null,indicators:[],tables:[],diagnostic:null,status:"no_records"},logo));
    expect(pdf).toContain("THIAGO VIEIRA GROUP");
    expect(pdf).not.toContain("ADVOCACIA BANC");
    expect(pdf).toContain("Resumo executivo");
    expect(pdf).not.toMatch(/partner\s*hub|partner consultas|PDF original|original arquivado|Fonte dos dados/i);
    expect(pdf).toContain("Nada consta na consulta");
    expect(pdf).not.toContain("Score informado");
    expect(pdf).not.toContain("Registros detalhados");
    expect(Number(pdf.match(/\/Count (\d+)/)?.[1])).toBeLessThanOrEqual(3);
  });
  it("preserva score, totais, tons e campos adicionais sem atribuir risco próprio",()=>{
    const pdf=new TextDecoder().decode(buildInstitutionalPdf({...input,score:{valor:780,escala:"informada pela fonte",extra:"SCORE-EXTRA"},indicators:[{rotulo:"Indicador",valor:"VALOR-ORIGINAL",tom:"negativo"}],diagnostic:{observacoes:[{texto:"CAMPO-DIAGNOSTICO"}]}},logo));
    expect(pdf).toContain("780");
    expect(pdf).toContain("SCORE-EXTRA");
    expect(pdf).toContain("VALOR-ORIGINAL");
    expect(pdf).toContain("Desfavor");
    expect(pdf).toContain("CAMPO-DIAGNOSTICO");
  });
  it("repete cabeçalhos e preserva registros com muitas colunas ou textos extensos",()=>{
    const long="LOREM ".repeat(160)+"FIM-TEXTO";
    const rows=Array.from({length:90},(_,i)=>["15/03/2025","Credor","CONTRATO-"+i,"R$ 1,00"]);
    const pdf=new TextDecoder().decode(buildInstitutionalPdf({...input,tables:[{...input.tables[0]!,linhas:rows},{titulo:"Tabela extensa",colunas:["A","B","C","D","E","F"],linhas:[["A1","B1","C1","D1","E1",long]]}]},logo));
    expect((pdf.match(/\(Contrato\)/g)??[]).length).toBeGreaterThan(1);
    expect(pdf).toContain("CONTRATO-89");
    expect(pdf).toContain("FIM-TEXTO");
  });
});

describe("Avisos institucionais e paginação",()=>{
  it("mantém título e avisos legais juntos em relatórios de tamanhos variados",()=>{
    for(let n=0;n<=45;n++){
      const rows=Array.from({length:n},(_,i)=>["15/03/2025","Credor fictício","REGISTRO-"+i,"R$ 1,00"]);
      const pdf=new TextDecoder().decode(buildInstitutionalPdf({...input,tables:[{...input.tables[0]!,linhas:rows}]},logo));
      const streams=pdf.split("\nstream\n").slice(1).map(s=>s.split("\nendstream")[0]??"");
      const noticePage=streams.find(s=>s.includes("Avisos de utiliza"));
      expect(noticePage).toBeDefined();
      expect(noticePage).toContain("Uso confidencial");
      expect(noticePage).toContain("LGPD");
      expect(noticePage).toContain("DADOS FICT");
      expect(noticePage).not.toContain("sandbox");
      expect(pdf).not.toMatch(/Partner Hub|PDF original|original arquivado|Fonte dos dados/i);
      if(n>0)expect(pdf).toContain("REGISTRO-"+(n-1));
    }
  });
  it("não entrega identificador comercial no payload e restringe PDF original ao administrador",()=>{
    const server=readFileSync(resolve(process.cwd(),"src/lib/consultas.functions.ts"),"utf8");
    const branded=server.slice(server.indexOf("export const getInstitutionalReport"),server.indexOf("export const searchReconciliation"));
    const original=server.slice(server.indexOf("export const getPdfUrl"),server.indexOf("export const getInstitutionalReport"));
    expect(branded).not.toMatch(/source:\s*r\.provider/);
    expect(original).toContain('actor.role !== "admin" || !canViewResult(actor, r)');
  });
});
