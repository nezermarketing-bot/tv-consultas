export const TZ = "America/Sao_Paulo";
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatCents = (cents: number | null | undefined) => (cents == null ? "—" : brl.format(cents / 100));
const dt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
export const formatDateTime = (iso: string | null | undefined) => (iso ? dt.format(new Date(iso)) : "—");
const d = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
export const formatDay = (iso: string) => d.format(new Date(iso));
/** Chave yyyy-mm-dd no fuso de São Paulo. */
export function dayKey(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  return parts;
}
export const FINALIDADES = {
  analise_credito: "Análise de crédito",
  cadastro_cliente: "Cadastro de cliente",
  cobranca: "Cobrança",
  outra: "Outra",
} as const;
export type Finalidade = keyof typeof FINALIDADES;
export const ROLE_LABELS = { admin: "Administrador", financeiro: "Financeiro", operador: "Operador", parceiro: "Parceiro" } as const;
