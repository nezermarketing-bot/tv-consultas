import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseDocument } from "../lib/documents";
import { SANDBOX_FIXTURES, isSandboxFixture } from "../lib/sandbox-fixtures";
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
describe("Central direta de consultas", () => {
  it("aceita fixtures válidas sem cadastro prévio, não habilita documentos reais", () => {
    for (const f of SANDBOX_FIXTURES) {
      expect(parseDocument(f.canonical)?.canonical).toBe(f.canonical);
      expect(isSandboxFixture(f.canonical)).toBe(true);
    }
    expect(isSandboxFixture("00000000000")).toBe(false);
    const ui = read("../routes/_authenticated/consultas/nova.tsx");
    expect(ui).not.toContain("listCustomers");
    expect(ui).toContain("DocumentInput");
    expect(ui).toContain("expectedPriceCents");
    const server = read("../lib/consultas.functions.ts");
    expect(server).toContain('env !== "test"');
    expect(server).toContain("!isSandboxFixture(doc.canonical)");
    expect(server).toContain("cust.partner_account_id !== scope");
    expect(server).toContain("authorization_id: authId");
    expect(server).toContain("wallet_reserve");
  });
  it("mantém preço personalizado e checagem de organização", () => {
    const ui = read("../routes/_authenticated/catalogo.tsx");
    const server = read("../lib/catalogo.functions.ts");
    expect(ui).toContain("p.partnerPrices.find");
    expect(server).toContain('eq("org_id",actor.orgId).eq("active",true)');
    expect(server).toContain("if (result.error)");
  });
});
