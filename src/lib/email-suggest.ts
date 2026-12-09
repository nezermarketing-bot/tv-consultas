export const COMMON_DOMAINS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br", "icloud.com", "uol.com.br", "bol.com.br", "terra.com.br", "live.com", "tvbancario.com.br"];

/** Sugestões após "@". Domínio customizado é sempre aceito: só sugerimos. */
export function emailSuggestions(value: string, domains = COMMON_DOMAINS): string[] {
  const at = value.indexOf("@");
  if (at < 1 || value.indexOf("@", at + 1) !== -1) return [];
  const local = value.slice(0, at);
  const partial = value.slice(at + 1).toLowerCase();
  return domains.filter((d) => d.startsWith(partial) && d !== partial).slice(0, 6).map((d) => `${local}@${d}`);
}

export const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
