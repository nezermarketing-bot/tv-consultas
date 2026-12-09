// Orquestração independente de banco (testável). O store real fica em consultation-store.server.ts.
import { assertTransition, classifyPostOutcome, situacaoToStatus, type ConsultationStatus } from "./consultation-state";
import type { ProviderAdapter, ProviderConsultation, SubmitInput } from "./providers/types";

export interface EngineStore {
  getStatus(id: string): Promise<ConsultationStatus>;
  finalize?(id: string, status: "success"|"no_records"|"failed", patch: Parameters<EngineStore["setStatus"]>[2], result?: ProviderConsultation): Promise<void>;
  setStatus(id: string, status: ConsultationStatus, patch: { protocol?: string; situacao?: string; message?: string | null; httpStatus?: number | null; expected?: ConsultationStatus }): Promise<void>;
  saveResult(id: string, c: ProviderConsultation): Promise<void>;
  wallet(id: string, action: "settle" | "release"): Promise<void>;
  openReconciliation(id: string, reason: string): Promise<void>;
}

export type SubmitResult = { status: ConsultationStatus; message: string; protocol?: string; retryAfterSeconds?: number | null };

async function transition(store: EngineStore, id: string, to: ConsultationStatus, patch: Parameters<EngineStore["setStatus"]>[2]) {
  const from = await store.getStatus(id);
  if (from === to && to === "processing") return store.setStatus(id, to, { ...patch, expected: from });
  assertTransition(from, to);
  await store.setStatus(id, to, { ...patch, expected: from });
}

// O store de banco usa RPC atômica. O caminho separado existe apenas para stores legados/testes.
async function finish(store: EngineStore,id:string,status:"success"|"no_records"|"failed",patch:Parameters<EngineStore["setStatus"]>[2],result?:ProviderConsultation){
  if(store.finalize) return store.finalize(id,status,patch,result);
  await transition(store,id,status,patch);
  if(result&&(status==="success"||status==="no_records")) await store.saveResult(id,result);
  await store.wallet(id,status==="failed"?"release":"settle");
}

/** Aplica um retorno do fornecedor (201 ou GET de status) a uma consulta conhecida. */
export async function applyProviderConsultation(store: EngineStore, id: string, c: ProviderConsultation, httpStatus: number | null): Promise<ConsultationStatus> {
  const next = situacaoToStatus(c.situacao);
  const patch={ protocol: c.id, situacao: c.situacao, message: c.mensagem, httpStatus };
  if(next==="success"||next==="no_records"||next==="failed") await finish(store,id,next,patch,c);
  else await transition(store,id,next,patch);
  return next;
}

/**
 * Envia UMA vez. Pré-condição: consulta em "reserved" (intenção persistida e saldo reservado).
 * Nunca repete o POST. Timeout/5xx => ambíguo, reserva mantida, conciliação aberta.
 */
export async function executeSubmission(adapter: ProviderAdapter, store: EngineStore, id: string, input: SubmitInput): Promise<SubmitResult> {
  await transition(store, id, "submitted", {});
  const res = await adapter.submit(input);
  const outcome = classifyPostOutcome(res.status, res.retryAfter);

  switch (outcome.kind) {
    case "final":
    case "accepted": {
      if (!res.ok) {
        await transition(store, id, "ambiguous", { message: res.error, httpStatus: res.status });
        await store.openReconciliation(id, "Resposta de sucesso ilegível");
        return { status: "ambiguous", message: "Resposta inesperada do fornecedor. Encaminhada para conciliação." };
      }
      const status = await applyProviderConsultation(store, id, res.data, res.status);
      return { status, protocol: res.data.id, message: status === "processing" ? "Consulta em processamento." : "Consulta finalizada." };
    }
    case "rejected": {
      const msg = res.ok ? "Rejeitada" : res.error;
      await finish(store, id, "failed", { message: msg, httpStatus: res.status });
      return { status: "failed", message: msg };
    }
    case "rate_limited": {
      const msg = res.ok ? "Limite" : res.error;
      await finish(store, id, "failed", { message: `Limite do fornecedor atingido. ${msg}`, httpStatus: 429 });
      return { status: "failed", message: "Limite de requisições do fornecedor atingido. Aguarde antes de tentar de novo.", retryAfterSeconds: outcome.retryAfterSeconds };
    }
    case "duplicate": {
      const msg = res.ok ? "Duplicada" : res.error;
      await transition(store, id, "reconciliation_required", { message: msg, httpStatus: 409 });
      await store.openReconciliation(id, `HTTP 409: ${msg}`);
      return { status: "reconciliation_required", message: "O fornecedor indicou consulta repetida ou indisponibilidade. Revisão humana necessária; o valor segue reservado." };
    }
    case "ambiguous": {
      await transition(store, id, "ambiguous", { message: res.ok ? null : res.error, httpStatus: res.status });
      await store.openReconciliation(id, `Sem confirmação do fornecedor (${outcome.reason})`);
      return { status: "ambiguous", message: "Não houve confirmação do fornecedor. A consulta NÃO será reenviada automaticamente; o valor segue reservado até a conciliação." };
    }
  }
}

export interface ReconCandidate { id: string; criadoEm: string | null; situacao: string; produto: string | null; documentoMascarado: string | null; finalidade: string | null }

/**
 * Candidatos de conciliação: exige produto + documento mascarado + finalidade + janela de tempo.
 * Nunca vincula automaticamente: apenas sugere para decisão humana.
 */
export function findReconCandidates(list: ProviderConsultation[], req: { productSlug: string; documentMasked: string; finalidade: string; submittedAt: string; knownProtocols: Set<string> }, windowMs = 10 * 60 * 1000): ReconCandidate[] {
  const t0 = new Date(req.submittedAt).getTime();
  return list
    .filter((c) => !req.knownProtocols.has(c.id))
    .filter((c) => c.produto?.slug === req.productSlug && c.finalidade === req.finalidade)
    .filter((c) => maskedCompatible(c.documentoMascarado, req.documentMasked))
    .filter((c) => {
      if (!c.criadoEm) return false;
      const t = new Date(c.criadoEm).getTime();
      return t >= t0 - 60_000 && t <= t0 + windowMs;
    })
    .map((c) => ({ id: c.id, criadoEm: c.criadoEm, situacao: c.situacao, produto: c.produto?.slug ?? null, documentoMascarado: c.documentoMascarado, finalidade: c.finalidade }));
}

/** Compara apenas os dígitos visíveis em ambas as máscaras. */
export function maskedCompatible(a: string | null, b: string): boolean {
  if (!a) return false;
  const x = a.replace(/[.\-/\s]/g, ""), y = b.replace(/[.\-/\s]/g, "");
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    const p = x[i], q = y[i];
    if (p !== "*" && q !== "*" && p !== q) return false;
  }
  return true;
}
