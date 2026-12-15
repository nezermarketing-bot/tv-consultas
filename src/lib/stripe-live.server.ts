// LIVE Stripe (PIX via hosted Checkout). Separate keys, webhook, tables and RPCs from the sandbox module.
// This module never creates a charge unless the database gates AND the deployment switch are open.
import { z } from "zod";
import { admin } from "./actor.server";
import { checkoutUrl, verifyStripeTestSignature as verifyStripeSignature } from "./stripe-wallet-validation";
import { LIVE_SCOPE, LIVE_STRIPE_ACCOUNT, LiveDivergenceError, assertLivePaid, assertLiveSession, classifyLiveEvent, liveEventSchema, liveIntentSchema, livePaymentId, livePaymentSchema, liveSessionId, liveSessionSchema, liveStripeConfig, type LiveEvent, type LivePayment, type LiveSession } from "./stripe-live-validation";

const SITE = "https://consultas.tvbancario.com.br";
export type Fetcher = typeof fetch;
export interface LiveDeps { fetch?: Fetcher; rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown>; env?: Record<string, string | undefined>; now?: () => number }

function cfg(d: LiveDeps) {
  const c = liveStripeConfig(d.env ?? process.env);
  if (!c.key || !c.secret) throw new Error("Stripe live não configurada.");
  return { key: c.key, secret: c.secret, salesFlag: c.salesFlag };
}
export function liveStripeConfigured(d: LiveDeps = {}) { try { cfg(d); return true; } catch { return false; } }

async function readBounded(body: ReadableStream<Uint8Array> | null, max: number): Promise<string> {
  if (!body) throw new Error("Corpo ausente.");
  const reader = body.getReader(), decoder = new TextDecoder(); let size = 0, out = "";
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > max) throw new Error("Corpo excede o limite."); out += decoder.decode(value, { stream: true }); } return out + decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); }
}
const PATHS = /^\/v1\/(?:account|checkout\/sessions(?:\/cs_live_[A-Za-z0-9_]+)?|payment_intents\/pi_[A-Za-z0-9_]+\?expand%5B%5D=latest_charge|charges\/ch_[A-Za-z0-9_]+)$/;
/** GETs are safe to repeat; the only POST (create session) carries an Idempotency-Key bound to our payment id. */
async function stripe(d: LiveDeps, path: string, form?: URLSearchParams, idempotencyKey?: string): Promise<unknown> {
  const c = cfg(d);
  if (!PATHS.test(path) || (form && (path !== "/v1/checkout/sessions" || !idempotencyKey))) throw new Error("Rota Stripe inválida.");
  const res = await (d.fetch ?? fetch)("https://api.stripe.com" + path, { method: form ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(15000), headers: { Authorization: "Bearer " + c.key, ...(form ? { "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": idempotencyKey! } : {}) }, ...(form ? { body: form } : {}) });
  if (!res.ok) throw new Error("Stripe indisponível. Nenhum crédito foi gerado.");
  return JSON.parse(await readBounded(res.body, 1_000_000)) as unknown;
}
async function verifyAccount(d: LiveDeps) {
  const a = z.object({ id: z.string(), object: z.literal("account") }).parse(await stripe(d, "/v1/account"));
  if (a.id !== LIVE_STRIPE_ACCOUNT) throw new Error("Conta Stripe divergente.");
}
async function rpc(d: LiveDeps, name: string, args: Record<string, unknown>): Promise<unknown> {
  if (d.rpc) return d.rpc(name, args);
  const db = await admin(); const { data, error } = await db.rpc(name as never, args as never);
  if (error) throw new Error("Operação financeira não confirmada. Consulte o extrato antes de repetir.");
  return data;
}
export async function liveRpc(name: string, args: Record<string, unknown>) { return rpc({}, name, args); }
export async function loadLivePayment(id: string, d: LiveDeps = {}): Promise<LivePayment> {
  const raw = await rpc(d, "tv_live_pay_load", { _id: z.string().uuid().parse(id) });
  if (!raw) throw new Error("Pagamento não encontrado.");
  return livePaymentSchema.parse(raw);
}
const getSession = async (d: LiveDeps, id: string) => liveSessionSchema.parse(await stripe(d, "/v1/checkout/sessions/" + liveSessionId.parse(id)));
const getIntentRaw = (d: LiveDeps, id: string) => stripe(d, "/v1/payment_intents/" + livePaymentId.parse(id) + "?expand%5B%5D=latest_charge");

