import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isBundle } from "./five-bases";
import { parseDocument } from "./documents";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { admin, audit, getSettings, requireActor, requireRole } from "./actor.server";
import { canAccessRequest, canCreateConsultation, canReconcile, canViewResult, isAuthorizationActive } from "./authz";
import { applyProviderConsultation, executeSubmission, findReconCandidates } from "./consultation-engine";
import { createDbStore } from "./consultation-store.server";
import { isSandboxFixture } from "./sandbox-fixtures";
import { getAdapter } from "./providers/registry.server";
import { ProviderConfigError } from "./providers/partnerhub.server";
import type { ConsultationStatus } from "./consultation-state";
import type { Json } from "@/integrations/supabase/types";

const ACTIVE: ConsultationStatus[] = ["draft", "reserved", "submitted", "processing", "ambiguous", "reconciliation_required"];

const createSchema = z.object({
  idempotencyKey: z.string().uuid(),
  customerId: z.string().uuid().optional(),
  document: z.string().max(20).optional(),
  expectedPriceCents: z.number().int().nonnegative().optional(),
  productSlug: z.string().regex(/^[a-z0-9-]{1,64}$/),
  finalidade: z.enum(["analise_credito", "cadastro_cliente", "cobranca", "outra"]),
  finalidadeDescricao: z.string().trim().max(200).optional(),
  autorizacaoConfirmada: z.boolean(),
  confirmCharge: z.literal(true),
  confirmReconsulta: z.boolean().optional(),
}).refine((d) => Boolean(d.customerId) !== Boolean(d.document), { message: "Informe um cliente ou documento." }).refine((d) => !d.document || d.expectedPriceCents !== undefined, { message: "Confirme o preço da consulta." }).refine((d) => d.finalidade !== "outra" || (d.finalidadeDescricao ?? "").length > 0, { message: "Descreva a finalidade (máx. 200 caracteres)." });

export type CreateResult =
  | { kind: "done"; id: string; status: ConsultationStatus; message: string }
  | { kind: "needs_reconsulta_confirm"; message: string }
  | { kind: "error"; message: string };

