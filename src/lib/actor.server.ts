import type { Actor, Role } from "./authz";

export async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function loadActor(userId: string): Promise<Actor | null> {
  const db = await admin();
  const {data:members,error} = await db.from("memberships").select("org_id, role, partner_account_id").eq("user_id",userId).eq("active",true).is("revoked_at",null).limit(2);
  if(error)throw new Error("Não foi possível verificar o vínculo.");
  if(!members||members.length!==1)return null;
  const data=members[0]!;
  if(data.role==="parceiro"){
    if(!data.partner_account_id)return null;
    const {data:partner,error:partnerError}=await db.from("partner_accounts").select("id").eq("id",data.partner_account_id).eq("org_id",data.org_id).eq("active",true).maybeSingle();
    if(partnerError)throw new Error("Não foi possível verificar o parceiro.");
    if(!partner)return null;
    const {verifyLocalCrmPartner}=await import("./crm-sso.server");
    if(!await verifyLocalCrmPartner(userId,data.org_id,data.partner_account_id))return null;
  }
  const { data: p } = await db.from("profiles").select("email").eq("id", userId).maybeSingle();
  return { userId, orgId: data.org_id, role: data.role as Role, partnerAccountId: data.partner_account_id, email: p?.email ?? null };
}

export async function requireActor(userId: string): Promise<Actor> {
  const a = await loadActor(userId);
  if (!a) throw new Error("Acesso não autorizado: sua conta ainda não tem vínculo ativo com uma organização.");
  return a;
}

export function requireRole(a: Actor, ok: boolean) {
  if (!ok) throw new Error("Seu papel não permite esta ação.");
}

/** Auditoria sem dados sensíveis (nunca documento completo, chave ou senha). */
export async function audit(a: Pick<Actor, "orgId" | "userId"> | null, action: string, entityType: string | null, entityId: string | null, metadata: Record<string, unknown> = {}) {
  const db = await admin();
  const {error}=await db.from("audit_events").insert({ org_id: a?.orgId ?? null, actor_id: a?.userId ?? null, action, entity_type: entityType, entity_id: entityId, metadata: metadata as never });
  if(error)throw new Error("Não foi possível confirmar o registro de auditoria.");
}

export async function getSettings(orgId: string) {
  const db = await admin();
  const { data } = await db.from("integration_settings").select("*").eq("org_id", orgId).single();
  if (!data) throw new Error("Configuração de integração ausente.");
  return data;
}
