// Pure rules for LIVE Stripe events and objects. No I/O: shared by the webhook, reconciliation and tests.
// The live Stripe account is shared with the CRM, so everything that is not explicitly TV Consultas live is ignored.
import { z } from "zod";

export const LIVE_SCOPE = "tv_consultas_live";
/** Owner-confirmed live account (same account as the CRM). Not a secret. */
export const LIVE_STRIPE_ACCOUNT = "acct_1UJBBU8WmzGYCEla";
export const LIVE_WEBHOOK_PATH = "/api/public/stripe-live/webhook";
export const LIVE_TERMS_VERSION = "rascunho-2026-12";

const uuid = z.string().uuid();
export const liveSessionId = z.string().regex(/^cs_live_[A-Za-z0-9_]+$/);
export const livePaymentId = z.string().regex(/^pi_[A-Za-z0-9_]+$/);
const chargeId = z.string().regex(/^ch_[A-Za-z0-9_]+$/);
export const liveKind = z.enum(["partner_topup", "retail_order"]);
/** Only opaque ids travel to Stripe: never a document, a name or any report content. */
export const liveMetadata = z.object({ scope: z.literal(LIVE_SCOPE), kind: liveKind, payment_id: uuid, org_id: uuid }).strict();

export const liveEventSchema = z.object({
  id: z.string().regex(/^evt_[A-Za-z0-9_]+$/), type: z.string().max(80), livemode: z.boolean(), account: z.string().nullish(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
export type LiveEvent = z.infer<typeof liveEventSchema>;

export const liveSessionSchema = z.object({
  id: liveSessionId, object: z.literal("checkout.session"), livemode: z.literal(true), mode: z.literal("payment"), currency: z.literal("brl"),
  amount_total: z.number().int(), status: z.enum(["open", "complete", "expired"]), payment_status: z.string(), metadata: liveMetadata,
  client_reference_id: uuid, payment_intent: livePaymentId.nullable(), url: z.string().nullable(),
});
export type LiveSession = z.infer<typeof liveSessionSchema>;

export const liveIntentSchema = z.object({
  id: livePaymentId, object: z.literal("payment_intent"), livemode: z.literal(true), currency: z.literal("brl"), status: z.string(),
  amount_received: z.number().int(), metadata: liveMetadata,
  latest_charge: z.object({ object: z.literal("charge"), payment_intent: livePaymentId, paid: z.boolean(), refunded: z.boolean(), disputed: z.boolean(), amount_refunded: z.number().int().min(0) }).nullable(),
});
export type LiveIntent = z.infer<typeof liveIntentSchema>;

export const livePaymentSchema = z.object({
  id: uuid, org_id: uuid, kind: liveKind, environment: z.literal("production"), partner_account_id: uuid.nullable(), wallet_id: uuid.nullable(), actor_id: uuid,
  amount_cents: z.number().int(), status: z.enum(["pending", "paid", "expired", "refunded", "disputed", "review"]),
  stripe_session: liveSessionId.nullable(), stripe_payment: livePaymentId.nullable(), reversed_cents: z.number().int(), created_at: z.string(),
  order_id: uuid.optional(), product_name: z.string().optional(), email: z.string().optional(),
});
export type LivePayment = z.infer<typeof livePaymentSchema>;

const SESSION_EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "checkout.session.expired"];
const DISPUTE_EVENTS = ["charge.dispute.created", "charge.dispute.funds_withdrawn"];
export type LiveDecision =
  | { action: "ignore"; reason: "not_live" | "connected_account" | "other_event_type" | "not_tv_consultas" | "malformed" }
  | { action: "session"; sessionId: string }
  | { action: "reversal"; kind: "refund" | "dispute"; paymentIntent: string | null; charge: string | null };

/** Decides, from the signed payload alone, whether an event can concern TV Consultas live. Nothing is trusted beyond routing. */
export function classifyLiveEvent(e: LiveEvent): LiveDecision {
  if (e.livemode !== true) return { action: "ignore", reason: "not_live" };
  if (e.account) return { action: "ignore", reason: "connected_account" };
  const obj = e.data.object, meta = obj["metadata"];
  const scope = meta && typeof meta === "object" ? (meta as Record<string, unknown>)["scope"] : undefined;
  if (SESSION_EVENTS.includes(e.type)) {
    // CRM checkouts carry no TV Consultas live scope; sandbox scopes can never be credited here.
    if (scope !== LIVE_SCOPE) return { action: "ignore", reason: "not_tv_consultas" };
    const id = liveSessionId.safeParse(obj["id"]);
    return id.success ? { action: "session", sessionId: id.data } : { action: "ignore", reason: "malformed" };
  }
  const isRefund = e.type === "charge.refunded", isDispute = DISPUTE_EVENTS.includes(e.type);
  if (!isRefund && !isDispute) return { action: "ignore", reason: "other_event_type" };
  // A charge that states another scope is not ours; without a scope the payment intent is checked server-side.
  if (typeof scope === "string" && scope !== LIVE_SCOPE) return { action: "ignore", reason: "not_tv_consultas" };
  const pi = livePaymentId.safeParse(obj["payment_intent"]);
  const ch = chargeId.safeParse(isRefund ? obj["id"] : obj["charge"]);
  if (!pi.success && !ch.success) return { action: "ignore", reason: "malformed" };
  return { action: "reversal", kind: isRefund ? "refund" : "dispute", paymentIntent: pi.success ? pi.data : null, charge: ch.success ? ch.data : null };
}

/** Thrown when Stripe data about one of OUR payments does not match what we persisted: a human must look. */
export class LiveDivergenceError extends Error {}

/** The Stripe session must describe exactly the payment we persisted before calling Stripe. */
export function assertLiveSession(s: LiveSession, p: LivePayment): void {
  if (s.amount_total !== p.amount_cents || s.client_reference_id !== p.id || s.metadata.payment_id !== p.id || s.metadata.org_id !== p.org_id || s.metadata.kind !== p.kind || (p.stripe_session !== null && p.stripe_session !== s.id))
    throw new LiveDivergenceError("Sessão de pagamento divergente.");
}

export type PaidCheck = { state: "paid" } | { state: "reversed"; refundedTotal: number; disputed: boolean };
/** Confirms money actually received for this exact payment; a charge already refunded or disputed is never credited. */
export function assertLivePaid(pi: LiveIntent, s: LiveSession, p: LivePayment): PaidCheck {
  const ch = pi.latest_charge;
  if (pi.id !== s.payment_intent || pi.metadata.payment_id !== p.id || pi.metadata.org_id !== p.org_id || pi.metadata.kind !== p.kind || pi.status !== "succeeded" || pi.amount_received !== p.amount_cents || !ch || ch.payment_intent !== pi.id || !ch.paid || ch.amount_refunded > p.amount_cents)
    throw new LiveDivergenceError("Pagamento exige revisão financeira.");
  if (ch.disputed || ch.refunded || ch.amount_refunded > 0) return { state: "reversed", refundedTotal: ch.amount_refunded, disputed: ch.disputed };
  return { state: "paid" };
}

/** Restricted or secret LIVE key only; a test key can never configure live mode. */
export function liveStripeConfig(source: Record<string, string | undefined>) {
  const key = (source["TV_CONSULTAS_STRIPE_LIVE_KEY"] ?? "").trim(), secret = (source["TV_CONSULTAS_STRIPE_LIVE_WEBHOOK_SECRET"] ?? "").trim();
  const testSecret = (source["TV_CONSULTAS_STRIPE_TEST_WEBHOOK_SECRET"] ?? "").trim();
  const keyOk = /^(sk|rk)_live_[A-Za-z0-9_]+$/.test(key), secretOk = /^whsec_[A-Za-z0-9+/=_-]{16,}$/.test(secret) && secret !== testSecret;
  return { keyOk, secretOk, salesFlag: source["TV_CONSULTAS_LIVE_SALES_ENABLED"] === "true", key: keyOk ? key : null, secret: secretOk ? secret : null };
}