/** Opens (or resumes) the hosted PIX Checkout for a payment already persisted by a gated RPC. */
export async function openLiveCheckout(p: LivePayment, d: LiveDeps = {}): Promise<{ id: string; url: string }> {
  if (!cfg(d).salesFlag) throw new Error("Vendas live fechadas.");
  if (p.status !== "pending") throw new Error("Pagamento já processado. Consulte o extrato.");
  await verifyAccount(d);
  let s: LiveSession;
  if (p.stripe_session) s = await getSession(d, p.stripe_session);
  else {
    if ((d.now ?? Date.now)() - Date.parse(p.created_at) > 20 * 3600_000) throw new Error("Solicitação antiga: peça conciliação, não recrie o pagamento.");
    const retail = p.kind === "retail_order";
    const name = retail ? (p.product_name ?? "Diagnóstico") + " — TV Consultas" : "TV Consultas — créditos pré-pagos para consultas";
    const back = retail && p.order_id ? SITE + "/?pedido=" + p.order_id : SITE + "/carteira";
    const form = new URLSearchParams({ mode: "payment", "payment_method_types[0]": "pix", "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "brl", "line_items[0][price_data][unit_amount]": String(p.amount_cents), "line_items[0][price_data][product_data][name]": name, success_url: back, cancel_url: back, client_reference_id: p.id });
    if (retail && p.email) form.set("customer_email", p.email);
    // Opaque ids only. No document, name or result ever reaches Stripe metadata.
    for (const [k, v] of Object.entries({ scope: LIVE_SCOPE, kind: p.kind, payment_id: p.id, org_id: p.org_id })) { form.set("metadata[" + k + "]", v); form.set("payment_intent_data[metadata][" + k + "]", v); }
    s = liveSessionSchema.parse(await stripe(d, "/v1/checkout/sessions", form, "tv-consultas-live-" + p.id));
  }
  assertLiveSession(s, p);
  await rpc(d, "tv_live_pay_link", { _id: p.id, _session: s.id });
  if (s.status !== "open" || s.payment_status !== "unpaid") throw new Error("Pagamento não está aberto. Consulte o extrato.");
  return { id: p.id, url: checkoutUrl(s.url) };
}

const result = z.object({ status: z.string(), credited: z.boolean().optional(), duplicate: z.boolean().optional() });
/** Asynchronous confirmation: the state always comes from Stripe's API, never from the webhook payload or the browser. */
export async function settleLiveSession(sessionId: string, eventId: string | null, d: LiveDeps = {}) {
  const s = await getSession(d, sessionId), p = await loadLivePayment(s.metadata.payment_id, d);
  assertLiveSession(s, p);
  if (s.status === "expired" && s.payment_status === "unpaid") return result.parse(await rpc(d, "tv_live_pay_expire", { _id: p.id, _session: s.id, _event: eventId }));
  if (s.status !== "complete" || s.payment_status !== "paid" || !s.payment_intent) return { status: p.status, credited: false };
  const pi = liveIntentSchema.parse(await getIntentRaw(d, s.payment_intent)), paid = assertLivePaid(pi, s, p);
  if (paid.state === "reversed") {
    if (!eventId) throw new Error("Pagamento revertido: aguarde a conciliação automática ou acione o financeiro.");
    return result.parse(await rpc(d, "tv_live_pay_reverse", { _id: p.id, _payment: pi.id, _event: eventId, _kind: paid.disputed ? "dispute" : "refund", _refunded_total: paid.refundedTotal, _disputed: paid.disputed }));
  }
  return result.parse(await rpc(d, "tv_live_pay_confirm", { _id: p.id, _session: s.id, _payment: pi.id, _amount: p.amount_cents, _event: eventId }));
}
export async function reconcileLivePayment(p: LivePayment, d: LiveDeps = {}) {
  if (!p.stripe_session) return { status: p.status, credited: false };
  await verifyAccount(d);
  return settleLiveSession(p.stripe_session, null, d);
}

/**
 * LIVE webhook. 200 = handled or not ours (CRM, sandbox, other types); 401 = bad signature; 422 = ours but inconsistent
 * (needs a human); 503 = transient, Stripe retries and every database step is idempotent.
 */
export async function receiveStripeLiveWebhook(request: Request, d: LiveDeps = {}): Promise<Response> {
  const reply = (status: number, outcome: string) => Response.json({ ok: status < 400, outcome }, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST") return reply(405, "method");
  if (!liveStripeConfigured(d)) return reply(503, "not_configured");
  let event: LiveEvent;
  try {
    const raw = await readBounded(request.body, 1_000_000);
    if (!(await verifyStripeSignature(raw, request.headers.get("stripe-signature"), cfg(d).secret, (d.now ?? Date.now)()))) return reply(401, "signature");
    const parsed = liveEventSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return reply(400, "payload");
    event = parsed.data;
  } catch { return reply(400, "payload"); }
  const decision = classifyLiveEvent(event);
  if (decision.action === "ignore") return reply(200, "ignored:" + decision.reason);
  let stage: "transient" | "ours" = "transient";
  try {
    await verifyAccount(d);
    if (decision.action === "session") { stage = "ours"; const r = await settleLiveSession(decision.sessionId, event.id, d); return reply(200, r.duplicate ? "duplicate" : r.status); }
    let piId = decision.paymentIntent;
    if (!piId && decision.charge) piId = livePaymentId.parse(z.object({ payment_intent: z.string() }).parse(await stripe(d, "/v1/charges/" + decision.charge)).payment_intent);
    if (!piId) return reply(200, "ignored:malformed");
    const raw = await getIntentRaw(d, piId);
    // Scope first: payments of the CRM in the same account stop here and nothing about them is stored.
    const scope = z.object({ livemode: z.boolean(), metadata: z.record(z.string(), z.unknown()).nullish() }).safeParse(raw);
    if (!scope.success || scope.data.livemode !== true || scope.data.metadata?.["scope"] !== LIVE_SCOPE) return reply(200, "ignored:not_tv_consultas");
    stage = "ours";
    const pi = liveIntentSchema.parse(raw), p = await loadLivePayment(pi.metadata.payment_id, d), ch = pi.latest_charge;
    if (p.org_id !== pi.metadata.org_id || p.kind !== pi.metadata.kind || !ch || ch.payment_intent !== pi.id || ch.amount_refunded > p.amount_cents || (p.stripe_payment !== null && p.stripe_payment !== pi.id)) return reply(422, "divergent");
    const r = result.parse(await rpc(d, "tv_live_pay_reverse", { _id: p.id, _payment: pi.id, _event: event.id, _kind: decision.kind, _refunded_total: ch.amount_refunded, _disputed: ch.disputed || decision.kind === "dispute" }));
    return reply(200, r.duplicate ? "duplicate" : r.status);
  } catch (e) {
    // Never log payloads, documents or keys: only the event id and a coarse stage.
    const divergent = stage === "ours" && (e instanceof z.ZodError || e instanceof LiveDivergenceError);
    console.error("[stripe-live] evento", event.id, divergent ? "divergente" : "não processado");
    return reply(divergent ? 422 : 503, divergent ? "divergent" : "retry");
  }
}
