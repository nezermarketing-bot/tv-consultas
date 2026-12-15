import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, requireActor, requireRole } from "./actor.server";
import { canFinance, canManage } from "./authz";
import { liveBlockers, liveChannelOpen, type LiveEnv, type LiveSnapshot } from "./live-readiness";
import { LIVE_STRIPE_ACCOUNT, LIVE_TERMS_VERSION, LIVE_WEBHOOK_PATH, liveStripeConfig } from "./stripe-live-validation";
import { parseDocument } from "./documents";
import { isSandboxFixture } from "./sandbox-fixtures";

const gateRow = z.object({ gate: z.string(), confirmed: z.boolean(), evidence: z.string().nullable(), confirmed_at: z.string().nullable() });
const productRow = z.object({ slug: z.string(), name: z.string(), homologated: z.boolean(), homologation_ref: z.string().nullable(), blocked_reason: z.string().nullable(), retail_enabled: z.boolean(), partner_enabled: z.boolean(), retail_price_cents: z.number().nullable(), partner_price_cents: z.number().nullable(), cost_cents: z.number().nullable(), retail_open: z.boolean(), partner_open: z.boolean() });
const snapshotSchema = z.object({
  gates: z.array(gateRow), controls: z.object({ kill_switch: z.boolean(), kill_reason: z.string().nullable(), retail_enabled: z.boolean(), partner_enabled: z.boolean(), updated_at: z.string() }).nullable(),
  products: z.array(productRow), retail_open: z.boolean(), partner_open: z.boolean(),
  attention: z.object({ payments_review: z.number(), wallets_frozen: z.number(), deficit_cents: z.number(), holder_pending: z.number() }),
});
async function liveEnv(): Promise<LiveEnv> {
  const c = liveStripeConfig(process.env), { productionKeyStatus } = await import("./partnerhub-preflight.server");
  return { stripeKey: c.keyOk, webhookSecret: c.secretOk, salesFlag: c.salesFlag, supplierKey: productionKeyStatus(), email: Boolean(process.env["RESEND_API_KEY"] && process.env["TV_CONSULTAS_RESEND_FROM"]) };
}
async function view(raw: unknown) {
  const snapshot: LiveSnapshot = snapshotSchema.parse(raw), env = await liveEnv();
  return { snapshot, env, blockers: liveBlockers(snapshot, env), retailOpen: liveChannelOpen(snapshot, env, "retail"), partnerOpen: liveChannelOpen(snapshot, env, "partner"), stripeAccount: LIVE_STRIPE_ACCOUNT, webhookUrl: "https://consultas.tvbancario.com.br" + LIVE_WEBHOOK_PATH, termsVersion: LIVE_TERMS_VERSION };
}
async function call(name: string, args: Record<string, unknown>) {
  const db = await admin(), { data, error } = await db.rpc(name as never, args as never);
  // Database messages here are our own pt-BR business rules (no data); anything else gets a neutral message.
  if (error) throw new Error(/^[a-zçãáéíóúâêô0-9 ():;,—-]{4,120}$/i.test(error.message) ? "Não permitido: " + error.message + "." : "Operação não confirmada.");
  return data;
}

export const getLiveReadiness = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const a = await requireActor(context.userId);
  requireRole(a, canFinance(a));
  return { ...(await view(await call("tv_live_readiness", { _org: a.orgId }))), canEdit: canManage(a) };
});
export const setLiveGate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ gate: z.enum(["stripe_eligibility", "partnerhub_resale", "lgpd_review", "credentials", "controlled_homologation", "live_fulfilment"]), confirmed: z.boolean(), evidence: z.string().trim().max(300).optional() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    requireRole(a, canManage(a));
    return view(await call("tv_live_gate_set", { _org: a.orgId, _actor: a.userId, _gate: data.gate, _confirmed: data.confirmed, _evidence: data.evidence ?? null }));
  });
export const setLiveControl = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ killSwitch: z.boolean(), retail: z.boolean(), partner: z.boolean(), reason: z.string().trim().max(300).optional() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    requireRole(a, canManage(a));
    return view(await call("tv_live_control_set", { _org: a.orgId, _actor: a.userId, _kill: data.killSwitch, _retail: data.retail, _partner: data.partner, _reason: data.reason ?? null }));
  });
const cents = z.number().int().min(100).max(10_000_000).nullable();
export const setLiveProduct = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ slug: z.string().regex(/^[a-z0-9-]{1,64}$/), homologated: z.boolean(), retail: z.boolean(), partner: z.boolean(), retailPriceCents: cents, partnerPriceCents: cents, costCents: z.number().int().min(1).max(100_000).nullable() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    requireRole(a, canManage(a));
    return view(await call("tv_live_product_set", { _org: a.orgId, _actor: a.userId, _slug: data.slug, _homologated: data.homologated, _retail: data.retail, _partner: data.partner, _retail_price: data.retailPriceCents, _partner_price: data.partnerPriceCents, _cost: data.costCents }));
  });