export const createConsultation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }): Promise<CreateResult> => {
    const actor = await requireActor(context.userId);
    requireRole(actor, canCreateConsultation(actor));
    const db = await admin();
    const settings = await getSettings(actor.orgId);
    const env = settings.active_environment;
    if (env !== "test" || settings.production_enabled) return { kind: "error", message: "Produção desabilitada nesta versão." };

    // Idempotência: dupla confirmação/clique devolve a mesma solicitação.
    const { data: existing } = await db.from("consultation_requests").select("id, status, created_by").eq("org_id", actor.orgId).eq("idempotency_key", data.idempotencyKey).maybeSingle();
    if (existing) {
      if (existing.created_by !== actor.userId) return { kind: "error", message: "Solicitação inválida." };
      return { kind: "done", id: existing.id, status: existing.status as ConsultationStatus, message: "Solicitação já registrada (nenhuma nova cobrança)." };
    }

    // Consulta direta limitada a fixtures no sandbox: não cria consentimento fictício.
    const doc = data.document ? parseDocument(data.document, { allowAlphanumericCnpj: false }) : null;
    if (data.document && (!doc || !isSandboxFixture(doc.canonical))) return { kind: "error", message: "Informe um documento válido de teste. Não use documentos de clientes reais no sandbox." };
    if (actor.role === "parceiro" && !actor.partnerAccountId) return { kind: "error", message: "Vínculo de parceiro indisponível." };
    const scope = actor.role === "parceiro" ? actor.partnerAccountId : null;
    const fields = "id, org_id, partner_account_id, document_type, document_canonical, document_masked, is_sandbox" as const;
    let cust = data.customerId ? (await db.from("customer_records").select(fields).eq("id", data.customerId).maybeSingle()).data : null;
    if (data.customerId && (!cust || cust.org_id !== actor.orgId || (actor.role === "parceiro" && cust.partner_account_id !== scope))) return { kind: "error", message: "Cliente não encontrado." };
    if (doc) {
      // Busca exclusivamente no vínculo do ator; não reutiliza cadastros de outros parceiros.
      const base = db.from("customer_records").select(fields).eq("org_id", actor.orgId).eq("document_canonical", doc.canonical).eq("is_sandbox", true);
      const lookup = await (scope ? base.eq("partner_account_id", scope) : base.is("partner_account_id", null)).order("created_at").limit(1).maybeSingle();
      if (lookup.error) throw new Error("Falha ao localizar documento.");
      cust = lookup.data;
      if (!cust) {
        // UUID determinístico para a criação concorrente do mesmo vínculo em sandbox.
        const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([actor.orgId, scope, doc.canonical, "sandbox-direct-v1"]))));
        bytes[6] = (bytes[6]! & 15) | 80;
        bytes[8] = (bytes[8]! & 63) | 128;
        const hex = Array.from(bytes.slice(0,16), x => x.toString(16).padStart(2,"0")).join("");
        const id = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
        const ins = await db.from("customer_records").insert({id, org_id: actor.orgId, partner_account_id: scope, document_type: doc.type, document_canonical: doc.canonical, document_masked: doc.masked, name: "Documento de teste " + doc.masked, is_sandbox: true, created_by: actor.userId}).select(fields).single();
        if (ins.error && ins.error.code !== "23505") throw new Error("Falha ao registrar documento de teste.");
        if (ins.data) cust = ins.data;
        else {
          const retry = db.from("customer_records").select(fields).eq("org_id", actor.orgId).eq("document_canonical",doc.canonical).eq("is_sandbox",true);
          cust = (await (scope ? retry.eq("partner_account_id",scope) : retry.is("partner_account_id",null)).order("created_at").limit(1).maybeSingle()).data;
        }
      }
    }
    if (!cust || cust.org_id !== actor.orgId || (doc && cust.partner_account_id !== scope)) return { kind: "error", message: "Documento não encontrado." };
    let authId: string | null = null;
    if (!doc) {
      const { data: auths } = await db.from("customer_authorizations").select("id, purpose, revoked_at, expires_at").eq("customer_id", cust.id).eq("org_id", actor.orgId);
      const auth = (auths ?? []).find((a) => a.purpose === data.finalidade && isAuthorizationActive(a));
      if (!auth) return { kind: "error", message: "Não há autorização ativa deste cliente para a finalidade escolhida." };
      authId = auth.id;
    }

    const { data: prod } = await db.from("provider_catalog").select("id, slug, nome, documentos, pede_autorizacao, cost_cents, active").eq("provider", isBundle(data.productSlug)?"tv-composite":"partnerhub").eq("environment", env).eq("slug", data.productSlug).maybeSingle();
    if (!prod || !prod.active) return { kind: "error", message: "Produto indisponível. Sincronize o catálogo." };
    if (!prod.documentos.includes(cust.document_type)) return { kind: "error", message: "Produto não aceita este tipo de documento." };
    if (prod.pede_autorizacao && !data.autorizacaoConfirmada) return { kind: "error", message: "Este produto exige confirmação de autorização do titular." };
    // Commercial layer: hidden in this channel, disabled, archived or deleted blocks new requests (slug/API bypass included).
    const { isOrderable } = await import("./catalog-presentation.server");
    if (!(await isOrderable(actor.orgId, prod.id, prod.active, cust.partner_account_id ? "partner" : "internal"))) return { kind: "error", message: "Produto indisponível neste canal." };

    const { data: prices } = await db.from("product_prices").select("partner_account_id, sale_price_cents").eq("org_id", actor.orgId).eq("catalog_id", prod.id);
    const price = (prices ?? []).find((p) => p.partner_account_id !== null && p.partner_account_id === cust.partner_account_id) ?? (prices ?? []).find((p) => p.partner_account_id === null);
    if (!price) return { kind: "error", message: "Preço de venda ainda não configurado pelo administrador para este produto." };
    if(price.sale_price_cents<prod.cost_cents)return {kind:"error",message:"Preço em revisão. Tente novamente após atualização da tabela."};
    if (data.expectedPriceCents !== undefined && price.sale_price_cents !== data.expectedPriceCents) return { kind: "error", message: "O preço mudou. Atualize a central e confirme o novo valor." };

    if (env === "test" && (!cust.is_sandbox || !isSandboxFixture(cust.document_canonical))) {
      return { kind: "error", message: "No sandbox só é permitido consultar os documentos de teste documentados." };
    }

    try { getAdapter("partnerhub", env); } catch (e) {
      if (e instanceof ProviderConfigError) return { kind: "error", message: e.message };
      throw e;
    }

    const { data: active } = await db.from("consultation_requests").select("id").eq("customer_id", cust.id).eq("product_slug", prod.slug).in("status", ACTIVE).limit(1);
    if (active && active.length > 0) return { kind: "error", message: "Já existe uma consulta em andamento para este cliente e produto." };

    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: recent } = await db.from("consultation_requests").select("id").eq("customer_id", cust.id).eq("product_slug", prod.slug).in("status", ["success", "no_records"]).gte("created_at", since).order("created_at", { ascending: false }).limit(1);
    const prior = recent?.[0];
    if (prior && !data.confirmReconsulta) return { kind: "needs_reconsulta_confirm", message: "Este cliente já foi consultado neste produto nas últimas 24h. Uma nova consulta será cobrada novamente." };

    const { data: wallets } = await db.from("wallet_accounts").select("id, partner_account_id").eq("org_id", actor.orgId).eq("environment", env);
    const wallet = (wallets ?? []).find((w) => w.partner_account_id === cust.partner_account_id) ?? (cust.partner_account_id ? undefined : (wallets ?? []).find((w) => w.partner_account_id === null));
    if (!wallet) return { kind: "error", message: "Carteira de teste não encontrada para este parceiro." };

    // Persistir intenção ANTES do POST.
    const { data: req, error: insErr } = await db.from("consultation_requests").insert({
      org_id: actor.orgId, partner_account_id: cust.partner_account_id, customer_id: cust.id, authorization_id: authId, catalog_id: prod.id, wallet_id: wallet.id,
      environment: env, product_slug: prod.slug, product_name: prod.nome, idempotency_key: data.idempotencyKey, finalidade: data.finalidade,
      finalidade_descricao: data.finalidade === "outra" ? (data.finalidadeDescricao ?? null) : null, autorizacao_enviada: prod.pede_autorizacao,
      document_type: cust.document_type, document_masked: cust.document_masked, price_cents: price.sale_price_cents, cost_cents: prod.cost_cents,
      reconsulta_of: prior?.id ?? null, created_by: actor.userId,
    }).select("id").single();
    if (insErr || !req) {
      if (insErr?.code === "23505") return { kind: "error", message: "Solicitação duplicada." };
      if (insErr?.message?.includes("produto indisponível neste canal")) return { kind: "error", message: "Produto indisponível neste canal." };
      throw new Error("Falha ao registrar a solicitação.");
    }
    await audit(actor, "consulta.criada", "consultation_request", req.id, { produto: prod.slug, finalidade: data.finalidade, ambiente: env, reconsulta: Boolean(prior), consulta_direta: Boolean(doc), autorizacao_teste_confirmada: data.autorizacaoConfirmada });

    const { data: rsv, error: rsvErr } = await db.rpc("wallet_reserve", { _request_id: req.id, _actor: actor.userId });
    const rsvObj = rsv as { ok?: boolean; erro?: string } | null;
    if(rsvErr || !rsvObj) return {kind:"done",id:req.id,status:"draft",message:"Reserva não confirmada. Consulte o histórico antes de repetir; nenhum envio foi iniciado."};
    if(!rsvObj.ok){
      const message=rsvObj.erro==="carteira_suspensa"?"Carteira suspensa para revisão financeira.":"Saldo insuficiente na carteira de teste.";
      const {error}=await db.from("consultation_requests").update({status:"failed",provider_message:message,completed_at:new Date().toISOString()}).eq("id",req.id).eq("status","draft");
      if(error)throw new Error("Reserva recusada; consulte o histórico.");
      return {kind:"error",message};
    }

    if(isBundle(prod.slug)){
      const {advanceBundle}=await import("./five-bases.server");
      const result=await advanceBundle({id:req.id,org_id:actor.orgId,customer_id:cust.id,product_slug:prod.slug,environment:env,status:"reserved",document_masked:cust.document_masked,finalidade:data.finalidade,finalidade_descricao:data.finalidadeDescricao??null,autorizacao_enviada:prod.pede_autorizacao,reconsulta_of:prior?.id??null,created_by:actor.userId},actor.userId,settings.retention_days);
      return {kind:"done",id:req.id,...result};
    }
    const adapter = getAdapter("partnerhub", env);
    const store = createDbStore(actor.userId, settings.retention_days);
    const result = await executeSubmission(adapter, store, req.id, {
      produto: prod.slug, documento: cust.document_canonical, finalidade: data.finalidade,
      ...(data.finalidade === "outra" && data.finalidadeDescricao ? { finalidadeDescricao: data.finalidadeDescricao } : {}),
      ...(prod.pede_autorizacao ? { autorizacao: true } : {}),
      permitirRepetida: Boolean(prior && data.confirmReconsulta),
    });
    await audit(actor, "consulta.enviada", "consultation_request", req.id, { status: result.status });
    return { kind: "done", id: req.id, status: result.status, message: result.message };
  });

