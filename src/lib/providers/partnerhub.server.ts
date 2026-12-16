// Adapter Partner Hub — SERVER ONLY. Nunca importar em componentes.
// A chave nunca é logada, retornada ou enviada a URLs que não sejam o base fixo.
import { z } from "zod";
import {parseCreatedRecharge,parseRechargeStatus} from "./partnerhub-recharge";
import {rechargeAmount,rechargeId,type RechargeResult} from "../partnerhub-recharge-contract";
import type { Environment, ProviderAdapter, ProviderCall, ProviderConsultation, ProviderProduct, SubmitInput } from "./types";

export const PARTNER_HUB_BASE = "https://partnerhubsolucoes.com.br/api/v1";
export const PARTNER_HUB_TIMEOUT_MS = 42_000;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export class ProviderConfigError extends Error {
  constructor(public code: "missing_key" | "invalid_key" | "production_disabled", message: string) {
    super(message);
  }
}

/** Lê a chave do ambiente. Produção sempre bloqueada nesta versão. */
export function resolveApiKey(env: Environment, source: Record<string, string | undefined> = process.env): string {
  if (env === "production") throw new ProviderConfigError("production_disabled", "Ambiente de produção desabilitado.");
  const key = source["PARTNER_HUB_TEST_API_KEY"];
  if (!key) throw new ProviderConfigError("missing_key", "Chave de teste do Partner Hub não configurada.");
  if (!key.startsWith("phk_teste_")) throw new ProviderConfigError("invalid_key", "A chave configurada não é uma chave de teste (phk_teste_).");
  return key;
}

export function buildUrl(path: "/produtos" | "/saldo" | "/consultas" | { consulta: string; pdf?: boolean } | { pagina: number } | "/recargas" | { recarga: number }): string {
  if (typeof path === "string") return PARTNER_HUB_BASE + path;
  if ("recarga" in path) return PARTNER_HUB_BASE+"/recargas/"+rechargeId.parse(path.recarga);
  if ("pagina" in path) {
    const p = Math.max(1, Math.min(10_000, Math.trunc(path.pagina)));
    return `${PARTNER_HUB_BASE}/consultas?pagina=${p}`;
  }
  if (!ID_RE.test(path.consulta)) throw new Error("ID de consulta inválido");
  return `${PARTNER_HUB_BASE}/consultas/${encodeURIComponent(path.consulta)}${path.pdf ? "/pdf" : ""}`;
}

const tone = z.enum(["positivo", "alerta", "negativo", "neutro"]).catch("neutro");
const consultaSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  produto: z.object({ slug: z.string(), nome: z.string() }).nullish(),
  tipoDocumento: z.string().nullish(),
  documentoMascarado: z.string().nullish(),
  situacao: z.enum(["processando", "concluida", "nada_consta", "falhou"]),
  precoCentavos: z.number().int().nullish(),
  criadoEm: z.string().nullish(),
  concluidoEm: z.string().nullish(),
  finalidade: z.string().nullish(),
  mensagem: z.string().nullish(),
  relatorio: z.object({
    titular: z.string().nullish(),
    veredito: z.object({ tom: tone, titulo: z.string(), texto: z.string() }).nullish(),
    score: z.unknown().optional(),
    indicadores: z.array(z.object({ rotulo: z.string(), valor: z.union([z.string(), z.number()]).transform(String), tom: tone.optional() })).catch([]).default([]),
    tabelas: z.array(z.object({ titulo: z.string(), colunas: z.array(z.string()), linhas: z.array(z.array(z.unknown())), total: z.union([z.string(), z.number()]).optional() })).catch([]).default([]),
  }).nullish(),
  diagnostico: z.unknown().optional(),
  pdf: z.string().nullish(),
  teste: z.boolean().default(false),
});

