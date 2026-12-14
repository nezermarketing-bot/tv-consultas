// MOCK: fetch simulado. Nenhuma chamada real ao fornecedor.
import { describe, expect, it, vi } from "vitest";
import { PARTNER_HUB_BASE, buildUrl, createPartnerHubAdapter, resolveApiKey, isPdfMagic } from "@/lib/providers/partnerhub.server";

const ok = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

describe("chave e ambiente", () => {
  it("segredo ausente falha fechado", () => { expect(() => resolveApiKey("test", {})).toThrow(/não configurada/); });
  it("rejeita chave que não é de teste", () => { expect(() => resolveApiKey("test", { PARTNER_HUB_TEST_API_KEY: "phk_prod_x" })).toThrow(/phk_teste_/); });
  it("produção sempre desabilitada, mesmo com chave", () => { expect(() => resolveApiKey("production", { PARTNER_HUB_PROD_API_KEY: "x", PARTNER_HUB_TEST_API_KEY: "phk_teste_x" })).toThrow(/produção/i); });
});

describe("URL", () => {
  it("só monta a partir do base fixo e de ID validado", () => {
    expect(buildUrl({ consulta: "abc-1" })).toBe(`${PARTNER_HUB_BASE}/consultas/abc-1`);
    expect(() => buildUrl({ consulta: "../saldo" })).toThrow();
    expect(() => buildUrl({ consulta: "https://evil.com" })).toThrow();
  });
});

describe("adapter", () => {
  it("envia Bearer, não segue redirect e não repete POST", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never, sleep: async () => {} });
    const r = await a.submit({ produto: "quod", documento: "52998224725", finalidade: "analise_credito", permitirRepetida: false });
    expect(r.ok).toBe(false); expect(f).toHaveBeenCalledTimes(1);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe("manual");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe("Bearer phk_teste_k");
  });
  it("timeout retorna erro de rede (não falha do fornecedor)", async () => {
    const f = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never, timeoutMs: 10, sleep: async () => {} });
    const r = await a.submit({ produto: "quod", documento: "1", finalidade: "analise_credito", permitirRepetida: false });
    expect(r).toMatchObject({ ok: false, status: null, network: "timeout" });
  });
  it("GET tenta de novo com limite em 503", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("down", { status: 503 })).mockResolvedValueOnce(ok({ saldoCentavos: 500 }));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never, sleep: async () => {} });
    const r = await a.getBalance();
    expect(r.ok && r.data.saldoCentavos).toBe(500); expect(f).toHaveBeenCalledTimes(2);
  });
  it("lê 202 {id, situacao, consulta} e descarta link de PDF", async () => {
    const f = vi.fn(async () => ok({ id: "x1", situacao: "processando", consulta: { produto: { slug: "quod", nome: "Q" }, pdf: "https://outro/pdf", teste: true, dados: { bruto: 1 } } }, 202));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never });
    const r = await a.submit({ produto: "quod", documento: "39053344705", finalidade: "analise_credito", permitirRepetida: false });
    expect(r.ok && r.data.situacao).toBe("processando");
    expect(r.ok && "dados" in r.data).toBe(false);
  });
  it("PDF indisponível (409) e validação de bytes", async () => {
    const f = vi.fn(async () => ok({ erro: "PDF não pronto" }, 409));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never });
    const r = await a.getPdf("x1");
    expect(r).toMatchObject({ ok: false, status: 409 });
    const fake = vi.fn(async () => new Response("<html>", { status: 200, headers: { "Content-Type": "application/pdf" } }));
    const r2 = await createPartnerHubAdapter("phk_teste_k", { fetch: fake as never }).getPdf("x1");
    expect(r2.ok).toBe(false);
    expect(isPdfMagic(new TextEncoder().encode("%PDF-1.7"))).toBe(true);
  });
});

describe("documented Partner Hub response contract", () => {
  const input = { produto: "quod", documento: "39053344705", finalidade: "analise_credito" as const, permitirRepetida: false };
  it("accepts URL-only 202 as a test protocol and never follows provider URL", async () => {
    const f = vi.fn(async () => ok({ id: 1234, situacao: "processando", consulta: "https://untrusted.example/api/v1/consultas/1234" }, 202));
    const a = createPartnerHubAdapter("phk_teste_k", { fetch: f as never });
    expect(await a.submit(input)).toMatchObject({ok:true,data:{id:"1234",situacao:"processando",teste:true}});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("preserves formatted currency totals and report rows", async () => {
    const f = vi.fn(async () => ok({id:1234,situacao:"concluida",teste:true,relatorio:{tabelas:[{titulo:"Pendências",colunas:["Credor","Valor"],linhas:[["EXEMPLO","R$ 1.338,27"]],total:"R$ 2.676,55"}]}},201));
    const r = await createPartnerHubAdapter("phk_teste_k", {fetch:f as never}).submit(input);
    expect(r.ok && r.data.relatorio?.tabelas).toEqual([{titulo:"Pendências",colunas:["Credor","Valor"],linhas:[["EXEMPLO","R$ 1.338,27"]],total:"R$ 2.676,55"}]);
  });
  it("rejects explicit live results and invalid protocol in sandbox", async () => {
    for(const body of [{id:"1234",situacao:"concluida",teste:false},{id:"../saldo",situacao:"concluida",teste:true}]){
      const f=vi.fn(async()=>ok(body,201));
      expect(await createPartnerHubAdapter("phk_teste_k",{fetch:f as never}).submit(input)).toMatchObject({ok:false,status:201});
    }
  });
});

it("rejects mismatched response identity before returning a billable result", async () => {
  const input={produto:"quod",documento:"39053344705",finalidade:"analise_credito" as const,permitirRepetida:false};
  for(const mismatch of [{produto:{slug:"rating",nome:"Rating"}},{documentoMascarado:"***.111.111-**"},{finalidade:"cobranca"}]){
    const f=vi.fn(async()=>ok({id:"1234",situacao:"concluida",teste:true,...mismatch},201));
    expect(await createPartnerHubAdapter("phk_teste_k",{fetch:f as never}).submit(input)).toMatchObject({ok:false,status:201});
  }
  const f=vi.fn(async()=>ok({id:"other",situacao:"concluida",teste:true}));
  expect(await createPartnerHubAdapter("phk_teste_k",{fetch:f as never}).getConsultation("1234")).toMatchObject({ok:false,status:200});
});
