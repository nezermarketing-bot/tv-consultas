import { describe, expect, it } from "vitest";
import { canAccessCustomer, canAccessRequest, canSeeProviderCost, canViewResult, type Actor } from "@/lib/authz";

const org = "o1";
const p1: Actor = { userId: "u1", orgId: org, role: "parceiro", partnerAccountId: "pa1", email: null };
const p2: Actor = { ...p1, userId: "u2", partnerAccountId: "pa2" };
const op: Actor = { userId: "u3", orgId: org, role: "operador", partnerAccountId: null, email: null };
const fin: Actor = { userId: "u4", orgId: org, role: "financeiro", partnerAccountId: null, email: null };
const req = { org_id: org, partner_account_id: "pa1", created_by: "u1" };

describe("isolamento", () => {
  it("parceiro não vê consultas nem clientes de outro parceiro", () => {
    expect(canAccessRequest(p1, req)).toBe(true);
    expect(canAccessRequest(p2, req)).toBe(false);
    expect(canAccessCustomer(p2, { org_id: org, partner_account_id: "pa1" }, true)).toBe(false);
  });
  it("outra organização nunca acessa", () => {
    expect(canAccessRequest({ ...p1, orgId: "o2" }, req)).toBe(false);
  });
  it("operador só clientes autorizados e próprias consultas", () => {
    expect(canAccessCustomer(op, { org_id: org, partner_account_id: null }, false)).toBe(false);
    expect(canAccessCustomer(op, { org_id: org, partner_account_id: null }, true)).toBe(true);
    expect(canAccessRequest(op, req)).toBe(false);
  });
  it("financeiro vê dados financeiros, não o relatório nem o custo", () => {
    expect(canAccessRequest(fin, req)).toBe(true);
    expect(canViewResult(fin, req)).toBe(false);
    expect(canSeeProviderCost(fin)).toBe(false);
  });
});
