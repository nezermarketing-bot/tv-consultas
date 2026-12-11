// Regras de autorização puras, usadas pelo servidor (e testadas). O RLS do banco repete estas regras.
export type Role = "admin" | "financeiro" | "operador" | "parceiro";
export interface Actor { userId: string; orgId: string; role: Role; partnerAccountId: string | null; email: string | null }

export const canCreateConsultation = (a: Actor) => a.role === "admin" || a.role === "operador" || a.role === "parceiro";
export const canManage = (a: Actor) => a.role === "admin";
export const canManageCatalog = (a: Actor) => a.role === "admin";
export const canSeeProviderCost = (a: Actor) => a.role === "admin";
export const canFinance = (a: Actor) => a.role === "admin" || a.role === "financeiro";
export const canReconcile = canFinance;
export const canManageCustomers = (a: Actor) => a.role === "admin" || a.role === "operador" || a.role === "parceiro";

export function canAccessRequest(a: Actor, r: { org_id: string; partner_account_id: string | null; created_by: string }): boolean {
  if (r.org_id !== a.orgId) return false;
  if (a.role === "admin" || a.role === "financeiro") return true;
  if (a.role === "operador") return r.created_by === a.userId;
  return a.partnerAccountId !== null && r.partner_account_id === a.partnerAccountId;
}

/** Financeiro não vê o conteúdo do relatório (só dados financeiros). */
export function canViewResult(a: Actor, r: { org_id: string; partner_account_id: string | null; created_by: string }): boolean {
  if (a.role === "financeiro") return false;
  return canAccessRequest(a, r);
}

export function canAccessCustomer(a: Actor, c: { org_id: string; partner_account_id: string | null }, hasActiveAuthorization: boolean): boolean {
  if (c.org_id !== a.orgId) return false;
  if (a.role === "admin") return true;
  if (a.role === "operador") return hasActiveAuthorization;
  if (a.role === "parceiro") return a.partnerAccountId !== null && c.partner_account_id === a.partnerAccountId;
  return false;
}

export function isAuthorizationActive(x: { revoked_at: string | null; expires_at: string | null }, now = new Date()): boolean {
  return x.revoked_at === null && (x.expires_at === null || new Date(x.expires_at) > now);
}