async function loadRequestFor(userId: string, id: string) {
  const actor = await requireActor(userId);
  const db = await admin();
  const { data: r } = await db.from("consultation_requests").select("*").eq("id", id).maybeSingle();
  if (!r || !canAccessRequest(actor, r)) throw new Error("Consulta não encontrada.");
  return { actor, db, r };
}

export const refreshStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    const status = r.status as ConsultationStatus;
    if(isBundle(r.product_slug)){const {advanceBundle}=await import("./five-bases.server");const settings=await getSettings(actor.orgId);return advanceBundle(r,actor.userId,settings.retention_days);}
    if (!["processing", "ambiguous", "reconciliation_required"].includes(status) || !r.provider_protocol) {
      return { status, message: r.provider_protocol ? "Sem atualização necessária." : "Sem protocolo do fornecedor: aguarda conciliação." };
    }
    const settings = await getSettings(actor.orgId);
    let adapter;
    try { adapter = getAdapter(r.provider, r.environment); } catch (e) { return { status, message: e instanceof Error ? e.message : "Erro" }; }
    const res = await adapter.getConsultation(r.provider_protocol);
    await db.from("consultation_requests").update({ last_polled_at: new Date().toISOString() }).eq("id", r.id);
    if (!res.ok) return { status, message: "Não foi possível atualizar agora. Tente novamente." };
    if(res.data.id!==r.provider_protocol||res.data.teste!==(r.environment==="test")||(res.data.produto&&res.data.produto.slug!==r.product_slug)) return {status,message:"Retorno divergente; revisão necessária."};
    const store = createDbStore(actor.userId, settings.retention_days);
    let next = await applyProviderConsultation(store, r.id, res.data, res.status);
    if (next === "processing" && r.poll_deadline && new Date(r.poll_deadline) < new Date() && status === "processing") {
      await store.setStatus(r.id, "reconciliation_required", { message: "Processamento além de 5 minutos: revisão humana." });
      await store.openReconciliation(r.id, "Processamento excedeu 5 minutos");
      next = "reconciliation_required";
    }
    return { status: next, message: "Status atualizado." };
  });

