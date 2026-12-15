import { D6_MEMBERS, D6_SLUG } from "./five-bases";
import type { ProviderAdapter, ProviderConsultation, ProviderProduct } from "./providers/types";

export type LiveComponent = { slug: string; cost: number };
export type LiveClaim = LiveComponent & { orderId: string; token: string; document: string; protocol: string | null; action: "submit" | "poll" };
export type LiveOutcome = { status: "processing" | "success" | "no_records" | "review"; protocol: string | null; result: ProviderConsultation | null; reason: string | null };
export interface LiveQueue {
  // Atomically persist a non-reusable submission claim before returning it.
  claim(): Promise<LiveClaim | null>;
  // Compare-and-set by claim token; a stale worker cannot overwrite a newer state.
  finish(claim: LiveClaim, outcome: LiveOutcome): Promise<void>;
}

/** D6 is five supplier calls covering six bases. Other products stay blocked in this phase. */
export function quoteLiveD6(slug: string, products: readonly ProviderProduct[], expectedCost: number, available: number): LiveComponent[] {
  if (slug !== D6_SLUG || !Number.isSafeInteger(expectedCost) || expectedCost <= 0 || !Number.isSafeInteger(available))
    throw new Error("Produto ou custo comercial indisponível.");
  const items = D6_MEMBERS.map(({ slug: member }) => {
    const matches = products.filter(p => p.slug === member);
    const p = matches[0];
    if (matches.length !== 1 || !p || !p.documentos.includes("cpf") || !Number.isSafeInteger(p.precoCentavos) || p.precoCentavos < 1 || p.precoCentavos > 100000)
      throw new Error("Catálogo comercial divergente.");
    return { slug: member, cost: p.precoCentavos };
  });
  if (items.reduce((sum, p) => sum + p.cost, 0) !== expectedCost || available < expectedCost)
    throw new Error("Custo ou saldo comercial divergente.");
  return items;
}
function review(protocol: string | null, reason: string): LiveOutcome {
  return { status: "review", protocol, result: null, reason };
}
export function classifyLiveResult(c: ProviderConsultation, claim: LiveClaim): LiveOutcome {
  if (c.teste !== false || !/^[A-Za-z0-9_-]{1,64}$/.test(c.id) || (claim.protocol !== null && c.id !== claim.protocol))
    return review(claim.protocol, "response_identity");
  if (c.produto && c.produto.slug !== claim.slug) return review(claim.protocol, "response_product");
  if (c.situacao === "falhou") return review(c.id, "supplier_failed");
  if (c.situacao === "processando") return { status: "processing", protocol: c.id, result: null, reason: null };
  const mask = c.documentoMascarado?.replace(/[.\-/\s]/g, "");
  if ((c.situacao !== "concluida" && c.situacao !== "nada_consta") || !mask || mask.length !== claim.document.length ||
      !/[0-9]/.test(mask) || ![...mask].every((ch, i) => ch === "*" || ch === claim.document[i]) ||
      c.produto?.slug !== claim.slug || c.tipoDocumento !== "cpf" || c.finalidade !== "analise_credito" ||
      c.precoCentavos !== claim.cost || !c.relatorio)
    return review(c.id, "response_mismatch");
  return { status: c.situacao === "concluida" ? "success" : "no_records", protocol: c.id, result: c, reason: null };
}

/** One step only. Never repeat a POST, including after a timeout or uncertain database save. */
export async function advanceLiveSupplier(queue: LiveQueue, provider: ProviderAdapter): Promise<boolean> {
  const claim = await queue.claim();
  if (!claim) return false;
  let outcome: LiveOutcome;
  try {
    if (claim.action === "submit") {
      if (claim.protocol !== null) {
        await queue.finish(claim, review(claim.protocol, "invalid_submission_claim"));
        return true;
      }
      const [catalog, balance] = await Promise.all([provider.listProducts(), provider.getBalance()]);
      if (!catalog.ok || !balance.ok || catalog.data.filter(p => p.slug === claim.slug && p.documentos.includes("cpf") && p.precoCentavos === claim.cost).length !== 1 || balance.data.saldoCentavos < claim.cost) {
        // Conservatively hold for review instead of reissuing an already durable submission claim.
        outcome = review(null, "preflight_failed");
      } else {
        const r = await provider.submit({ produto: claim.slug, documento: claim.document, finalidade: "analise_credito", autorizacao: true, permitirRepetida: false });
        outcome = r.ok ? classifyLiveResult(r.data, claim) : review(null, "submit_unconfirmed");
      }
    } else if (claim.protocol) {
      const r = await provider.getConsultation(claim.protocol);
      outcome = r.ok ? classifyLiveResult(r.data, claim) : { status: "processing", protocol: claim.protocol, result: null, reason: "poll_unavailable" };
    } else outcome = review(null, "missing_protocol");
  } catch {
    outcome = claim.action === "poll" && claim.protocol
      ? { status: "processing", protocol: claim.protocol, result: null, reason: "poll_unavailable" }
      : review(claim.protocol, "submit_unconfirmed");
  }
  // A DB failure must escape; the durable claim remains and cannot be submitted again.
  await queue.finish(claim, outcome);
  return true;
}
