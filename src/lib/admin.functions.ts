import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canManage, canFinance } from "./authz";
import { isValidEmail } from "./email-suggest";
import { keyStatus } from "./providers/registry.server";
import { PARTNER_HUB_BASE } from "./providers/partnerhub.server";

const roleEnum = z.enum(["admin", "financeiro", "operador", "parceiro"]);

export const listPartners = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    if (actor.role === "parceiro") return [];
    const db = await admin();
    const { data } = await db.from("partner_accounts").select("id, name, active, created_at").eq("org_id", actor.orgId).order("name");
    return data ?? [];
  });

export const createPartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ name: z.string().trim().min(2).max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    const { data: p, error } = await db.from("partner_accounts").insert({ org_id: actor.orgId, name: data.name }).select("id").single();
    if (error || !p) return { message: "Falha ao criar parceiro." };
    await db.from("wallet_accounts").insert({ org_id: actor.orgId, partner_account_id: p.id, environment: "test", is_fictitious: true });
    await audit(actor, "parceiro.criado", "partner", p.id, {});
    return { message: "Parceiro criado com carteira fictícia de teste." };
  });

export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    const [{ data: members }, { data: invites }] = await Promise.all([
      db.from("memberships").select("id, user_id, role, partner_account_id, active, revoked_at, created_at").eq("org_id", actor.orgId).order("created_at"),
      db.from("org_invites").select("id, email, role, partner_account_id, accepted_at, expires_at, created_at").eq("org_id", actor.orgId).order("created_at", { ascending: false }).limit(50),
    ]);
    const ids = (members ?? []).map((m) => m.user_id);
    const { data: profs } = ids.length ? await db.from("profiles").select("id, email, full_name").in("id", ids) : { data: [] };
    return { members: (members ?? []).map((m) => ({ ...m, email: profs?.find((p) => p.id === m.user_id)?.email ?? null, isMe: m.user_id === actor.userId })), invites: invites ?? [] };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ email: z.string().trim().max(160), role: roleEnum, partnerAccountId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    if (!isValidEmail(data.email)) return { message: "E-mail inválido." };
    if (data.role === "parceiro" && !data.partnerAccountId) return { message: "Selecione o parceiro do convite." };
    const db = await admin();
    if (data.partnerAccountId) {
      const { data: p } = await db.from("partner_accounts").select("id").eq("id", data.partnerAccountId).eq("org_id", actor.orgId).maybeSingle();
      if (!p) return { message: "Parceiro inválido." };
    }
    await db.from("org_invites").insert({ org_id: actor.orgId, email: data.email.toLowerCase(), role: data.role, partner_account_id: data.role === "parceiro" ? data.partnerAccountId ?? null : null, invited_by: actor.userId });
    await audit(actor, "convite.criado", "invite", null, { papel: data.role });
    return { message: "Convite registrado. A pessoa deve criar conta com este e-mail e confirmá-lo." };
  });

export const revokeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ membershipId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    const { data: m } = await db.from("memberships").select("user_id, org_id").eq("id", data.membershipId).maybeSingle();
    if (!m || m.org_id !== actor.orgId) return { message: "Vínculo não encontrado." };
    if (m.user_id === actor.userId) return { message: "Você não pode revogar o próprio acesso." };
    await db.from("memberships").update({ active: false, revoked_at: new Date().toISOString() }).eq("id", data.membershipId);
    await audit(actor, "vinculo.revogado", "membership", data.membershipId, {});
    return { message: "Acesso revogado." };
  });

export const getIntegrationStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor) || canFinance(actor));
    const settings = await getSettings(actor.orgId);
    return { baseUrl: PARTNER_HUB_BASE, keys: keyStatus(), canRunProductionPreflight: canManage(actor), environment: settings.active_environment, productionEnabled: settings.production_enabled, retentionDays: settings.retention_days };
  });

export const updateRetention = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ retentionDays: z.number().int().min(1).max(1825) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    await db.from("integration_settings").update({ retention_days: data.retentionDays, updated_by: actor.userId, updated_at: new Date().toISOString() }).eq("org_id", actor.orgId);
    await audit(actor, "config.retencao", "integration_settings", null, { dias: data.retentionDays });
    return { message: "Retenção atualizada." };
  });

export const purgeExpired = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    await getSettings(actor.orgId);
    const db = await admin();
    const now = new Date().toISOString();
    const { data: expired } = await db.from("consultation_results").select("request_id").eq("org_id", actor.orgId).lt("retention_until", now).limit(500);
    const ids = (expired ?? []).map((e) => e.request_id);
    if (ids.length) {
      const { data: reps } = await db.from("private_reports").select("storage_path").in("request_id", ids);
      const paths = (reps ?? []).map((r) => r.storage_path);
      if (paths.length) await db.storage.from("private-reports").remove(paths);
      await db.from("private_reports").delete().in("request_id", ids);
      await db.from("consultation_results").delete().in("request_id", ids);
    }
    await audit(actor, "retencao.descarte", "consultation_results", null, { removidos: ids.length });
    return { message: `${ids.length} resultado(s) expirado(s) descartado(s).` };
  });

export const listAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ page: z.number().int().min(1).max(1000).default(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canManage(actor));
    const db = await admin();
    const per = 50;
    const { data: rows, count } = await db.from("audit_events").select("id, actor_id, action, entity_type, entity_id, metadata, created_at", { count: "exact" }).eq("org_id", actor.orgId).order("created_at", { ascending: false }).range((data.page - 1) * per, data.page * per - 1);
    return { rows: rows ?? [], total: count ?? 0, page: data.page, perPage: per };
  });

/** Live supplier read only; admin of the designated organization. Never activates real purchases. */
export const checkProductionSupplier = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .handler(async ({context})=>{
    const actor=await requireActor(context.userId);
    requireRole(actor,canManage(actor));
    const db=await admin();
    const {data:org,error}=await db.from("orgs").select("slug").eq("id",actor.orgId).single();
    if(error||org?.slug!=="tvbancario")throw Error("Integração não autorizada.");
    const {readProductionPreflight}=await import("./partnerhub-preflight.server");
    const result=await readProductionPreflight();
    await audit(actor,"fornecedor.preflight","integration_settings",null,{ok:result.ok,environment:"production",read_only:true});
    return result;
  });
