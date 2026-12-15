// Mocks marcados: nenhuma chamada real à Stripe, ao fornecedor ou ao banco. Ids e segredos são fictícios.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac, webcrypto } from "node:crypto";
import { LIVE_SCOPE, LIVE_STRIPE_ACCOUNT, LIVE_WEBHOOK_PATH, assertLivePaid, assertLiveSession, classifyLiveEvent, liveMetadata, liveStripeConfig, type LiveEvent, type LivePayment } from "@/lib/stripe-live-validation";
import { LIVE_GATES, liveBlockers, liveChannelOpen, type LiveEnv, type LiveSnapshot } from "@/lib/live-readiness";
import { openLiveCheckout, receiveStripeLiveWebhook, type LiveDeps } from "@/lib/stripe-live.server";

afterEach(() => vi.unstubAllGlobals());
const PAY = "11111111-1111-4111-8111-111111111111", ORG = "22222222-2222-4222-8222-222222222222", PARTNER = "33333333-3333-4333-8333-333333333333";
const SECRET = "whsec_fixture_live_0123456789", NOW = 1_796_844_000_000;
const env = { TV_CONSULTAS_STRIPE_LIVE_KEY: "rk_live_fixture", TV_CONSULTAS_STRIPE_LIVE_WEBHOOK_SECRET: SECRET, TV_CONSULTAS_STRIPE_TEST_WEBHOOK_SECRET: "whsec_fixture_test_0123456789", TV_CONSULTAS_LIVE_SALES_ENABLED: "true" };
const meta = { scope: LIVE_SCOPE, kind: "partner_topup", payment_id: PAY, org_id: ORG };
const payment = (over: Partial<LivePayment> = {}): LivePayment => ({ id: PAY, org_id: ORG, kind: "partner_topup", environment: "production", partner_account_id: PARTNER, wallet_id: PARTNER, actor_id: PARTNER, amount_cents: 10000, status: "pending", stripe_session: "cs_live_a", stripe_payment: null, reversed_cents: 0, created_at: new Date(NOW).toISOString(), ...over });
const session = (over: Record<string, unknown> = {}) => ({ id: "cs_live_a", object: "checkout.session", livemode: true, mode: "payment", currency: "brl", amount_total: 10000, status: "complete", payment_status: "paid", metadata: meta, client_reference_id: PAY, payment_intent: "pi_a", url: null, ...over });
const charge = (over: Record<string, unknown> = {}) => ({ object: "charge", payment_intent: "pi_a", paid: true, refunded: false, disputed: false, amount_refunded: 0, ...over });
const intent = (over: Record<string, unknown> = {}) => ({ id: "pi_a", object: "payment_intent", livemode: true, currency: "brl", status: "succeeded", amount_received: 10000, metadata: meta, latest_charge: charge(), ...over });
const evt = (type: string, object: Record<string, unknown>, over: Partial<LiveEvent> = {}): LiveEvent => ({ id: "evt_1", type, livemode: true, data: { object }, ...over });

function signed(event: unknown, secret = SECRET) {
  const raw = JSON.stringify(event), t = String(NOW / 1000);
  return new Request("https://consultas.tvbancario.com.br" + LIVE_WEBHOOK_PATH, { method: "POST", body: raw, headers: { "stripe-signature": "t=" + t + ",v1=" + createHmac("sha256", secret).update(t + "." + raw).digest("hex") } });
}
/** Fake Stripe API + fake database RPC layer that mimics the once-only rules proven in scripts/db-live-test.sql. */
function harness(stripeObjects: Record<string, unknown>, p: LivePayment | null = payment()) {
  const calls: string[] = [], rpcs: { name: string; args: Record<string, unknown> }[] = [], seen = new Set<string>();
  let credits = 0;
  const deps: LiveDeps = {
    env, now: () => NOW,
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url).replace("https://api.stripe.com", ""); calls.push((init?.method ?? "GET") + " " + path);
      if (path === "/v1/account") return Response.json({ id: LIVE_STRIPE_ACCOUNT, object: "account" });
      const hit = stripeObjects[path];
      return hit === undefined ? new Response("{}", { status: 404 }) : Response.json(hit);
    }) as typeof fetch,
    rpc: async (name, args) => {
      rpcs.push({ name, args });
      if (name === "tv_live_pay_load") return p;
      if (name === "tv_live_pay_link") return null;
      const event = args["_event"] as string | null;
      if (event && seen.has(event)) return { status: "paid", credited: false, duplicate: true };
      if (event) seen.add(event);
      if (name === "tv_live_pay_confirm") { const first = credits === 0; if (first) credits++; return { status: "paid", credited: first, duplicate: false }; }
      if (name === "tv_live_pay_expire") return { status: "expired", duplicate: false };
      return { status: args["_disputed"] ? "disputed" : "refunded", duplicate: false };
    },
  };
  return { deps, calls, rpcs, credits: () => credits, names: () => rpcs.map((r) => r.name).filter((n) => n !== "tv_live_pay_load") };
}
const INTENT_PATH = "/v1/payment_intents/pi_a?expand%5B%5D=latest_charge";

