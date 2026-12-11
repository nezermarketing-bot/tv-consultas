import { describe, expect, it } from "vitest";
import { buildChannelView, commercialStatus, compareCatalog, defaultRank, DEFAULT_PRESENTATION, isProductIcon, moveItem, moveTo, orderableIn, retailPrice, toPresentation, visibleIn, type Presentation } from "../lib/catalog-presentation";
import { canManageCatalog, type Actor } from "../lib/authz";
import { D6_MEMBERS, D6_NAME } from "../lib/five-bases";

const item = (id: string, nome: string, extra: Partial<{ active: boolean; cost_cents: number; pede_autorizacao: boolean; documentos: string[] }> = {}) => ({ id, nome, slug: id, descricao: `desc ${nome}`, categoria: "Bureau", active: true, cost_cents: 100, pede_autorizacao: false, documentos: ["cpf", "cnpj"], ...extra });
const pres = (p: Partial<Presentation> = {}): Presentation => ({ ...DEFAULT_PRESENTATION, ...p });

describe("ordenação", () => {
  it("sem ordem salva preserva a prioridade padrão da central", () => {
    const rows = [item("q", "QUOD"), item("c", "Cadin"), item("s", "SPC/Serasa"), item("d6", D6_NAME), item("z", "Zeta")].map((i) => ({ item: i, pres: pres() }));
    expect(buildChannelView(rows, "internal").map((p) => p.id)).toEqual(["d6", "s", "c", "q", "z"]);
    expect(defaultRank("Diagnóstico Nacional de Dívidas")).toBeLessThan(defaultRank("QUOD"));
  });
  it("ordem salva vence a prioridade fixa; itens novos do sync vão ao fim", () => {
    const rows = [{ item: item("d6", D6_NAME), pres: pres({ sort_order: 1 }) }, { item: item("q", "QUOD"), pres: pres({ sort_order: 0 }) }, { item: item("novo", "Serasa"), pres: pres() }];
    expect(buildChannelView(rows, "internal").map((p) => p.id)).toEqual(["q", "d6", "novo"]);
  });
  it("desempate determinístico por nome e id", () => {
    const a = { item: item("b", "Mesmo"), pres: pres({ sort_order: 3 }) }, b = { item: item("a", "Mesmo"), pres: pres({ sort_order: 3 }) };
    expect([a, b].sort(compareCatalog).map((r) => r.item.id)).toEqual(["a", "b"]);
    expect([b, a].sort(compareCatalog).map((r) => r.item.id)).toEqual(["a", "b"]);
  });
  it("subir/descer e arrastar sem perder itens", () => {
    expect(moveItem(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(["a", "b"], 0, 9)).toEqual(["a", "b"]);
  });
});

describe("visibilidade e comercialização", () => {
  it("ocultar afeta somente o canal escolhido", () => {
    const p = pres({ visible_partner: false });
    expect(visibleIn(p, "partner")).toBe(false);
    expect(visibleIn(p, "internal")).toBe(true);
    expect(orderableIn(p, true, "retail")).toBe(true);
  });
  it("desativar bloqueia todos os canais; varejo esconde, interno mostra indisponível", () => {
    const p = pres({ sales_enabled: false });
    for (const ch of ["internal", "partner", "retail"] as const) expect(orderableIn(p, true, ch)).toBe(false);
    const rows = [{ item: item("q", "QUOD"), pres: p }];
    expect(buildChannelView(rows, "internal")[0]?.orderable).toBe(false);
    expect(buildChannelView(rows, "retail")).toHaveLength(0);
    expect(commercialStatus(p)).toBe("desativado");
  });
  it("arquivar e excluir ocultam e bloqueiam em todos os canais", () => {
    for (const p of [pres({ archived_at: "2026-12-11" }), pres({ deleted_at: "2026-12-11", archived_at: "2026-12-11", sales_enabled: false })])
      for (const ch of ["internal", "partner", "retail"] as const) { expect(visibleIn(p, ch)).toBe(false); expect(orderableIn(p, true, ch)).toBe(false); }
  });
  it("produto inativo no fornecedor nunca é vendável", () => {
    expect(orderableIn(pres(), false, "internal")).toBe(false);
  });
  it("padrão sem personalização mantém o catálogo atual", () => {
    expect(toPresentation(null)).toEqual(DEFAULT_PRESENTATION);
    expect(orderableIn(toPresentation(undefined), true, "partner")).toBe(true);
  });
  it("ícone fora da allowlist é descartado", () => {
    expect(isProductIcon("gauge")).toBe(true);
    expect(toPresentation({ icon: "<script>" }).icon).toBeNull();
  });
});

describe("apresentação não altera dados técnicos", () => {
  it("nome comercial só na camada comercial; o item técnico continua canônico", () => {
    const tech = item("d6", D6_NAME);
    const [view] = buildChannelView([{ item: tech, pres: pres({ display_name: "Diagnóstico Premium", description: "Nova", category: "Destaques", featured: true, icon: "sparkles" }) }], "retail");
    expect(view?.nome).toBe("Diagnóstico Premium");
    expect(view?.featured).toBe(true);
    expect(tech.nome).toBe(D6_NAME);
  });
  it("ocultar uma base avulsa não muda a composição do D6", () => {
    const rows = D6_MEMBERS.map((m) => ({ item: item(m.slug, m.name), pres: pres({ visible_internal: false, sales_enabled: false }) }));
    expect(buildChannelView(rows, "internal")).toHaveLength(0);
    expect(D6_MEMBERS).toHaveLength(5);
    expect(D6_MEMBERS.map((m) => String(m.slug))).toContain("cadin");
  });
});

describe("preço de varejo", () => {
  const prices = [{ catalog_id: "q", price_cents: 900, enabled: true }, { catalog_id: "low", price_cents: 50, enabled: true }, { catalog_id: "off", price_cents: 900, enabled: false }];
  it("usa somente preço habilitado, ≥ custo, CPF e sem autorização", () => {
    expect(retailPrice(item("q", "QUOD"), prices)).toBe(900);
    expect(retailPrice(item("low", "X"), prices)).toBeNull();
    expect(retailPrice(item("off", "X"), prices)).toBeNull();
    expect(retailPrice(item("q", "QUOD", { pede_autorizacao: true }), prices)).toBeNull();
    expect(retailPrice(item("q", "QUOD", { documentos: ["cnpj"] }), prices)).toBeNull();
  });
});

describe("papéis", () => {
  const a = (role: Actor["role"]): Actor => ({ userId: "u", orgId: "o", role, partnerAccountId: role === "parceiro" ? "p" : null, email: null });
  it("somente admin gerencia o catálogo", () => {
    expect(canManageCatalog(a("admin"))).toBe(true);
    for (const r of ["financeiro", "operador", "parceiro"] as const) expect(canManageCatalog(a(r))).toBe(false);
  });
});
