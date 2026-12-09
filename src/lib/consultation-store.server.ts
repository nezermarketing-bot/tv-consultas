import type { EngineStore } from "./consultation-engine";
import { assertTransition, type ConsultationStatus } from "./consultation-state";
import { admin } from "./actor.server";

export function createDbStore(actorId: string, retentionDays: number): EngineStore {
  return {
    async finalize(id,status,patch,c) {
      const db=await admin();
      const result=c?{titular:c.relatorio?.titular??null,veredito:c.relatorio?.veredito??null,score:c.relatorio?.score??null,indicadores:c.relatorio?.indicadores??[],tabelas:c.relatorio?.tabelas??[],diagnostico:c.diagnostico??null,teste:c.teste,retention_until:new Date(Date.now()+retentionDays*86_400_000).toISOString()}:null;
      const {data,error}=await db.rpc("tv_consult_finalize" as never,{_id:id,_actor:actorId,_next:status,_patch:patch,_result:result} as never);
      if(error || !(data as {ok?:boolean}|null)?.ok) throw new Error("Finalização não confirmada; consulte o histórico e a conciliação antes de reenviar.");
    },
    async getStatus(id) {
      const db = await admin();
      const { data, error } = await db.from("consultation_requests").select("status").eq("id", id).single();
      if (error || !data) throw new Error("Consulta não encontrada");
      return data.status as ConsultationStatus;
    },
    async setStatus(id, status, patch) {
      const db = await admin();
      if (["success","no_records","failed"].includes(status)) throw new Error("Use finalização atômica.");
      const {data:current,error:readError}=await db.from("consultation_requests").select("status,provider_protocol").eq("id",id).single();
      if(readError||!current)throw new Error("Consulta não encontrada.");
      const expected=patch.expected??current.status as ConsultationStatus;
      if(current.status!==expected)throw new Error("Consulta atualizada por outra operação.");
      assertTransition(expected,status);
      if(current.provider_protocol&&patch.protocol&&current.provider_protocol!==patch.protocol)throw new Error("Protocolo divergente.");
      const now = new Date().toISOString();
      const upd: Record<string, unknown> = { status, updated_at: now };
      if (patch.protocol) upd["provider_protocol"] = patch.protocol;
      if (patch.situacao) upd["provider_situacao"] = patch.situacao;
      if (patch.message !== undefined) upd["provider_message"] = patch.message;
      if (patch.httpStatus !== undefined) upd["http_status"] = patch.httpStatus;
      if (status === "submitted") upd["submitted_at"] = now;
      if (status === "submitted") upd["poll_deadline"] = new Date(Date.now() + 5 * 60_000).toISOString();
      if (status === "success" || status === "no_records" || status === "failed") upd["completed_at"] = now;
      const { data, error } = await db.from("consultation_requests").update(upd as never).eq("id", id).eq("status",expected).select("id").maybeSingle();
      if (error || !data) throw new Error("Falha ou concorrência ao atualizar a consulta");
    },
    async saveResult(id, c) {
      const db = await admin();
      const { data: r } = await db.from("consultation_requests").select("org_id, partner_account_id").eq("id", id).single();
      if (!r) throw new Error("Consulta não encontrada.");
      const {error}=await db.from("consultation_results").upsert({
        request_id: id, org_id: r.org_id, partner_account_id: r.partner_account_id,
        titular: c.relatorio?.titular ?? null,
        veredito: (c.relatorio?.veredito ?? null) as never,
        score: (c.relatorio?.score ?? null) as never,
        indicadores: (c.relatorio?.indicadores ?? []) as never,
        tabelas: (c.relatorio?.tabelas ?? []) as never,
        diagnostico: (c.diagnostico ?? null) as never,
        teste: c.teste,
        retention_until: new Date(Date.now() + retentionDays * 86_400_000).toISOString(),
      }, { onConflict: "request_id" });
      if(error)throw new Error("Falha ao salvar resultado.");
    },
    async wallet(id, action) {
      const db = await admin();
      const { data, error } = await db.rpc("wallet_close", { _request_id: id, _action: action, _actor: actorId });
      if (error || !(data as {ok?:boolean}|null)?.ok) throw new Error("Falha ao movimentar a carteira");
    },
    async openReconciliation(id, reason) {
      const db = await admin();
      const { data: r } = await db.from("consultation_requests").select("org_id").eq("id", id).single();
      if (!r) return;
      const { data: open } = await db.from("reconciliation_cases").select("id").eq("request_id", id).eq("status", "open").maybeSingle();
      if (open) return;
      const {error}=await db.from("reconciliation_cases").insert({ org_id: r.org_id, request_id: id, reason });
      if(error&&error.code!=="23505")throw new Error("Falha ao registrar conciliação.");
    },
  };
}