describe("Stripe live — filtro de eventos (puro)", () => {
  it("ignora eventos do CRM, do sandbox, de contas conectadas e de outros tipos", () => {
    expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_live_crm", metadata: {} }))).toEqual({ action: "ignore", reason: "not_tv_consultas" });
    expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_live_crm", metadata: { scope: "crm_honorarios" } }))).toEqual({ action: "ignore", reason: "not_tv_consultas" });
    for (const scope of ["tv_consultas_test", "tv_consultas_retail_test"]) expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_live_x", metadata: { scope } })).action).toBe("ignore");
    expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_test_a", metadata: meta }, { livemode: false }))).toEqual({ action: "ignore", reason: "not_live" });
    expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_test_a", metadata: meta }))).toEqual({ action: "ignore", reason: "malformed" });
    expect(classifyLiveEvent(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta }, { account: "acct_other" }))).toEqual({ action: "ignore", reason: "connected_account" });
    expect(classifyLiveEvent(evt("invoice.paid", { id: "in_1", metadata: meta }))).toEqual({ action: "ignore", reason: "other_event_type" });
    expect(classifyLiveEvent(evt("charge.refunded", { id: "ch_1", payment_intent: "pi_1", metadata: { scope: "crm_honorarios" } })).action).toBe("ignore");
  });
  it("encaminha somente sessões e reversões TV Consultas live", () => {
    expect(classifyLiveEvent(evt("checkout.session.async_payment_succeeded", { id: "cs_live_a", metadata: meta }))).toEqual({ action: "session", sessionId: "cs_live_a" });
    expect(classifyLiveEvent(evt("charge.refunded", { id: "ch_1", payment_intent: "pi_a", metadata: {} }))).toEqual({ action: "reversal", kind: "refund", paymentIntent: "pi_a", charge: "ch_1" });
    expect(classifyLiveEvent(evt("charge.dispute.created", { id: "dp_1", charge: "ch_1", payment_intent: null }))).toEqual({ action: "reversal", kind: "dispute", paymentIntent: null, charge: "ch_1" });
  });
  it("metadata aceita apenas ids opacos (sem CPF, nome ou resultado)", () => {
    expect(liveMetadata.safeParse(meta).success).toBe(true);
    expect(liveMetadata.safeParse({ ...meta, documento: "52998224725" }).success).toBe(false);
    expect(liveMetadata.safeParse({ ...meta, scope: "tv_consultas_test" }).success).toBe(false);
  });
  it("valida valor, moeda, ids, conta de origem e reversões antes de confirmar", () => {
    const p = payment(), s = session() as never, ok = intent() as never;
    expect(() => assertLiveSession(s, p)).not.toThrow();
    for (const bad of [{ amount_total: 9999 }, { client_reference_id: ORG }, { metadata: { ...meta, org_id: PAY } }, { metadata: { ...meta, kind: "retail_order" } }, { id: "cs_live_other" }]) expect(() => assertLiveSession(session(bad) as never, p)).toThrow();
    expect(assertLivePaid(ok, s, p)).toEqual({ state: "paid" });
    for (const bad of [{ status: "processing" }, { amount_received: 5000 }, { id: "pi_b" }, { latest_charge: null }, { latest_charge: charge({ paid: false }) }, { metadata: { ...meta, payment_id: ORG } }]) expect(() => assertLivePaid(intent(bad) as never, s, p)).toThrow();
    expect(assertLivePaid(intent({ latest_charge: charge({ amount_refunded: 10000, refunded: true }) }) as never, s, p)).toEqual({ state: "reversed", refundedTotal: 10000, disputed: false });
  });
  it("chave de teste, segredo de teste reaproveitado ou ausência nunca configuram o modo live", () => {
    expect(liveStripeConfig(env)).toMatchObject({ keyOk: true, secretOk: true, salesFlag: true });
    expect(liveStripeConfig({ ...env, TV_CONSULTAS_STRIPE_LIVE_KEY: "sk_test_fixture" }).keyOk).toBe(false);
    expect(liveStripeConfig({ ...env, TV_CONSULTAS_STRIPE_LIVE_WEBHOOK_SECRET: env.TV_CONSULTAS_STRIPE_TEST_WEBHOOK_SECRET }).secretOk).toBe(false);
    expect(liveStripeConfig({})).toMatchObject({ keyOk: false, secretOk: false, salesFlag: false, key: null, secret: null });
  });
});

