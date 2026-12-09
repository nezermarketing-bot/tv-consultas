import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canAccessCustomer, canManage, canManageCustomers, isAuthorizationActive } from "./authz";
import { parseDocument } from "./documents";
import { isValidEmail } from "./email-suggest";
import { isSandboxFixture } from "./sandbox-fixtures";

const purpose = z.enum(["analise_credito", "cadastro_cliente", "cobranca", "outra"]);

export const listCustomers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().trim().max(80).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManageCustomers(actor));
    const db = await admin();
    let q = db.from("customer_records").select("id, org_id, partner_account_id, document_type, document_masked, name, email, is_sandbox, created_at, partner_accounts(name), customer_authorizations(id, purpose, evidence, granted_at, expires_at, revoked_at)").eq("org_id", actor.orgId);
    if (actor.role === "parceiro") q = q.eq("partner_account_id", actor.partnerAccountId ?? "");
    if (data.q) q = q.ilike("name", `%${data.q.replace(/[%,()*]/g, "")}%`);
    const { data: rows, error } = await q.order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error("Falha ao carregar clientes.");
    return (rows ?? [])
      .map((r) => {
        const auths = (r.customer_authorizations ?? []) as { id: string; purpose: string; evidence: string; granted_at: string; expires_at: string | null; revoked_at: string | null }[];
        return { ...r, partner_name: (r.partner_accounts as { name: string } | null)?.name ?? null, authorizations: auths, activePurposes: auths.filter((a) => isAuthorizationActive(a)).map((a) => a.purpose) };
      })
      .filter((r) => canAccessCustomer(actor, r, r.activePurposes.length > 0))
      .map(({ customer_authorizations: _a, partner_accounts: _p, org_id: _o, ...rest }) => rest);
  });

export const createCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    name: z.string().trim().min(2).max(120),
    document: z.string().trim().min(11).max(20),
    email: z.string().trim().max(160).optional(),
    partnerAccountId: z.string().uuid().optional(),
    purpose,
    evidence: z.string().trim().min(10, "Descreva como a autorização foi obtida.").max(500),
    expiresAt: z.string().max(10).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManageCustomers(actor));
    const doc = parseDocument(data.document, { allowAlphanumericCnpj: false });
    if (!doc) return { ok: false as const, message: "CPF/CNPJ inválido." };
    if (data.email && !isValidEmail(data.email)) return { ok: false as const, message: "E-mail inválido." };
    const settings = await getSettings(actor.orgId);
    if (settings.active_environment === "test" && !isSandboxFixture(doc.canonical)) {
      return { ok: false as const, message: "Ambiente sandbox: apenas documentos de teste documentados podem ser cadastrados. Não use dados de pessoas reais." };
    }
    const partnerId = actor.role === "parceiro" ? actor.partnerAccountId : (canManage(actor) || actor.role === "operador" ? data.partnerAccountId ?? null : null);
    const db = await admin();
    if (partnerId) {
      const { data: p } = await db.from("partner_accounts").select("id").eq("id", partnerId).eq("org_id", actor.orgId).maybeSingle();
      if (!p) return { ok: false as const, message: "Parceiro inválido." };
    }
    const { data: c, error } = await db.from("customer_records").insert({
      org_id: actor.orgId, partner_account_id: partnerId, document_type: doc.type, document_canonical: doc.canonical, document_masked: doc.masked,
      name: data.name, email: data.email || null, is_sandbox: settings.active_environment === "test", created_by: actor.userId,
    }).select("id").single();
    if (error || !c) return { ok: false as const, message: error?.code === "23505" ? "Cliente já cadastrado para este vínculo." : "Falha ao cadastrar." };
    await db.from("customer_authorizations").insert({ org_id: actor.orgId, customer_id: c.id, purpose: data.purpose, evidence: data.evidence, expires_at: data.expiresAt ? `${data.expiresAt}T23:59:59-03:00` : null, created_by: actor.userId });
    await audit(actor, "cliente.criado", "customer", c.id, { tipo: doc.type, finalidade: data.purpose });
    return { ok: true as const, id: c.id, message: "Cliente cadastrado com autorização registrada." };
  });

async function loadCustomer(userId: string, customerId: string) {
  const actor = await requireActor(userId);
  const db = await admin();
  const { data: c } = await db.from("customer_records").select("id, org_id, partner_account_id").eq("id", customerId).maybeSingle();
  if (!c) throw new Error("Cliente não encontrado.");
  const { data: auths } = await db.from("customer_authorizations").select("revoked_at, expires_at").eq("customer_id", c.id);
  if (!canAccessCustomer(actor, c, (auths ?? []).some((a) => isAuthorizationActive(a)))) throw new Error("Cliente não encontrado.");
  return { actor, db, c };
}

export const addAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ customerId: z.string().uuid(), purpose, evidence: z.string().trim().min(10).max(500), expiresAt: z.string().max(10).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, c } = await loadCustomer(context.userId, data.customerId);
    await db.from("customer_authorizations").insert({ org_id: actor.orgId, customer_id: c.id, purpose: data.purpose, evidence: data.evidence, expires_at: data.expiresAt ? `${data.expiresAt}T23:59:59-03:00` : null, created_by: actor.userId });
    await audit(actor, "autorizacao.criada", "customer", c.id, { finalidade: data.purpose });
    return { message: "Autorização registrada." };
  });

export const revokeAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ customerId: z.string().uuid(), authorizationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, c } = await loadCustomer(context.userId, data.customerId);
    await db.from("customer_authorizations").update({ revoked_at: new Date().toISOString() }).eq("id", data.authorizationId).eq("customer_id", c.id);
    await audit(actor, "autorizacao.revogada", "customer", c.id, {});
    return { message: "Autorização revogada." };
  });