/** Partner prepaid credit (own consumption only). Closed until every gate, switch and deployment flag is open. */
export const createLiveTopup = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ amount: z.number().int().min(1000).max(1_000_000), attempt: z.string().uuid(), confirmRealCharge: z.literal(true) }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    if (a.role !== "parceiro" || !a.partnerAccountId) throw new Error("Recarga reservada ao parceiro ativo.");
    const state = await view(await call("tv_live_readiness", { _org: a.orgId }));
    if (!state.partnerOpen) throw new Error("Recargas reais ainda não estão disponíveis.");
    const { livePaymentSchema } = await import("./stripe-live-validation"), { openLiveCheckout } = await import("./stripe-live.server");
    const p = livePaymentSchema.parse(await call("tv_live_topup_begin", { _actor: a.userId, _org: a.orgId, _partner: a.partnerAccountId, _attempt: data.attempt, _amount: data.amount }));
    return openLiveCheckout(p);
  });
/** Retail purchase by the holder or an authorised representative. No supplier query happens here. */
export const createLiveRetailOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ slug: z.string().regex(/^[a-z0-9-]{1,64}$/), document: z.string().max(20), price: z.number().int().min(100).max(10_000_000), attempt: z.string().uuid(), legalBasis: z.enum(["titular", "representante_autorizado"]), acceptTerms: z.literal(true), confirmRealCharge: z.literal(true) }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const db = await admin(), { data: u, error } = await db.auth.admin.getUserById(context.userId);
    if (error || !u.user?.email_confirmed_at || !u.user.email || u.user.app_metadata["tv_crm_sso"] === true) throw new Error("Confirme seu e-mail antes de continuar.");
    const doc = parseDocument(data.document, { allowAlphanumericCnpj: false });
    if (!doc || doc.type !== "cpf" || isSandboxFixture(doc.canonical)) throw new Error("Informe um CPF válido.");
    const { data: org } = await db.from("orgs").select("id").eq("slug", "tvbancario").single();
    if (!org) throw new Error("Compra indisponível.");
    const state = await view(await call("tv_live_readiness", { _org: org.id }));
    if (!state.retailOpen) throw new Error("Compras reais ainda não estão disponíveis.");
    const { livePaymentSchema } = await import("./stripe-live-validation"), { openLiveCheckout } = await import("./stripe-live.server");
    const p = livePaymentSchema.parse(await call("tv_live_retail_begin", { _user: context.userId, _email: u.user.email.trim().toLowerCase(), _attempt: data.attempt, _slug: data.slug, _document: doc.canonical, _masked: doc.masked, _price: data.price, _legal: data.legalBasis, _terms: LIVE_TERMS_VERSION }));
    return openLiveCheckout(p);
  });
export const reconcileLivePaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    if (a.role === "operador") throw new Error("Acesso não autorizado.");
    const { loadLivePayment, reconcileLivePayment } = await import("./stripe-live.server");
    const p = await loadLivePayment(data.id);
    if (p.org_id !== a.orgId || (a.role === "parceiro" && (!a.partnerAccountId || a.partnerAccountId !== p.partner_account_id))) throw new Error("Pagamento não encontrado.");
    const r = await reconcileLivePayment(p);
    return { status: r.status, credited: r.credited === true };
  });
export const verifyLiveHolder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), reference: z.string().trim().min(10).max(200) }).strict().parse(d))
  .handler(async ({ data, context }) => {
    const a = await requireActor(context.userId);
    requireRole(a, canManage(a));
    await call("tv_live_retail_verify_holder", { _org: a.orgId, _actor: a.userId, _id: data.orderId, _ref: data.reference });
    return { ok: true };
  });

const nonnegative = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const operationsSchema = z.object({
  payments: z.object({pending:nonnegative,paid:nonnegative,review:nonnegative,refunded:nonnegative,expired:nonnegative,paid_cents:nonnegative,reversed_cents:nonnegative}),
  wallets: z.object({count:nonnegative,balance_cents:nonnegative,reserved_cents:nonnegative,deficit_cents:nonnegative,frozen:nonnegative}),
  retail: z.object({awaiting_payment:nonnegative,holder_pending:nonnegative,verified_pending:nonnegative,review:nonnegative,completed:nonnegative}),
  components: z.object({pending:nonnegative,in_flight:nonnegative,review:nonnegative,finished:nonnegative}),
});
/** Finance/admin only; organisation comes exclusively from the authenticated actor. */
export const getLiveOperationsSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({context}) => {
    const a = await requireActor(context.userId);
    requireRole(a, canFinance(a));
    return operationsSchema.parse(await call("tv_live_operations_summary", {_org:a.orgId}));
  });