export const getConsultation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    const { cost_cents: _c, http_status: _h, provider: _provider, provider_message: _providerMessage, ...safeFields } = r;
    const safe={...safeFields,provider_message:r.provider_message?actor.role==="admin"||actor.role==="financeiro"?r.provider_message:"Consulte a situação e o histórico da solicitação.":null,provider:actor.role==="admin"||actor.role==="financeiro"?_provider:""};
    const [{ data: cust }, { data: rc }, { data: rep }] = await Promise.all([
      db.from("customer_records").select("name").eq("id", r.customer_id).maybeSingle(),
      db.from("reconciliation_cases").select("id, reason, status, resolution, candidate_protocols, created_at").eq("request_id", r.id).order("created_at", { ascending: false }),
      db.from("private_reports").select("id").eq("request_id", r.id).maybeSingle(),
    ]);
    let result = null;
    if (canViewResult(actor, r)) {
      const { data: res } = await db.from("consultation_results").select("titular, veredito, score, indicadores, tabelas, diagnostico, teste, retention_until").eq("request_id", r.id).maybeSingle();
      result = res && (!res.retention_until || Date.parse(res.retention_until)>Date.now()) ? res : null;
      if (result) await audit(actor, "resultado.visualizado", "consultation_request", r.id, {});
    }
    const bundle=isBundle(r.product_slug)?await (await import("./five-bases.server")).getBundleProgress(r.id,r.product_slug):null;
    return {
      bundle,
      request: { ...safe, cost_cents: actor.role === "admin" ? r.cost_cents : null },
      customerName: cust?.name ?? null,
      result: result as null | { titular: string | null; veredito: { tom: string; titulo: string; texto: string } | null; score: Json; indicadores: { rotulo: string; valor: string; tom?: string }[]; tabelas: { titulo: string; colunas: string[]; linhas: Json[][]; total?: number }[]; diagnostico: Json; teste: boolean; retention_until: string | null },
      canViewResult: canViewResult(actor, r),
      canReconcile: canReconcile(actor),
      reconciliation: (rc ?? []) as { id: string; reason: string; status: string; resolution: string | null; candidate_protocols: Json; created_at: string }[],
      hasStoredPdf: Boolean(rep),
    };
  });

