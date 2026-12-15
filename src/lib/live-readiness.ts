// Pure go-live readiness rules shared by the admin panel, the server and tests. Sales stay closed unless every item holds.
export const LIVE_GATES = [
  { gate: "stripe_eligibility", label: "Elegibilidade contratual na Stripe", help: "Confirmação da Stripe de que relatórios/diagnósticos de crédito e créditos pré-pagos próprios são aceitos nesta conta. A conta de advocacia existente não garante o novo produto." },
  { gate: "partnerhub_resale", label: "Autorização de revenda — Partner Hub", help: "Autorização contratual do fornecedor para revender consultas a parceiros e ao varejo." },
  { gate: "lgpd_review", label: "Revisão LGPD e documentos legais", help: "Termos de uso, política de privacidade, bases legais e retenção revisados por responsável habilitado." },
  { gate: "credentials", label: "Credenciais live no servidor", help: "Chave Stripe live, segredo do webhook live e chave comercial do fornecedor salvos somente no cofre do servidor." },
  { gate: "controlled_homologation", label: "Homologação real controlada", help: "Roteiro de homologação executado com cobrança e consulta reais autorizadas, conciliadas ponta a ponta." },
  { gate: "live_fulfilment", label: "Execução live do fornecedor implantada", help: "Processamento live dos pedidos pagos (fila, consulta ao fornecedor, entrega do relatório). Ainda não implantado nesta versão: não pode ser confirmado." },
] as const;
export type LiveGate = (typeof LIVE_GATES)[number]["gate"];
/** Gates that the current release cannot confirm, whatever the admin does. */
export const UNDEPLOYED_GATES: readonly LiveGate[] = ["live_fulfilment"];

export interface LiveSnapshot {
  gates: { gate: string; confirmed: boolean; evidence: string | null; confirmed_at: string | null }[];
  controls: { kill_switch: boolean; kill_reason: string | null; retail_enabled: boolean; partner_enabled: boolean; updated_at: string } | null;
  products: { slug: string; name: string; homologated: boolean; homologation_ref: string | null; blocked_reason: string | null; retail_enabled: boolean; partner_enabled: boolean; retail_price_cents: number | null; partner_price_cents: number | null; cost_cents: number | null; retail_open: boolean; partner_open: boolean }[];
  retail_open: boolean; partner_open: boolean;
  attention: { payments_review: number; wallets_frozen: number; deficit_cents: number; holder_pending: number };
}
export interface LiveEnv { stripeKey: boolean; webhookSecret: boolean; salesFlag: boolean; supplierKey: "configurada" | "ausente" | "invalida"; email: boolean }

export function liveBlockers(s: LiveSnapshot, env: LiveEnv): string[] {
  const out: string[] = [];
  for (const g of LIVE_GATES) {
    const row = s.gates.find((x) => x.gate === g.gate);
    if (!row?.confirmed) out.push(UNDEPLOYED_GATES.includes(g.gate) ? `${g.label} (etapa pendente de desenvolvimento)` : `${g.label} não confirmada`);
  }
  if (!s.controls || s.controls.kill_switch) out.push("Parada de emergência ligada");
  if (!env.stripeKey) out.push("Chave Stripe live ausente ou inválida no servidor");
  if (!env.webhookSecret) out.push("Segredo do webhook live ausente, inválido ou igual ao de teste");
  if (env.supplierKey !== "configurada") out.push("Chave comercial do fornecedor ausente ou inválida");
  if (!env.email) out.push("Envio de e-mail seguro não configurado");
  if (!env.salesFlag) out.push("Chave de implantação de vendas live desligada no servidor");
  if (!s.products.some((p) => p.retail_open || p.partner_open)) out.push("Nenhum produto liberado para venda live");
  return out;
}
/** A channel sells only when the database says so AND the server deployment is complete. Fail closed on anything missing. */
export function liveChannelOpen(s: LiveSnapshot, env: LiveEnv, channel: "retail" | "partner"): boolean {
  const db = channel === "retail" ? s.retail_open : s.partner_open;
  return db === true && env.stripeKey && env.webhookSecret && env.salesFlag && env.supplierKey === "configurada" && (channel === "partner" || env.email)
    && LIVE_GATES.every((g) => s.gates.some((x) => x.gate === g.gate && x.confirmed)) && s.controls?.kill_switch === false;
}
