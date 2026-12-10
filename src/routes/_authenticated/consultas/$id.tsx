import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FileDown, RefreshCw } from "lucide-react";
import { getConsultation, getInstitutionalReport, getPdfUrl, refreshStatus, resolveReconciliation, searchReconciliation } from "@/lib/consultas.functions";
import { POLL_INTERVAL_MS, POLL_MAX_MS } from "@/lib/consultation-state";
import { FINALIDADES, formatCents, formatDateTime, type Finalidade } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorState, LoadingState, PageHeader, SandboxBadge } from "@/components/app/States";
import { StatusBadge } from "@/components/app/StatusBadge";
import { cn } from "@/lib/utils";
import { useMe } from "@/hooks/use-me";
import { downloadInstitutionalReport } from "@/lib/institutional-report-download";

export const Route = createFileRoute("/_authenticated/consultas/$id")({
  head: () => ({ meta: [{ title: "Consulta — TV Consultas" }, { name: "description", content: "Detalhe da consulta." }, { property: "og:title", content: "Consulta — TV Consultas" }, { property: "og:description", content: "Detalhe da consulta." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Detalhe,
  errorComponent: ({ error }: ErrorComponentProps) => <ErrorState error={error} />,
});

const TONE: Record<string, string> = { positivo: "border-success/40 bg-success/10", alerta: "border-warning/40 bg-warning/10", negativo: "border-destructive/40 bg-destructive/10", neutro: "border-border bg-muted" };

function cell(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function Detalhe() {
  const { id } = Route.useParams();
  const me = useMe();
  const institutional = useServerFn(getInstitutionalReport);
  const fn = useServerFn(getConsultation);
  const refresh = useServerFn(refreshStatus);
  const pdf = useServerFn(getPdfUrl);
  const search = useServerFn(searchReconciliation);
  const resolve = useServerFn(resolveReconciliation);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["consulta", id], queryFn: () => fn({ data: { id } }) });
  const started = useRef(Date.now());
  const [pollingStopped, setPollingStopped] = useState(false);
  const status = q.data?.request.status;

  // Polling a cada 5s, máx. 5 min; retoma após recarregar (status persistido no banco).
  useEffect(() => {
    if ((status !== "processing" && !(status==="reserved"&&q.data?.bundle)) || pollingStopped) return;
    const t = setInterval(async () => {
      if (Date.now() - started.current > POLL_MAX_MS) { setPollingStopped(true); return; }
      try { await refresh({ data: { id } }); } catch { /* erro de rede: tenta no próximo ciclo */ }
      qc.invalidateQueries({ queryKey: ["consulta", id] });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(t);
  }, [status, pollingStopped, id, refresh, qc, q.data?.bundle]);

  const upd = useMutation({ mutationFn: () => refresh({ data: { id } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["consulta", id] }); }, onError: (e) => toast.error(e.message) });
  const dl = useMutation({ mutationFn: () => pdf({ data: { id } }), onSuccess: (r) => { if (r.url) window.open(r.url, "_blank", "noopener"); else toast.warning(r.message); }, onError: (e) => toast.error(e.message) });
  const branded = useMutation({ mutationFn: async () => {
    const payload = await institutional({ data: { id } });
    await downloadInstitutionalReport(payload.report, payload.logoDataUrl, id);
  }, onError: (e) => toast.error(e.message), onSuccess: () => toast.success("Relatório institucional gerado.") });
  const rs = useMutation({ mutationFn: () => search({ data: { id } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["consulta", id] }); }, onError: (e) => toast.error(e.message) });
  const rv = useMutation({ mutationFn: (v: { action: "link"; protocol: string } | { action: "not_sent"; note: string }) => resolve({ data: { id, ...v } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["consulta", id] }); }, onError: (e) => toast.error(e.message) });
  const [note, setNote] = useState("");

  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { request: r, result, reconciliation } = q.data;
  const openCase = reconciliation.find((c) => c.status === "open");
  const candidates = (openCase?.candidate_protocols as unknown as { id: string; criadoEm: string | null; situacao: string }[] | undefined) ?? [];

  return (
    <>
      <PageHeader title={r.product_name} description={`${q.data.customerName ?? "Cliente"} · ${r.document_masked}`} actions={
        <>
          {r.environment === "test" && <SandboxBadge />}
          {["processing", "ambiguous", "reconciliation_required"].includes(r.status) && (r.provider_protocol||q.data.bundle) && <Button variant="outline" onClick={() => upd.mutate()} disabled={upd.isPending}><RefreshCw className="mr-1 h-4 w-4" />Atualizar status</Button>}
          {["success", "no_records"].includes(r.status) && q.data.canViewResult && <>
            <Button className="bg-gold text-gold-foreground hover:bg-gold/90" onClick={() => branded.mutate()} disabled={branded.isPending || !result}><FileDown className="mr-1 h-4 w-4" />{branded.isPending ? "Gerando relatório…" : "Baixar relatório PDF"}</Button>
            {me.role === "admin" && !q.data.bundle && <Button variant="outline" onClick={() => dl.mutate()} disabled={dl.isPending}>Original da fonte</Button>}
          </>}
          <Button asChild variant="ghost"><Link to="/consultas" search={{ page: 1 }}>Voltar</Link></Button>
        </>
      } />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1 h-fit">
          <CardHeader><CardTitle className="text-base">Solicitação</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Status</dt><dd><StatusBadge status={r.status} /></dd>
              <dt className="text-muted-foreground">Protocolo</dt><dd className="font-mono text-xs break-all">{r.provider_protocol ?? "—"}</dd>
              <dt className="text-muted-foreground">Finalidade</dt><dd>{FINALIDADES[r.finalidade as Finalidade]}{r.finalidade_descricao ? ` — ${r.finalidade_descricao}` : ""}</dd>
              <dt className="text-muted-foreground">Preço</dt><dd>{formatCents(r.price_cents)}</dd>
              {r.cost_cents != null && <><dt className="text-muted-foreground">Custo fornecedor</dt><dd>{formatCents(r.cost_cents)}</dd></>}
              <dt className="text-muted-foreground">Criada</dt><dd>{formatDateTime(r.created_at)}</dd>
              <dt className="text-muted-foreground">Concluída</dt><dd>{formatDateTime(r.completed_at)}</dd>
              {r.provider_message && <><dt className="text-muted-foreground">Mensagem</dt><dd>{r.provider_message}</dd></>}
            </dl>
            {r.status === "processing" && <p role="status" className="mt-4 text-xs text-muted-foreground">{pollingStopped ? "Acompanhamento automático pausado após 5 minutos. Use “Atualizar status”." : "Acompanhando automaticamente a cada 5 segundos…"}</p>}
          </CardContent>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          {q.data.bundle && <Card><CardHeader><CardTitle className="font-serif text-xl">Diagnóstico integrado</CardTitle></CardHeader><CardContent className="space-y-3"><div role="progressbar" aria-label="Consultas concluídas" aria-valuemin={0} aria-valuemax={q.data.bundle.total} aria-valuenow={q.data.bundle.complete} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-gold transition-all motion-reduce:transition-none" style={{width:q.data.bundle.percent+"%"}}/></div><p className="text-sm">{q.data.bundle.complete} de {q.data.bundle.total} consultas concluídas</p>{q.data.bundle.items.map(b=><div key={b.name} className="flex justify-between border-b border-border py-2 text-sm"><span>{b.name}</span><span>{["success","no_records"].includes(b.status)?"Concluída":["failed","ambiguous"].includes(b.status)?"Em revisão":"Aguardando / processando"}</span></div>)}</CardContent></Card>}
          {openCase && (
            <Card className="border-gold/60">
              <CardHeader><CardTitle className="text-base">Conciliação necessária</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p>{q.data.bundle?"Uma ou mais bases precisam de revisão individual":openCase.reason}. O valor permanece reservado e a consulta não será reenviada automaticamente.</p>
                {q.data.canReconcile && !q.data.bundle ? (
                  <>
                    <Button variant="outline" size="sm" onClick={() => rs.mutate()} disabled={rs.isPending}>Buscar no painel do fornecedor</Button>
                    {candidates.map((c) => (
                      <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
                        <span className="font-mono text-xs">{c.id} · {c.situacao} · {formatDateTime(c.criadoEm)}</span>
                        <Button size="sm" onClick={() => rv.mutate({ action: "link", protocol: c.id })}>Confirmar vínculo</Button>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2"><Input placeholder="Justificativa (mín. 5 caracteres)" value={note} onChange={(e) => setNote(e.target.value)} className="max-w-sm" aria-label="Justificativa" /><Button size="sm" variant="destructive" disabled={note.trim().length < 5} onClick={() => rv.mutate({ action: "not_sent", note })}>Confirmar não enviada e liberar reserva</Button></div>
                  </>
                ) : <p className="text-muted-foreground">Aguardando revisão do financeiro/administrador.</p>}
              </CardContent>
            </Card>
          )}
          {!q.data.canViewResult ? (
            <Card><CardContent className="p-6 text-sm text-muted-foreground">Seu papel não dá acesso ao conteúdo do relatório.</CardContent></Card>
          ) : result ? (
            <>
              {result.teste && <p className="rounded-md border border-gold/50 bg-accent px-3 py-2 text-sm text-accent-foreground">Resultado de TESTE com dados fictícios do fornecedor.</p>}
              {result.veredito && (
                <div className={cn("rounded-lg border p-5", TONE[result.veredito.tom] ?? TONE["neutro"])}>
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Veredito{result.titular ? ` · ${result.titular}` : ""}</p>
                  <h2 className="mt-1 text-xl font-semibold">{result.veredito.titulo}</h2>
                  <p className="mt-1 text-sm">{result.veredito.texto}</p>
                </div>
              )}
              {result.score != null && <Card><CardContent className="p-5 text-sm"><span className="text-muted-foreground">Score: </span><span className="font-semibold">{cell(typeof result.score === "object" && result.score && "valor" in result.score ? (result.score as { valor: unknown }).valor : result.score)}</span></CardContent></Card>}
              {result.indicadores.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {result.indicadores.map((i, k) => <div key={k} className={cn("rounded-lg border p-4", TONE[i.tom ?? "neutro"])}><p className="text-xs text-muted-foreground">{i.rotulo}</p><p className="mt-1 font-semibold">{i.valor}</p></div>)}
                </div>
              )}
              {result.tabelas.map((t, k) => (
                <Card key={k}>
                  <CardHeader><CardTitle className="text-base">{t.titulo}{t.total != null ? ` (${t.total})` : ""}</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table><TableHeader><TableRow>{t.colunas.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
                      <TableBody>{t.linhas.map((l, j) => <TableRow key={j}>{l.map((v, x) => <TableCell key={x}>{cell(v)}</TableCell>)}</TableRow>)}</TableBody></Table>
                  </CardContent>
                </Card>
              ))}
              {result.diagnostico != null && (
                <Card><CardHeader><CardTitle className="text-base">Diagnóstico Nacional de Dívidas</CardTitle></CardHeader><CardContent><pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(result.diagnostico, null, 2)}</pre></CardContent></Card>
              )}
              <p className="text-xs text-muted-foreground">Retido até {formatDateTime(result.retention_until)} conforme política de retenção.</p>
            </>
          ) : r.status === "failed" ? (
            <Card><CardContent className="p-6 text-sm">A consulta falhou. {r.environment === "test" ? "Valor fictício liberado." : "O fornecedor declara estorno automático."}</CardContent></Card>
          ) : (
            <Card><CardContent className="p-6 text-sm text-muted-foreground">O resultado aparecerá aqui quando a consulta for concluída. {formatCents(r.price_cents)} reservado.</CardContent></Card>
          )}
        </div>
      </div>
    </>
  );
}