describe("Stripe live — webhook (Stripe e banco simulados)", () => {
  const stub = () => vi.stubGlobal("crypto", webcrypto);
  it("recusa assinatura do segredo de teste e responde 503 sem configuração", async () => {
    stub();
    const h = harness({});
    expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta }), env.TV_CONSULTAS_STRIPE_TEST_WEBHOOK_SECRET), h.deps)).status).toBe(401);
    expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), { ...h.deps, env: {} })).status).toBe(503);
    expect(h.calls).toEqual([]); expect(h.rpcs).toEqual([]);
  });
  it("evento do CRM ou do sandbox: 200, nenhuma chamada à Stripe e nada gravado", async () => {
    stub();
    const h = harness({});
    for (const e of [evt("checkout.session.completed", { id: "cs_live_crm", metadata: { cliente: "x" } }), evt("checkout.session.completed", { id: "cs_test_a", metadata: { scope: "tv_consultas_test" } }, { livemode: false }), evt("customer.created", { id: "cus_1" })]) {
      const res = await receiveStripeLiveWebhook(signed(e), h.deps);
      expect(res.status).toBe(200); expect(((await res.json()) as { outcome: string }).outcome).toMatch(/^ignored:/);
    }
    expect(h.calls).toEqual([]); expect(h.rpcs).toEqual([]);
  });
  it("estorno de pagamento do CRM na mesma conta é ignorado após checar só o escopo", async () => {
    stub();
    const h = harness({ [INTENT_PATH]: intent({ metadata: { honorario: "123" } }) });
    const res = await receiveStripeLiveWebhook(signed(evt("charge.refunded", { id: "ch_1", payment_intent: "pi_a", metadata: {} })), h.deps);
    expect(res.status).toBe(200); expect(((await res.json()) as { outcome: string }).outcome).toBe("ignored:not_tv_consultas"); expect(h.rpcs).toEqual([]);
  });
  it("confirma consultando a Stripe e credita uma única vez com webhooks duplicados", async () => {
    stub();
    const h = harness({ "/v1/checkout/sessions/cs_live_a": session(), [INTENT_PATH]: intent() });
    const e = evt("checkout.session.async_payment_succeeded", { id: "cs_live_a", metadata: meta, amount_total: 1 });
    const first = await receiveStripeLiveWebhook(signed(e), h.deps), second = await receiveStripeLiveWebhook(signed(e), h.deps);
    const third = await receiveStripeLiveWebhook(signed({ ...e, id: "evt_2", type: "checkout.session.completed" }), h.deps);
    expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
    expect(((await second.json()) as { outcome: string }).outcome).toBe("duplicate");
    expect(h.credits()).toBe(1);
    const confirm = h.rpcs.find((r) => r.name === "tv_live_pay_confirm")!;
    expect(confirm.args).toEqual({ _id: PAY, _session: "cs_live_a", _payment: "pi_a", _amount: 10000, _event: "evt_1" });
    expect(h.calls.every((c) => c.startsWith("GET "))).toBe(true);
  });
  it("PIX ainda não pago não credita; sessão expirada só expira", async () => {
    stub();
    const pending = harness({ "/v1/checkout/sessions/cs_live_a": session({ payment_status: "unpaid" }) });
    expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), pending.deps)).status).toBe(200);
    expect(pending.names()).toEqual([]);
    const expired = harness({ "/v1/checkout/sessions/cs_live_a": session({ status: "expired", payment_status: "unpaid", payment_intent: null }) });
    await receiveStripeLiveWebhook(signed(evt("checkout.session.expired", { id: "cs_live_a", metadata: meta })), expired.deps);
    expect(expired.names()).toEqual(["tv_live_pay_expire"]);
  });
  it("valor, moeda, sandbox ou pedido divergente: 422 e nenhum crédito", async () => {
    stub();
    for (const bad of [session({ amount_total: 9999 }), session({ currency: "usd" }), session({ livemode: false }), session({ metadata: { ...meta, scope: "tv_consultas_test" } })]) {
      const h = harness({ "/v1/checkout/sessions/cs_live_a": bad, [INTENT_PATH]: intent() });
      expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), h.deps)).status).toBe(422);
      expect(h.names()).toEqual([]);
    }
    const h = harness({ "/v1/checkout/sessions/cs_live_a": session(), [INTENT_PATH]: intent({ amount_received: 100 }) });
    expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), h.deps)).status).toBe(422);
    expect(h.credits()).toBe(0);
  });
  it("falha transitória da Stripe devolve 503 para nova tentativa, sem gravar", async () => {
    stub();
    const h = harness({});
    expect((await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), h.deps)).status).toBe(503);
    expect(h.names()).toEqual([]);
  });
  it("estorno e disputa usam o acumulado da Stripe; pago já estornado vira reversão, não crédito", async () => {
    stub();
    const refund = harness({ [INTENT_PATH]: intent({ latest_charge: charge({ amount_refunded: 4000 }) }) }, payment({ status: "paid", stripe_payment: "pi_a" }));
    await receiveStripeLiveWebhook(signed(evt("charge.refunded", { id: "ch_1", payment_intent: "pi_a", amount_refunded: 1 })), refund.deps);
    expect(refund.rpcs.at(-1)).toEqual({ name: "tv_live_pay_reverse", args: { _id: PAY, _payment: "pi_a", _event: "evt_1", _kind: "refund", _refunded_total: 4000, _disputed: false } });
    const dispute = harness({ "/v1/charges/ch_1": { payment_intent: "pi_a" }, [INTENT_PATH]: intent({ latest_charge: charge({ disputed: true }) }) }, payment({ status: "paid", stripe_payment: "pi_a" }));
    await receiveStripeLiveWebhook(signed(evt("charge.dispute.created", { id: "dp_1", charge: "ch_1" })), dispute.deps);
    expect(dispute.rpcs.at(-1)?.args).toMatchObject({ _kind: "dispute", _disputed: true });
    const late = harness({ "/v1/checkout/sessions/cs_live_a": session(), [INTENT_PATH]: intent({ latest_charge: charge({ refunded: true, amount_refunded: 10000 }) }) });
    await receiveStripeLiveWebhook(signed(evt("checkout.session.completed", { id: "cs_live_a", metadata: meta })), late.deps);
    expect(late.names()).toEqual(["tv_live_pay_reverse"]); expect(late.credits()).toBe(0);
    const foreign = harness({ [INTENT_PATH]: intent() }, payment({ status: "paid", stripe_payment: "pi_other" }));
    expect((await receiveStripeLiveWebhook(signed(evt("charge.refunded", { id: "ch_1", payment_intent: "pi_a" })), foreign.deps)).status).toBe(422);
  });
  it("checkout: sem a chave de implantação não chama a Stripe; com ela envia PIX, BRL e só ids opacos", async () => {
    const closed = harness({});
    await expect(openLiveCheckout(payment({ stripe_session: null }), { ...closed.deps, env: { ...env, TV_CONSULTAS_LIVE_SALES_ENABLED: "false" } })).rejects.toThrow();
    expect(closed.calls).toEqual([]);
    let body = "", key = "";
    const h = harness({});
    h.deps.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith("/v1/account")) return Response.json({ id: LIVE_STRIPE_ACCOUNT, object: "account" });
      body = String(init?.body); key = new Headers(init?.headers).get("Idempotency-Key") ?? "";
      return Response.json(session({ status: "open", payment_status: "unpaid", payment_intent: null, url: "https://checkout.stripe.com/c/pay/cs_live_a" }));
    }) as typeof fetch;
    const order = payment({ kind: "retail_order", partner_account_id: null, wallet_id: null, stripe_session: null, order_id: ORG, product_name: "Produto fictício", email: "qa@example.invalid" });
    h.deps.rpc = async () => null;
    await expect(openLiveCheckout(order, h.deps)).rejects.toThrow(); // metadata kind differs from the fake session: refused
    expect(key).toBe("tv-consultas-live-" + PAY);
    const sent = new URLSearchParams(body);
    expect(sent.get("payment_method_types[0]")).toBe("pix"); expect(sent.get("line_items[0][price_data][currency]")).toBe("brl"); expect(sent.get("metadata[scope]")).toBe(LIVE_SCOPE);
    expect([...sent.keys()].filter((k) => k.startsWith("metadata[")).sort()).toEqual(["metadata[kind]", "metadata[org_id]", "metadata[payment_id]", "metadata[scope]"]);
    expect([...sent.values()].some((v) => /^\d{11,14}$/.test(v.replace(/[.\-/]/g, "")))).toBe(false); expect(body).not.toMatch(/document|cpf/i);
    const wrongAccount = harness({});
    wrongAccount.deps.fetch = (async () => Response.json({ id: "acct_outra", object: "account" })) as typeof fetch;
    await expect(openLiveCheckout(payment({ stripe_session: null }), wrongAccount.deps)).rejects.toThrow("Conta Stripe divergente.");
  });
});

