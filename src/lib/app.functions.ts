import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, loadActor, requireActor } from "./actor.server";
import { canFinance } from "./authz";
import { dayKey } from "./format";

/** Sessão → vínculo. Aceita convite pendente (e-mail confirmado) ou bootstrap via secret BOOTSTRAP_ADMIN_EMAIL. */
export const getMe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let actor = await loadActor(context.userId);
    if (!actor) {
      const db = await admin();
      const {data: prior,error:priorError}=await db.from("memberships").select("id").eq("user_id",context.userId).limit(1);
      if(priorError)throw new Error("Não foi possível verificar o vínculo.");
      if(prior?.length)return {actor:null}; // Revogação, suspensão ou múltiplos vínculos não reativam por convite antigo.
      const { data: u } = await db.auth.admin.getUserById(context.userId);
      const email = u.user?.email?.toLowerCase() ?? null;
      const confirmed = Boolean(u.user?.email_confirmed_at);
      if (email && confirmed) {
        const { data: inv } = await db.from("org_invites").select("*").eq("email", email).is("accepted_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (inv) {
          await db.from("memberships").insert({ org_id: inv.org_id, user_id: context.userId, role: inv.role, partner_account_id: inv.partner_account_id });
          await db.from("org_invites").update({ accepted_at: new Date().toISOString() }).eq("id", inv.id);
          await audit({ orgId: inv.org_id, userId: context.userId }, "convite.aceito", "membership", context.userId, { papel: inv.role });
        } else {
          const boot = process.env["BOOTSTRAP_ADMIN_EMAIL"]?.trim().toLowerCase();
          if (boot && boot === email) {
            const { data: org } = await db.from("orgs").select("id").eq("slug", "tvbancario").single();
            const { count } = await db.from("memberships").select("id", { count: "exact", head: true }).eq("org_id", org?.id ?? "").eq("role", "admin");
            if (org && (count ?? 0) === 0) {
              await db.from("memberships").insert({ org_id: org.id, user_id: context.userId, role: "admin" });
              await audit({ orgId: org.id, userId: context.userId }, "admin.bootstrap", "membership", context.userId, {});
            }
          }
        }
        actor = await loadActor(context.userId);
      }
    }
    if (!actor) return { actor: null };
    const db = await admin();
    const [{ data: org }, { data: partner }, { data: prof }] = await Promise.all([
      db.from("orgs").select("name").eq("id", actor.orgId).single(),
      actor.partnerAccountId ? db.from("partner_accounts").select("name").eq("id", actor.partnerAccountId).maybeSingle() : Promise.resolve({ data: null }),
      db.from("profiles").select("full_name").eq("id", actor.userId).maybeSingle(),
    ]);
    return { actor: { ...actor, orgName: org?.name ?? "", partnerName: partner?.name ?? null, fullName: prof?.full_name ?? null } };
  });

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ days: z.number().int().min(1).max(365).default(30) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    const db = await admin();
    const since = new Date(Date.now() - data.days * 86_400_000).toISOString();
    let q = db.from("consultation_requests").select("status, price_cents, created_at, product_name").eq("org_id", actor.orgId).gte("created_at", since).limit(5000);
    if (actor.role === "operador") q = q.eq("created_by", actor.userId);
    if (actor.role === "parceiro") q = q.eq("partner_account_id", actor.partnerAccountId ?? "00000000-0000-0000-0000-000000000000");
    const { data: rows } = await q;
    const list = rows ?? [];
    const counts = { total: list.length, concluidas: 0, processando: 0, falhas: 0, revisao: 0 };
    let volume = 0;
    const byDay = new Map<string, { dia: string; consultas: number; valor: number }>();
    const byProduct = new Map<string, number>();
    for (const r of list) {
      if (r.status === "success" || r.status === "no_records") { counts.concluidas++; volume += r.price_cents; }
      else if (r.status === "processing" || r.status === "submitted" || r.status === "reserved") counts.processando++;
      else if (r.status === "failed") counts.falhas++;
      else if (r.status === "ambiguous" || r.status === "reconciliation_required") counts.revisao++;
      const k = dayKey(r.created_at);
      const cur = byDay.get(k) ?? { dia: k, consultas: 0, valor: 0 };
      cur.consultas++;
      if (r.status === "success" || r.status === "no_records") cur.valor += r.price_cents;
      byDay.set(k, cur);
      byProduct.set(r.product_name, (byProduct.get(r.product_name) ?? 0) + 1);
    }
    let wq = db.from("wallet_accounts").select("balance_cents, reserved_cents, environment, is_fictitious, partner_account_id").eq("org_id", actor.orgId);
    if (actor.role === "parceiro") wq = wq.eq("partner_account_id", actor.partnerAccountId ?? "");
    else if (!canFinance(actor)) wq = wq.eq("id", "00000000-0000-0000-0000-000000000000");
    const { data: wallets } = await wq;
    const wallet = (wallets ?? []).reduce((a, w) => ({ saldo: a.saldo + w.balance_cents, reservado: a.reservado + w.reserved_cents }), { saldo: 0, reservado: 0 });
    return {
      counts, volume, wallet, showWallet: (wallets ?? []).length > 0,
      series: [...byDay.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
      products: [...byProduct.entries()].map(([nome, total]) => ({ nome, total })).sort((a, b) => b.total - a.total).slice(0, 6),
    };
  });
