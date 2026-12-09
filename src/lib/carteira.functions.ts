import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canFinance, canManage } from "./authz";
import { getAdapter } from "./providers/registry.server";

export const getWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    if (actor.role === "operador") return { wallets: [], ledger: [] };
    const db = await admin();
    let wq = db.from("wallet_accounts").select("id, partner_account_id, environment, is_fictitious, balance_cents, reserved_cents, partner_accounts(name)").eq("org_id", actor.orgId);
    if (actor.role === "parceiro") wq = wq.eq("partner_account_id", actor.partnerAccountId ?? "");
    const { data: wallets,error:walletError } = await wq;
    if(walletError)throw new Error("Não foi possível consultar as carteiras.");
    const ids = (wallets ?? []).map((w) => w.id);
    const { data: ledger,error:ledgerError } = ids.length ? await db.from("wallet_ledger").select("id, wallet_id, request_id, entry_type, amount_cents, balance_after, reserved_after, note, created_at").in("wallet_id", ids).order("created_at", { ascending: false }).limit(100) : { data: [],error:null };
    if(ledgerError)throw new Error("Não foi possível consultar o extrato.");
    return {
      wallets: (wallets ?? []).map((w) => ({ ...w, partner_name: (w.partner_accounts as { name: string } | null)?.name ?? null, partner_accounts: undefined })),
      ledger: ledger ?? [],
    };
  });

export const creditTestWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ walletId: z.string().uuid(), amountCents: z.number().int().min(1).max(10_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    const { data: w } = await db.from("wallet_accounts").select("org_id").eq("id", data.walletId).maybeSingle();
    if (!w || w.org_id !== actor.orgId) return { message: "Carteira não encontrada." };
    const { error } = await db.rpc("wallet_credit_test", { _wallet_id: data.walletId, _amount: data.amountCents, _actor: actor.userId, _note: "Crédito fictício de sandbox" });
    if (error) return { message: "Crédito recusado: só carteiras fictícias de teste aceitam crédito manual." };
    await audit(actor, "carteira.credito_teste", "wallet", data.walletId, { centavos: data.amountCents });
    return { message: "Crédito fictício adicionado (sem dinheiro real)." };
  });

export const getProviderBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canFinance(actor));
    const settings = await getSettings(actor.orgId);
    try {
      const res = await getAdapter("partnerhub", settings.active_environment).getBalance();
      if (!res.ok) return { saldoCentavos: null, message: res.error };
      return { saldoCentavos: res.data.saldoCentavos, message: "Saldo da conta no fornecedor (ambiente de teste)." };
    } catch (e) {
      return { saldoCentavos: null, message: e instanceof Error ? e.message : "Erro" };
    }
  });

export const listFinance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canFinance(actor));
    const db = await admin();
    const { data: cases } = await db.from("reconciliation_cases").select("id, request_id, reason, status, resolution, created_at").eq("org_id", actor.orgId).order("created_at", { ascending: false }).limit(100);
    const { data: rsv } = await db.from("wallet_reservations").select("id, request_id, amount_cents, status, created_at, wallet_accounts!inner(org_id)").eq("wallet_accounts.org_id", actor.orgId).eq("status", "reserved").limit(100);
    return { cases: cases ?? [], reservations: (rsv ?? []).map(({ wallet_accounts: _w, ...r }) => r) };
  });
