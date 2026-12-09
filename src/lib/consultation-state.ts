export type ConsultationStatus =
  | "draft" | "reserved" | "submitted" | "processing" | "success" | "no_records" | "failed" | "ambiguous" | "reconciliation_required";

export const TERMINAL: ConsultationStatus[] = ["success", "no_records", "failed"];

const TRANSITIONS: Record<ConsultationStatus, ConsultationStatus[]> = {
  draft: ["reserved", "failed"],
  reserved: ["submitted", "failed"],
  submitted: ["processing", "success", "no_records", "failed", "ambiguous", "reconciliation_required"],
  processing: ["processing", "success", "no_records", "failed", "reconciliation_required"],
  ambiguous: ["reconciliation_required", "processing", "success", "no_records", "failed"],
  reconciliation_required: ["processing", "success", "no_records", "failed"],
  success: [],
  no_records: [],
  failed: [],
};

export function canTransition(from: ConsultationStatus, to: ConsultationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: ConsultationStatus, to: ConsultationStatus) {
  if (!canTransition(from, to)) throw new Error(`Transição inválida: ${from} → ${to}`);
}

export type Situacao = "processando" | "concluida" | "nada_consta" | "falhou";

export function situacaoToStatus(s: Situacao): ConsultationStatus {
  switch (s) {
    case "processando": return "processing";
    case "concluida": return "success";
    case "nada_consta": return "no_records";
    case "falhou": return "failed";
  }
}

/** O que fazer com a reserva da carteira para cada status. */
export function walletActionFor(status: ConsultationStatus): "settle" | "release" | "keep" {
  if (status === "success" || status === "no_records") return "settle";
  if (status === "failed") return "release";
  return "keep";
}

export type PostOutcome =
  | { kind: "final" }
  | { kind: "accepted" }
  | { kind: "rejected"; reason: string }
  | { kind: "duplicate" }
  | { kind: "rate_limited"; retryAfterSeconds: number | null }
  | { kind: "ambiguous"; reason: string };

/**
 * Classifica a resposta do POST /consultas. null = timeout/rede: o fornecedor
 * pode ter criado a consulta, então NUNCA tratamos como falha nem repetimos o POST.
 */
export function classifyPostOutcome(httpStatus: number | null, retryAfter?: string | null): PostOutcome {
  if (httpStatus === null) return { kind: "ambiguous", reason: "sem_resposta" };
  if (httpStatus === 201) return { kind: "final" };
  if (httpStatus === 202) return { kind: "accepted" };
  if ([400, 401, 402, 404].includes(httpStatus)) return { kind: "rejected", reason: `http_${httpStatus}` };
  if (httpStatus === 409) return { kind: "duplicate" };
  if (httpStatus === 429) {
    const n = retryAfter ? Number(retryAfter) : NaN;
    return { kind: "rate_limited", retryAfterSeconds: Number.isFinite(n) ? n : null };
  }
  return { kind: "ambiguous", reason: `http_${httpStatus}` };
}

export const STATUS_LABELS: Record<ConsultationStatus, string> = {
  draft: "Rascunho",
  reserved: "Reservada",
  submitted: "Enviada",
  processing: "Processando",
  success: "Concluída",
  no_records: "Nada consta",
  failed: "Falhou",
  ambiguous: "Ambígua",
  reconciliation_required: "Em conciliação",
};

export const POLL_INTERVAL_MS = 5000;
export const POLL_MAX_MS = 5 * 60 * 1000;
