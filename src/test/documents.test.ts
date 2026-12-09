import { describe, expect, it } from "vitest";
import { canonicalize, formatDocumentInput, isValidCnpj, isValidCpf, parseDocument } from "@/lib/documents";
import { emailSuggestions, isValidEmail } from "@/lib/email-suggest";

describe("CPF/CNPJ", () => {
  it("valida CPF pelos dígitos, não pela máscara", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
  });
  it("aceita colar e armazena formato canônico", () => {
    const d = parseDocument("  529.982.247-25 ");
    expect(d?.canonical).toBe("52998224725");
    expect(d?.masked).toBe("***.982.247-**");
    expect(formatDocumentInput("52998224725")).toBe("529.982.247-25");
  });
  it("valida CNPJ numérico", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
  });
  it("CNPJ alfanumérico só quando habilitado", () => {
    expect(canonicalize("12.abc.345/01de-35")).toBe("12ABC34501DE35");
    expect(isValidCnpj("12ABC34501DE35", true)).toBe(true);
    expect(isValidCnpj("12ABC34501DE35", false)).toBe(false);
  });
});

describe("e-mail", () => {
  it("sugere domínios após @ e aceita domínio customizado", () => {
    expect(emailSuggestions("ana@gm")).toContain("ana@gmail.com");
    expect(emailSuggestions("ana")).toEqual([]);
    expect(isValidEmail("ana@empresa-propria.com.br")).toBe(true);
  });
});