const listSchema = z.object({
  page: z.number().int().min(1).max(1000).default(1),
  q: z.string().trim().max(80).optional(),
  status: z.string().max(40).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
});

export const listConsultations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listSchema.parse(d))
  .handler(async ({ data, context }) => {
    const actor = await requireActor(context.userId);
    const db = await admin();
    const per = 20;
    let q = db.from("consultation_requests").select("id, status, product_name, product_slug, document_masked, price_cents, provider_protocol, finalidade, environment, created_at, completed_at, customer_records(name)", { count: "exact" }).eq("org_id", actor.orgId);
    if (actor.role === "operador") q = q.eq("created_by", actor.userId);
    if (actor.role === "parceiro") q = q.eq("partner_account_id", actor.partnerAccountId ?? "00000000-0000-0000-0000-000000000000");
    if (data.status) q = q.eq("status", data.status as ConsultationStatus);
    if (data.from && /^\d{4}-\d{2}-\d{2}$/.test(data.from)) q = q.gte("created_at", `${data.from}T00:00:00-03:00`);
    if (data.to && /^\d{4}-\d{2}-\d{2}$/.test(data.to)) q = q.lte("created_at", `${data.to}T23:59:59-03:00`);
    if (data.q) {
      const s = data.q.replace(/[%,()*]/g, "");
      q = q.or(`provider_protocol.ilike.%${s}%,product_name.ilike.%${s}%`);
    }
    const { data: rows, count, error } = await q.order("created_at", { ascending: false }).range((data.page - 1) * per, data.page * per - 1);
    if (error) throw new Error("Falha ao carregar o histórico.");
    return { rows: (rows ?? []).map((r) => ({ ...r, customer_name: (r.customer_records as { name: string } | null)?.name ?? null })), total: count ?? 0, page: data.page, perPage: per };
  });

