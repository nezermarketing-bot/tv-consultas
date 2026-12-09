// Validação e normalização de CPF/CNPJ. A máscara é só apresentação: sempre validar.
export type DocumentType = "cpf" | "cnpj";

export interface ParsedDocument {
  type: DocumentType;
  canonical: string;
  masked: string;
  display: string;
}

/** Remove pontuação; mantém letras (CNPJ alfanumérico) em maiúsculas. */
export function canonicalize(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

export function isValidCpf(raw: string): boolean {
  const d = raw.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const digits = d.split("").map(Number);
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += (digits[i] ?? 0) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === digits[9] && calc(10) === digits[10];
}

const cnpjValue = (c: string) => c.charCodeAt(0) - 48;

/** Valida CNPJ numérico ou alfanumérico (12 posições alfanuméricas + 2 DVs numéricos). */
export function isValidCnpj(raw: string, allowAlphanumeric = false): boolean {
  const c = canonicalize(raw);
  if (c.length !== 14) return false;
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c)) return false;
  if (!allowAlphanumeric && /[A-Z]/.test(c)) return false;
  if (/^(\d)\1{13}$/.test(c)) return false;
  const dv = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += cnpjValue(c[i] ?? "0") * (weights[i] ?? 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

export function formatDocumentInput(raw: string, allowAlphanumeric = false): string {
  const c = canonicalize(raw).slice(0, 14);
  const hasLetters = /[A-Z]/.test(c);
  if (!hasLetters && c.length <= 11) {
    const d = c;
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
  }
  const v = allowAlphanumeric ? c : c.replace(/[A-Z]/g, "");
  return v
    .replace(/^(\w{2})(\w)/, "$1.$2")
    .replace(/^(\w{2})\.(\w{3})(\w)/, "$1.$2.$3")
    .replace(/\.(\w{3})(\w)/, ".$1/$2")
    .replace(/(\w{4})(\d{1,2})$/, "$1-$2");
}

export function maskDocument(type: DocumentType, canonical: string): string {
  if (type === "cpf") return `***.${canonical.slice(3, 6)}.${canonical.slice(6, 9)}-**`;
  return `${canonical.slice(0, 2)}.***.***/${canonical.slice(8, 12)}-**`;
}

export function parseDocument(raw: string, opts: { allowAlphanumericCnpj?: boolean } = {}): ParsedDocument | null {
  const c = canonicalize(raw);
  if (c.length === 11 && isValidCpf(c)) {
    return { type: "cpf", canonical: c, masked: maskDocument("cpf", c), display: formatDocumentInput(c) };
  }
  if (c.length === 14 && isValidCnpj(c, opts.allowAlphanumericCnpj ?? false)) {
    return { type: "cnpj", canonical: c, masked: maskDocument("cnpj", c), display: formatDocumentInput(c, true) };
  }
  return null;
}
