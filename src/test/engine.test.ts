// MOCK: fornecedor simulado apenas em testes. Nenhuma chamada real.
import { describe, expect, it, vi } from "vitest";
import { executeSubmission, applyProviderConsultation, findReconCandidates, maskedCompatible, type EngineStore } from "@/lib/consultation-engine";
import { canTransition, classifyPostOutcome, type ConsultationStatus } from "@/lib/consultation-state";
import type { ProviderAdapter, ProviderCall, ProviderConsultation } from "@/lib/providers/types";

const base: ProviderConsultation = { id: "abc123", produto: { slug: "quod", nome: "Quod" }, tipoDocumento: "cpf", documentoMascarado: "***.982.247-**", situacao: "concluida", precoCentavos: 210, criadoEm: "2026-12-09T18:00:00Z", concluidoEm: null, finalidade: "analise_credito", mensagem: null, relatorio: null, diagnostico: null, temPdf: true, teste: true };

function memStore(start: ConsultationStatus = "reserved") {
  let status = start;
  const wallet: string[] = [];
  const recon: string[] = [];
  const store: EngineStore = {
    getStatus: async () => status,
    setStatus: async (_id, s) => { status = s; },
    saveResult: async () => {},
    wallet: async (_id, a) => { wallet.push(a); },
    openReconciliation: async (_id, r) => { recon.push(r); },
  };
  return { store, get status() { return status; }, wallet, recon };
}

function adapter(res: ProviderCall<ProviderConsultation>): ProviderAdapter & { submit: ReturnType<typeof vi.fn> } {
  return { id: "mock", supportsAlphanumericCnpj: false, submit: vi.fn(async () => res), listProducts: vi.fn(), getBalance: vi.fn(), getConsultation: vi.fn(), listConsultations: vi.fn(), getPdf: vi.fn() } as never;
}
const input = { produto: "quod", documento: "52998224725", finalidade: "analise_credito" as const, permitirRepetida: false };

describe("envio", () => {
  it("201 concluída liquida a reserva uma vez", async () => {
    const m = memStore(); const a = adapter({ ok: true, status: 201, data: base, retryAfter: null });
    const r = await executeSubmission(a, m.store, "1", input);
    expect(r.status).toBe("success"); expect(m.wallet).toEqual(["settle"]); expect(a.submit).toHaveBeenCalledTimes(1);
  });
  it("201 nada_consta também liquida", async () => {
    const m = memStore(); await executeSubmission(adapter({ ok: true, status: 201, data: { ...base, situacao: "nada_consta" }, retryAfter: null }), m.store, "1", input);
    expect(m.status).toBe("no_records"); expect(m.wallet).toEqual(["settle"]);
  });
  it("falhou confirmado libera a reserva", async () => {
    const m = memStore(); await executeSubmission(adapter({ ok: true, status: 201, data: { ...base, situacao: "falhou" }, retryAfter: null }), m.store, "1", input);
    expect(m.status).toBe("failed"); expect(m.wallet).toEqual(["release"]);
  });
  it("202 fica processando e mantém reserva", async () => {
    const m = memStore(); await executeSubmission(adapter({ ok: true, status: 202, data: { ...base, situacao: "processando" }, retryAfter: null }), m.store, "1", input);
    expect(m.status).toBe("processing"); expect(m.wallet).toEqual([]);
  });
  it("timeout é ambíguo: sem repetir POST, reserva mantida, conciliação aberta", async () => {
    const m = memStore(); const a = adapter({ ok: false, status: null, error: "Tempo esgotado", retryAfter: null, network: "timeout" });
    const r = await executeSubmission(a, m.store, "1", input);
    expect(r.status).toBe("ambiguous"); expect(a.submit).toHaveBeenCalledTimes(1); expect(m.wallet).toEqual([]); expect(m.recon.length).toBe(1);
  });
  it("502 não-JSON é ambíguo, não falha", async () => {
    const m = memStore(); await executeSubmission(adapter({ ok: false, status: 502, error: "x", retryAfter: null }), m.store, "1", input);
    expect(m.status).toBe("ambiguous"); expect(m.wallet).toEqual([]);
  });
  it("409 exige conciliação humana", async () => {
    const m = memStore(); await executeSubmission(adapter({ ok: false, status: 409, error: "duplicada", retryAfter: null }), m.store, "1", input);
    expect(m.status).toBe("reconciliation_required"); expect(m.wallet).toEqual([]);
  });
  it("429 libera e informa Retry-After", async () => {
    const m = memStore(); const r = await executeSubmission(adapter({ ok: false, status: 429, error: "limite", retryAfter: "30" }), m.store, "1", input);
    expect(r.status).toBe("failed"); expect(r.retryAfterSeconds).toBe(30); expect(m.wallet).toEqual(["release"]);
  });
  it("401/402 rejeitados liberam reserva", async () => {
    for (const s of [400, 401, 402, 404]) {
      const m = memStore(); await executeSubmission(adapter({ ok: false, status: s, error: "e", retryAfter: null }), m.store, "1", input);
      expect(m.status).toBe("failed"); expect(m.wallet).toEqual(["release"]);
    }
  });
  it("não envia duas vezes a mesma solicitação (dupla confirmação)", async () => {
    const m = memStore(); const a = adapter({ ok: true, status: 201, data: base, retryAfter: null });
    await executeSubmission(a, m.store, "1", input);
    await expect(executeSubmission(a, m.store, "1", input)).rejects.toThrow(/Transição inválida/);
    expect(a.submit).toHaveBeenCalledTimes(1);
  });
  it("status final não volta a processar", async () => {
    const m = memStore("success");
    await expect(applyProviderConsultation(m.store, "1", { ...base, situacao: "processando" }, 200)).rejects.toThrow();
    expect(canTransition("failed", "success")).toBe(false);
  });
  it("classificação: rede nula nunca é falha definitiva", () => {
    expect(classifyPostOutcome(null).kind).toBe("ambiguous");
    expect(classifyPostOutcome(504).kind).toBe("ambiguous");
  });
});

describe("conciliação", () => {
  it("nunca vincula só pelo CPF mascarado", () => {
    const list = [{ ...base, id: "p1", finalidade: "cobranca" }, { ...base, id: "p2", produto: { slug: "spc-brasil", nome: "SPC" } }, { ...base, id: "p3" }];
    const c = findReconCandidates(list, { productSlug: "quod", documentMasked: "***.982.247-**", finalidade: "analise_credito", submittedAt: "2026-12-09T17:59:30Z", knownProtocols: new Set(["p3"]) });
    expect(c).toEqual([]);
    expect(maskedCompatible("***.982.247-**", "***.111.247-**")).toBe(false);
  });
});