export const getPdfUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ url: string | null; message: string }> => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    if(isBundle(r.product_slug))return {url:null,message:"Diagnóstico composto possui originais individuais; use o relatório consolidado."};
    if (actor.role !== "admin" || !canViewResult(actor, r)) return { url: null, message: "O documento original é restrito à administração." };
    const { data: rep } = await db.from("private_reports").select("storage_path").eq("request_id", r.id).maybeSingle();
    let path = rep?.storage_path ?? null;
    if (!path) {
      if (!r.provider_protocol || !["success", "no_records"].includes(r.status)) return { url: null, message: "PDF indisponível para esta consulta." };
      let adapter;
      try { adapter = getAdapter(r.provider, r.environment); } catch (e) { return { url: null, message: e instanceof Error ? e.message : "Erro" }; }
      const pdf = await adapter.getPdf(r.provider_protocol);
      if (!pdf.ok) return { url: null, message: pdf.status === 409 ? "O PDF ainda não está pronto. Tente novamente em instantes." : pdf.error };
      const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(pdf.data));
      const sha = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
      path = `${r.org_id}/${r.id}.pdf`;
      const up = await db.storage.from("private-reports").upload(path, pdf.data, { contentType: "application/pdf", upsert: true });
      if (up.error) return { url: null, message: "Falha ao armazenar o PDF." };
      await db.from("private_reports").upsert({ request_id: r.id, org_id: r.org_id, partner_account_id: r.partner_account_id, storage_path: path, size_bytes: pdf.data.byteLength, sha256: sha }, { onConflict: "request_id" });
    }
    const { data: signed } = await db.storage.from("private-reports").createSignedUrl(path, 60);
    await audit(actor, "pdf.acessado", "consultation_request", r.id, {});
    return { url: signed?.signedUrl ?? null, message: signed ? "Link válido por 60 segundos." : "Falha ao gerar link." };
  });


// Exportação institucional utiliza somente dados autorizados e a marca oficial pública.
// Não envia documento, protocolo nem chave de API ao servidor de assets.
export const getInstitutionalReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    if (!canViewResult(actor, r) || !["success", "no_records"].includes(r.status)) throw new Error("Relatório indisponível.");
    const { data: result, error } = await db.from("consultation_results").select("titular, veredito, score, indicadores, tabelas, diagnostico, teste, retention_until").eq("request_id", r.id).eq("org_id",actor.orgId).maybeSingle();
    if (error || !result || (result.retention_until && new Date(result.retention_until) <= new Date())) throw new Error("Resultado indisponível ou fora do prazo de retenção.");
    const { GROUP_LOGO_DATA_URL } = await import("./group-brand");
    const { FINALIDADES, formatDateTime } = await import("./format");
    await audit(actor,"pdf.institucional.solicitado","consultation_request",r.id,{});
    return {
      logoDataUrl: GROUP_LOGO_DATA_URL,
      report: {
        product:r.product_name,titular:result.titular,document:r.document_masked,protocol:r.provider_protocol??r.id,
        purpose:FINALIDADES[r.finalidade as keyof typeof FINALIDADES]+(r.finalidade_descricao?" — "+r.finalidade_descricao:""),
        date:formatDateTime(r.completed_at??r.created_at),test:r.environment==="test"||result.teste,status:r.status,
        verdict:result.veredito as import("./institutional-report").ReportInput["verdict"],
        score:result.score,indicators:result.indicadores as import("./institutional-report").ReportInput["indicators"],
        tables:result.tabelas as import("./institutional-report").ReportInput["tables"],diagnostic:result.diagnostico,
      } satisfies import("./institutional-report").ReportInput,
    };
  });