function toConsultation(raw: unknown, expectedTest: boolean, httpStatus?: number): ProviderConsultation {
  // 202 documented form: {id, situacao:"processando", consulta: URL}.
  // The URL is never fetched; the polling endpoint is rebuilt from the protocol.
  const envelope = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  const nested = envelope?.["consulta"];
  const body = nested && typeof nested === "object" && !Array.isArray(nested)
    ? { ...(nested as Record<string, unknown>), id: envelope?.["id"], situacao: envelope?.["situacao"], ...(envelope?.["teste"] !== undefined ? {teste:envelope["teste"]} : {}) }
    : raw;
  if (!expectedTest && httpStatus !== 202 && (!body || typeof body !== "object" || !("teste" in body) || body.teste !== false)) throw new Error("Ambiente comercial não confirmado");
  const c = consultaSchema.parse(httpStatus === 202 && body && typeof body === "object" && !("teste" in body)
    ? { ...body, teste: expectedTest } : body);
  if (!ID_RE.test(c.id) || c.teste !== expectedTest || (httpStatus === 202 && c.situacao !== "processando") || (httpStatus === 201 && c.situacao === "processando"))
    throw new Error("Protocolo, ambiente ou estado divergente");
  // "dados" (retorno bruto) é descartado deliberadamente (minimização).
  return {
    id: c.id,
    produto: c.produto ?? null,
    tipoDocumento: c.tipoDocumento ?? null,
    documentoMascarado: c.documentoMascarado ?? null,
    situacao: c.situacao,
    precoCentavos: c.precoCentavos ?? null,
    criadoEm: c.criadoEm ?? null,
    concluidoEm: c.concluidoEm ?? null,
    finalidade: c.finalidade ?? null,
    mensagem: c.mensagem ?? null,
    relatorio: c.relatorio
      ? { titular: c.relatorio.titular ?? null, veredito: c.relatorio.veredito ?? null, score: c.relatorio.score ?? null, indicadores: c.relatorio.indicadores, tabelas: c.relatorio.tabelas }
      : null,
    diagnostico: c.diagnostico ?? null,
    temPdf: Boolean(c.pdf), // o link em si é ignorado: nunca enviamos o Bearer para URLs da resposta
    teste: c.teste,
  };
}

const productsSchema = z.object({
  produtos: z.array(z.object({
    slug: z.string().regex(/^[a-z0-9-]{1,64}$/),
    nome: z.string(),
    categoria: z.string().nullish(),
    descricao: z.string().nullish(),
    documentos: z.array(z.enum(["cpf", "cnpj"])),
    precoCentavos: z.number().int().nonnegative(),
    pedeAutorizacao: z.boolean().default(false),
  })),
});

export interface AdapterDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