describe("Prontidão live (pura)", () => {
  const openEnv: LiveEnv = { stripeKey: true, webhookSecret: true, salesFlag: true, supplierKey: "configurada", email: true };
  const product = { slug: "d6", name: "D6", homologated: true, homologation_ref: "piloto", blocked_reason: null, retail_enabled: true, partner_enabled: true, retail_price_cents: 4990, partner_price_cents: 3990, cost_cents: 1643, retail_open: true, partner_open: true };
  const snap = (over: Partial<LiveSnapshot> = {}): LiveSnapshot => ({ gates: LIVE_GATES.map((g) => ({ gate: g.gate, confirmed: true, evidence: "evidência fictícia", confirmed_at: "2026-12-15T00:00:00Z" })), controls: { kill_switch: false, kill_reason: null, retail_enabled: true, partner_enabled: true, updated_at: "2026-12-15T00:00:00Z" }, products: [product], retail_open: true, partner_open: true, attention: { payments_review: 0, wallets_frozen: 0, deficit_cents: 0, holder_pending: 0 }, ...over });
  it("abre somente com tudo confirmado", () => {
    expect(liveBlockers(snap(), openEnv)).toEqual([]);
    expect(liveChannelOpen(snap(), openEnv, "retail")).toBe(true);
  });
  it("qualquer item faltando mantém fechado", () => {
    const closed: [LiveSnapshot, LiveEnv][] = [
      [snap({ gates: snap().gates.map((g) => (g.gate === "live_fulfilment" ? { ...g, confirmed: false } : g)) }), openEnv],
      [snap({ gates: snap().gates.slice(1) }), openEnv],
      [snap({ controls: { ...snap().controls!, kill_switch: true } }), openEnv],
      [snap({ controls: null }), openEnv],
      [snap({ retail_open: false, partner_open: false }), openEnv],
      [snap(), { ...openEnv, salesFlag: false }], [snap(), { ...openEnv, stripeKey: false }], [snap(), { ...openEnv, webhookSecret: false }], [snap(), { ...openEnv, supplierKey: "ausente" }],
    ];
    for (const [s, e] of closed) { expect(liveChannelOpen(s, e, "retail")).toBe(false); expect(liveChannelOpen(s, e, "partner")).toBe(false); }
    expect(liveChannelOpen(snap(), { ...openEnv, email: false }, "retail")).toBe(false);
    expect(liveBlockers(snap({ gates: [] }), { stripeKey: false, webhookSecret: false, salesFlag: false, supplierKey: "ausente", email: false }).length).toBeGreaterThanOrEqual(11);
  });
});