export const searchReconciliation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    requireRole(actor, canReconcile(actor));
    if(isBundle(r.product_slug))throw Error("A conciliação do diagnóstico composto exige análise individual; não use o fluxo de consulta avulsa.");
    if (!r.submitted_at) return { candidates: [], message: "A consulta nunca foi enviada." };
    const adapter = getAdapter(r.provider, r.environment);
    const { data: known } = await db.from("consultation_requests").select("provider_protocol").eq("org_id", r.org_id).not("provider_protocol", "is", null);
    const knownSet = new Set((known ?? []).map((k) => k.provider_protocol as string));
    const all = [];
    for (let page = 1; page <= 3; page++) {
      const res = await adapter.listConsultations(page);
      if (!res.ok) return { candidates: [], message: `Falha ao consultar o painel do fornecedor: ${res.error}` };
      all.push(...res.data.consultas);
      if (page * res.data.porPagina >= res.data.total) break;
    }
    const candidates = findReconCandidates(all, { productSlug: r.product_slug, documentMasked: r.document_masked, finalidade: r.finalidade, submittedAt: r.submitted_at, knownProtocols: knownSet });
    await db.from("reconciliation_cases").update({ candidate_protocols: candidates as never }).eq("request_id", r.id).eq("status", "open");
    await audit(actor, "conciliacao.busca", "consultation_request", r.id, { candidatos: candidates.length });
    return { candidates, message: candidates.length ? "Revise os candidatos e confirme manualmente." : "Nenhum candidato encontrado no painel do fornecedor." };
  });

export const resolveReconciliation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.discriminatedUnion("action", [
    z.object({ id: z.string().uuid(), action: z.literal("link"), protocol: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }),
    z.object({ id: z.string().uuid(), action: z.literal("not_sent"), note: z.string().trim().min(5).max(300) }),
  ]).parse(d))
  .handler(async ({ data, context }) => {
    const { actor, db, r } = await loadRequestFor(context.userId, data.id);
    requireRole(actor, canReconcile(actor));
    if(isBundle(r.product_slug))throw Error("A conciliação do diagnóstico composto exige análise individual; não use o fluxo de consulta avulsa.");
    const { data: cs } = await db.from("reconciliation_cases").select("id, candidate_protocols").eq("request_id", r.id).eq("status", "open").maybeSingle();
    if (!cs) return { message: "Não há caso de conciliação aberto." };
    const settings = await getSettings(actor.orgId);
    const store = createDbStore(actor.userId, settings.retention_days);
    if (data.action === "link") {
      const cands = (cs.candidate_protocols as { id: string }[]) ?? [];
      if (!cands.some((c) => c.id === data.protocol)) return { message: "Protocolo não está entre os candidatos verificados." };
      const adapter = getAdapter(r.provider, r.environment);
      const res = await adapter.getConsultation(data.protocol);
      if (!res.ok) return { message: res.error };
      if(res.data.id!==data.protocol||res.data.teste!==(r.environment==="test")||res.data.produto?.slug!==r.product_slug||res.data.finalidade!==r.finalidade) return {message:"Retorno divergente; não vinculado."};
      if (r.status === "ambiguous") await store.setStatus(r.id, "reconciliation_required", {});
      await applyProviderConsultation(store, r.id, res.data, res.status);
      await db.from("reconciliation_cases").update({ status: "resolved", resolution: `Vinculado ao protocolo ${data.protocol}`, resolved_by: actor.userId, resolved_at: new Date().toISOString() }).eq("id", cs.id);
    } else {
      if(!store.finalize)throw new Error("Finalização indisponível.");
      await store.finalize(r.id,"failed",{message:`Conciliação: não enviada. ${data.note}`});
      await db.from("reconciliation_cases").update({ status: "resolved", resolution: `Confirmado como não enviada: ${data.note}`, resolved_by: actor.userId, resolved_at: new Date().toISOString() }).eq("id", cs.id);
    }
    await audit(actor, "conciliacao.resolvida", "consultation_request", r.id, { acao: data.action });
    return { message: "Conciliação registrada." };
  });