export function createPartnerHubAdapter(apiKey: string, deps: AdapterDeps = {}): ProviderAdapter & {createRecharge(amount:number):Promise<ProviderCall<RechargeResult>>;getRecharge(id:number,amount:number):Promise<ProviderCall<RechargeResult>>} {
  const expectedTest = apiKey.startsWith("phk_teste_");
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = deps.timeoutMs ?? PARTNER_HUB_TIMEOUT_MS;

  async function raw(url: string, init: RequestInit & { accept: string }): Promise<{ status: number | null; res?: Response; network?: "timeout" | "network" | "redirect" }> {
    if (!url.startsWith(PARTNER_HUB_BASE + "/")) throw new Error("URL fora do base permitido");
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(url, {
        ...init,
        redirect: "manual",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${apiKey}`, Accept: init.accept, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      });
      if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) return { status: null, network: "redirect" };
      return { status: res.status, res };
    } catch (e) {
      const aborted = e instanceof Error && e.name === "AbortError";
      return { status: null, network: aborted ? "timeout" : "network" };
    } finally {
      clearTimeout(t);
    }
  }

  async function readError(res: Response): Promise<string> {
    try {
      const j = (await res.json()) as { erro?: unknown };
      if (typeof j.erro === "string") return j.erro.slice(0, 300);
    } catch { /* 502/503/504 podem não ser JSON */ }
    return `Erro do fornecedor (HTTP ${res.status})`;
  }

  async function json<T>(url: string, init: RequestInit, parse: (j: unknown, status: number) => T, retries: number): Promise<ProviderCall<T>> {
    let attempt = 0;
    for (;;) {
      const r = await raw(url, { ...init, accept: "application/json" });
      const retryAfter = r.res?.headers.get("Retry-After") ?? null;
      const retryable = r.status === null ? r.network !== "redirect" : r.status === 429 || r.status >= 500;
      if (retryable && attempt < retries) {
        attempt++;
        const ra = Number(retryAfter);
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 10) * 1000 : 500 * 2 ** attempt);
        continue;
      }
      if (!r.res) return { ok: false, status: null, error: r.network === "timeout" ? "Tempo esgotado ao falar com o fornecedor" : r.network === "redirect" ? "Redirecionamento bloqueado" : "Falha de rede", retryAfter: null, ...(r.network ? { network: r.network } : {}) };
      if (r.res.status >= 200 && r.res.status < 300) {
        try {
          return { ok: true, status: r.res.status, data: parse(await r.res.json(), r.res.status), retryAfter };
        } catch (e) {
          if(url.includes("/recargas"))console.warn("[TV Pix] Resposta não validada",r.res.status,e instanceof z.ZodError?e.issues.map(i=>i.path.map(String).join(".")).slice(0,12):"contrato");
          return { ok: false, status: r.res.status, error: "Resposta do fornecedor em formato inesperado", retryAfter };
        }
      }
      return { ok: false, status: r.res.status, error: await readError(r.res), retryAfter };
    }
  }

  return {
    id: "partnerhub",
    supportsAlphanumericCnpj: false,
    listProducts: () => json(buildUrl("/produtos"), { method: "GET" }, (j) => productsSchema.parse(j).produtos.map<ProviderProduct>((p) => ({ ...p, categoria: p.categoria ?? null, descricao: p.descricao ?? null })), 2),
    getBalance: () => json(buildUrl("/saldo"), { method: "GET" }, (j) => z.object({ saldoCentavos: z.number().int() }).parse(j), 2),
    // Recharge is confined to the confirmed commercial key and API balance.
    createRecharge: (amount:number) => {
      if(expectedTest)throw Error("Recarga comercial exige chave de produção.");
      const valorCentavos=rechargeAmount.parse(amount);
      return json(buildUrl("/recargas"),{method:"POST",body:JSON.stringify({valorCentavos})},(j,status)=>parseCreatedRecharge(j,status,valorCentavos),0);
    },
    getRecharge: (id:number,amount:number) => {
      if(expectedTest)throw Error("Recarga comercial exige chave de produção.");
      const recarga=rechargeId.parse(id),valorCentavos=rechargeAmount.parse(amount);
      return json(buildUrl({recarga}),{method:"GET"},(j,status)=>parseRechargeStatus(j,status,recarga,valorCentavos),0);
    },
    // POST: zero retries automáticos (API sem idempotency key).
    submit: (input: SubmitInput) => json(buildUrl("/consultas"), { method: "POST", body: JSON.stringify(input) }, (j, status) => {
      const c = toConsultation(j, expectedTest, status);
      const document = input.documento.replace(/[^0-9]/g, "");
      const mask = c.documentoMascarado?.replace(/[.\-/\s]/g, "");
      if ((c.produto && c.produto.slug !== input.produto) ||
          (c.finalidade && c.finalidade !== input.finalidade) ||
          (mask && (mask.length !== document.length || [...mask].some((digit, i) => digit !== "*" && digit !== document[i]))))
        throw new Error("Retorno incompatível com a solicitação");
      return c;
    }, 0),
    getConsultation: (id: string) => json(buildUrl({ consulta: id }), { method: "GET" }, (j) => {
      const c = toConsultation(j, expectedTest);
      if (c.id !== id) throw new Error("Protocolo divergente");
      return c;
    }, 2),
    listConsultations: (page: number) => json(buildUrl({ pagina: page }), { method: "GET" }, (j) => {
      const p = z.object({ consultas: z.array(z.unknown()), total: z.number(), pagina: z.number(), porPagina: z.number() }).parse(j);
      return { ...p, consultas: p.consultas.map(j => toConsultation(j && typeof j === "object" && !("teste" in j) ? { ...j, teste: expectedTest } : j, expectedTest)) };
    }, 2),
    async getPdf(id: string): Promise<ProviderCall<Uint8Array>> {
      let attempt = 0;
      for (;;) {
        const r = await raw(buildUrl({ consulta: id, pdf: true }), { method: "GET", accept: "application/pdf" });
        if ((r.status === null && r.network !== "redirect") || (r.status !== null && r.status >= 500)) {
          if (attempt < 2) { attempt++; await sleep(500 * 2 ** attempt); continue; }
        }
        if (!r.res) return { ok: false, status: null, error: "Falha ao baixar PDF", retryAfter: null, ...(r.network ? { network: r.network } : {}) };
        if (r.res.status !== 200) return { ok: false, status: r.res.status, error: r.res.status === 409 ? "PDF ainda não disponível" : await readError(r.res), retryAfter: null };
        const ct = r.res.headers.get("Content-Type") ?? "";
        if (!ct.toLowerCase().startsWith("application/pdf")) return { ok: false, status: 200, error: "Tipo de arquivo inválido", retryAfter: null };
        const len = Number(r.res.headers.get("Content-Length") ?? "0");
        if (len > MAX_PDF_BYTES) return { ok: false, status: 200, error: "PDF excede o tamanho máximo", retryAfter: null };
        const bytes = new Uint8Array(await r.res.arrayBuffer());
        if (bytes.byteLength > MAX_PDF_BYTES) return { ok: false, status: 200, error: "PDF excede o tamanho máximo", retryAfter: null };
        if (!isPdfMagic(bytes)) return { ok: false, status: 200, error: "Arquivo não é um PDF válido", retryAfter: null };
        return { ok: true, status: 200, data: bytes, retryAfter: null };
      }
    },
  };
}

export function isPdfMagic(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d; // %PDF-
}
