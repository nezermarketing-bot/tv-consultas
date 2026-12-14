// Contrato multi-fornecedor. Cada adapter é server-only.
import type { Situacao } from "../consultation-state";

export type Environment = "test" | "production";

export interface ProviderProduct {
  slug: string;
  nome: string;
  categoria: string | null;
  descricao: string | null;
  documentos: ("cpf" | "cnpj")[];
  precoCentavos: number;
  pedeAutorizacao: boolean;
}

export interface Tone { tom: "positivo" | "alerta" | "negativo" | "neutro" }
export interface ProviderReport {
  titular: string | null;
  veredito: { tom: Tone["tom"]; titulo: string; texto: string } | null;
  score: unknown;
  indicadores: { rotulo: string; valor: string; tom?: Tone["tom"] | undefined }[];
  tabelas: { titulo: string; colunas: string[]; linhas: unknown[][]; total?: string | number | undefined }[];
}

export interface ProviderConsultation {
  id: string;
  produto: { slug: string; nome: string } | null;
  tipoDocumento: string | null;
  documentoMascarado: string | null;
  situacao: Situacao;
  precoCentavos: number | null;
  criadoEm: string | null;
  concluidoEm: string | null;
  finalidade: string | null;
  mensagem: string | null;
  relatorio: ProviderReport | null;
  diagnostico: unknown;
  temPdf: boolean;
  teste: boolean;
}

export interface SubmitInput {
  produto: string;
  documento: string;
  finalidade: "analise_credito" | "cadastro_cliente" | "cobranca" | "outra";
  finalidadeDescricao?: string;
  autorizacao?: boolean;
  permitirRepetida: boolean;
}

export type ProviderCall<T> =
  | { ok: true; status: number; data: T; retryAfter: string | null }
  | { ok: false; status: number | null; error: string; retryAfter: string | null; network?: "timeout" | "network" | "redirect" };

export interface ProviderAdapter {
  readonly id: string;
  readonly supportsAlphanumericCnpj: boolean;
  listProducts(): Promise<ProviderCall<ProviderProduct[]>>;
  getBalance(): Promise<ProviderCall<{ saldoCentavos: number }>>;
  submit(input: SubmitInput): Promise<ProviderCall<ProviderConsultation>>;
  getConsultation(id: string): Promise<ProviderCall<ProviderConsultation>>;
  listConsultations(page: number): Promise<ProviderCall<{ consultas: ProviderConsultation[]; total: number; pagina: number; porPagina: number }>>;
  getPdf(id: string): Promise<ProviderCall<Uint8Array>>;
}
