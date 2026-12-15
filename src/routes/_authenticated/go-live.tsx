import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, CircleAlert, Copy, Lock, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { getLiveReadiness, getLiveOperationsSummary, setLiveControl, setLiveGate, setLiveProduct } from "@/lib/live.functions";
import { LIVE_GATES, UNDEPLOYED_GATES, type LiveGate } from "@/lib/live-readiness";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/go-live")({
  head: () => ({ meta: [{ title: "Go-live — TV Consultas" }, { name: "description", content: "Prontidão, confirmações obrigatórias e parada de emergência do modo live." }, { property: "og:title", content: "Go-live — TV Consultas" }, { property: "og:description", content: "Prontidão, confirmações obrigatórias e parada de emergência do modo live." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: GoLive,
});

type View = Awaited<ReturnType<typeof getLiveReadiness>>;
type Product = View["snapshot"]["products"][number];
type ProductInput = { slug: string; homologated: boolean; retail: boolean; partner: boolean; retailPriceCents: number | null; partnerPriceCents: number | null; costCents: number | null };
const brl = (c: number | null) => (c === null ? "—" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "");
const toCents = (v: string) => { const n = Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100); return v.trim() === "" || !Number.isFinite(n) ? null : n; };
const fromCents = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2).replace(".", ","));
const message = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível salvar.");

function GoLive() {
  const load = useServerFn(getLiveReadiness), qc = useQueryClient();
  const q = useQuery({ queryKey: ["live-readiness"], queryFn: () => load() });
  const done = () => { toast.success("Alteração registrada na auditoria."); void qc.invalidateQueries({ queryKey: ["live-readiness"] }); };
  const fail = (e: unknown) => toast.error(message(e));
  const gateFn = useServerFn(setLiveGate), controlFn = useServerFn(setLiveControl), productFn = useServerFn(setLiveProduct);
  const gate = useMutation({ mutationFn: (v: { gate: LiveGate; confirmed: boolean; evidence?: string }) => gateFn({ data: v }), onSuccess: done, onError: fail });
  const control = useMutation({ mutationFn: (v: { killSwitch: boolean; retail: boolean; partner: boolean; reason?: string }) => controlFn({ data: v }), onSuccess: done, onError: fail });
  const product = useMutation({ mutationFn: (v: ProductInput) => productFn({ data: v }), onSuccess: done, onError: fail });
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data, c = d.snapshot.controls, open = d.retailOpen || d.partnerOpen, edit = d.canEdit;
  const setControl = (patch: Partial<{ killSwitch: boolean; retail: boolean; partner: boolean }>) => {
    if (!c) return;
    const next = { killSwitch: c.kill_switch, retail: c.retail_enabled, partner: c.partner_enabled, ...patch };
    control.mutate(next.killSwitch ? { ...next, reason: "Parada de emergência acionada no painel" } : next);
  };
  const creds: [string, boolean][] = [["Chave Stripe live", d.env.stripeKey], ["Segredo do webhook live (diferente do de teste)", d.env.webhookSecret], ["Chave comercial do fornecedor", d.env.supplierKey === "configurada"], ["Envio de e-mail seguro", d.env.email], ["Chave de implantação de vendas live", d.env.salesFlag]];
  return (
    <>
      <PageHeader title="Go-live" description="Modo live separado do sandbox. As vendas reais só abrem quando todos os itens abaixo estiverem cumpridos." />
      <div role="status" className={`mb-6 rounded-lg border p-5 ${open ? "border-gold/60 bg-accent" : "border-destructive/40 bg-destructive/5"}`}>
        <div className="flex items-center gap-3">
          {open ? <CheckCircle2 className="size-6 shrink-0 text-gold" aria-hidden /> : <Lock className="size-6 shrink-0 text-destructive" aria-hidden />}
          <div className="min-w-0"><p className="text-lg font-semibold">{open ? "Vendas live abertas" : "Vendas live fechadas"}</p>
            <p className="text-sm text-muted-foreground">Varejo: {d.retailOpen ? "aberto" : "fechado"} · Parceiros: {d.partnerOpen ? "aberto" : "fechado"} · O sandbox continua disponível e isolado.</p></div>
        </div>
        {d.blockers.length > 0 && <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">{d.blockers.map((b) => <li key={b} className="flex gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden /><span>{b}</span></li>)}</ul>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card><CardHeader><CardTitle className="text-base">Confirmações obrigatórias</CardTitle><CardDescription>Cada confirmação exige a referência da evidência (contrato, e-mail, parecer) e fica registrada na auditoria. Retirar uma confirmação fecha as vendas na hora.</CardDescription></CardHeader>
          <CardContent className="space-y-3">{LIVE_GATES.map((g) => <GateRow key={g.gate} def={g} row={d.snapshot.gates.find((x) => x.gate === g.gate)} edit={edit} busy={gate.isPending} onSet={(confirmed, evidence) => gate.mutate(evidence ? { gate: g.gate, confirmed, evidence } : { gate: g.gate, confirmed })} />)}</CardContent></Card>

        <div className="space-y-6">
          <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="size-4 text-destructive" aria-hidden /> Parada de emergência e canais</CardTitle><CardDescription>Ligar a parada bloqueia novas vendas imediatamente. Pagamentos já feitos continuam sendo conciliados.</CardDescription></CardHeader>
            <CardContent className="space-y-4 text-sm">
              {([["kill", "Parada de emergência", c?.kill_switch ?? true, (v: boolean) => setControl({ killSwitch: v })], ["retail", "Canal varejo", c?.retail_enabled ?? false, (v: boolean) => setControl({ retail: v })], ["partner", "Canal parceiros (pré-pago)", c?.partner_enabled ?? false, (v: boolean) => setControl({ partner: v })]] as const).map(([id, label, value, set]) =>
                <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><Label htmlFor={"ctl-" + id}>{label}</Label><Switch id={"ctl-" + id} checked={value} disabled={!edit || control.isPending} onCheckedChange={set} /></div>)}
              {c?.kill_switch && c.kill_reason && <p className="text-xs text-muted-foreground">Motivo: {c.kill_reason}</p>}
              <p className="text-xs text-muted-foreground">Parceiros que entram pelo CRM permanecem bloqueados no modo live nesta fase. Não existe saque nem transferência de saldo.</p>
            </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Credenciais no servidor</CardTitle><CardDescription>Só o estado é exibido; nenhum valor aparece aqui.</CardDescription></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {creds.map(([label, ok]) => <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span>{label}</span><Badge variant={ok ? "secondary" : "outline"}>{ok ? "Configurada" : "Pendente"}</Badge></div>)}
              <div className="pt-3"><p className="text-xs text-muted-foreground">Endereço do webhook live (conta {d.stripeAccount})</p>
                <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><code className="break-all rounded bg-muted px-2 py-1 text-xs">{d.webhookUrl}</code><Button size="icon" variant="outline" aria-label="Copiar endereço do webhook" onClick={() => void navigator.clipboard.writeText(d.webhookUrl).then(() => toast.success("Endereço copiado."))}><Copy className="size-4" /></Button></div></div>
            </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Pendências financeiras live</CardTitle></CardHeader>
            <CardContent><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Pagamentos em revisão ou disputa</dt><dd>{d.snapshot.attention.payments_review}</dd>
              <dt className="text-muted-foreground">Carteiras suspensas</dt><dd>{d.snapshot.attention.wallets_frozen}</dd>
              <dt className="text-muted-foreground">Estornos não cobertos por saldo</dt><dd>{brl(d.snapshot.attention.deficit_cents)}</dd>
              <dt className="text-muted-foreground">Pedidos pagos aguardando verificação do titular</dt><dd>{d.snapshot.attention.holder_pending}</dd>
            </dl></CardContent></Card>
        </div>
      </div>

      <LiveOperations />

      <Card className="mt-6"><CardHeader><CardTitle className="text-base">Produtos no modo live</CardTitle><CardDescription>Um produto só pode ser vendido depois de um piloto real concluído, com custo e preço definidos. Os preços abaixo são exclusivos do modo live e não alteram o sandbox.</CardDescription></CardHeader>
        <CardContent className="space-y-4">{d.snapshot.products.map((p) => <ProductRow key={p.slug} p={p} edit={edit} busy={product.isPending} onSave={(v) => product.mutate(v)} />)}</CardContent></Card>

      <Card className="mt-6"><CardHeader><CardTitle className="text-base">Roteiro de abertura</CardTitle><CardDescription>Resumo do documento “docs/go-live/runbook.md”. Termos de uso e política de privacidade estão em rascunho ({d.termsVersion}) e aguardam revisão humana.</CardDescription></CardHeader>
        <CardContent><ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Obter por escrito a elegibilidade na Stripe e a autorização de revenda do fornecedor.</li>
          <li>Concluir a revisão LGPD dos rascunhos de termos e privacidade.</li>
          <li>Salvar as credenciais live no cofre do servidor e cadastrar o webhook live na Stripe com o endereço acima.</li>
          <li>Implantar a execução live do fornecedor (etapa ainda em desenvolvimento) e executar a homologação real controlada.</li>
          <li>Definir custo e preço de cada produto homologado, ligar o canal e só então desligar a parada de emergência.</li>
        </ol></CardContent></Card>
    </>
  );
}

function GateRow({ def, row, edit, busy, onSet }: { def: (typeof LIVE_GATES)[number]; row: View["snapshot"]["gates"][number] | undefined; edit: boolean; busy: boolean; onSet: (confirmed: boolean, evidence?: string) => void }) {
  const [evidence, setEvidence] = useState(""), [editing, setEditing] = useState(false);
  const confirmed = row?.confirmed === true, locked = UNDEPLOYED_GATES.includes(def.gate);
  return (
    <div className="rounded-lg border p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><p className="font-medium">{def.label}</p><p className="mt-1 text-sm text-muted-foreground">{def.help}</p></div>
        <Badge variant={confirmed ? "secondary" : "outline"} className="shrink-0">{confirmed ? "Confirmada" : locked ? "Indisponível" : "Pendente"}</Badge>
      </div>
      {confirmed && <p className="mt-2 text-xs text-muted-foreground">Evidência: {row?.evidence} · {when(row?.confirmed_at ?? null)}</p>}
      {edit && !locked && (confirmed
        ? <Button className="mt-3" size="sm" variant="outline" disabled={busy} onClick={() => onSet(false)}>Retirar confirmação</Button>
        : editing
          ? <div className="mt-3 space-y-2"><Label htmlFor={"ev-" + def.gate}>Referência da evidência</Label><Textarea id={"ev-" + def.gate} value={evidence} maxLength={300} rows={2} placeholder="Ex.: e-mail do fornecedor de 10/12, contrato nº…" onChange={(e) => setEvidence(e.target.value)} />
              <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || evidence.trim().length < 10} onClick={() => { onSet(true, evidence.trim()); setEditing(false); setEvidence(""); }}>Confirmar</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancelar</Button></div></div>
          : <Button className="mt-3" size="sm" variant="outline" onClick={() => setEditing(true)}>Registrar confirmação</Button>)}
    </div>
  );
}

function ProductRow({ p, edit, busy, onSave }: { p: Product; edit: boolean; busy: boolean; onSave: (v: ProductInput) => void }) {
  const [f, setF] = useState({ homologated: p.homologated, retail: p.retail_enabled, partner: p.partner_enabled, retailPrice: fromCents(p.retail_price_cents), partnerPrice: fromCents(p.partner_price_cents), cost: fromCents(p.cost_cents) });
  const money: [keyof typeof f & ("cost" | "retailPrice" | "partnerPrice"), string][] = [["cost", "Custo do fornecedor (R$)"], ["retailPrice", "Preço varejo (R$)"], ["partnerPrice", "Preço parceiro (R$)"]];
  const flags: [keyof typeof f & ("homologated" | "retail" | "partner"), string][] = [["homologated", "Homologado"], ["retail", "Vender no varejo"], ["partner", "Vender a parceiros"]];
  return (
    <div className="rounded-lg border p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><p className="truncate font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.homologation_ref ?? "Sem piloto real concluído"} · Atual: custo {brl(p.cost_cents)}, varejo {brl(p.retail_price_cents)}, parceiro {brl(p.partner_price_cents)}</p></div>
        <Badge variant={p.retail_open || p.partner_open ? "secondary" : "outline"} className="shrink-0">{p.retail_open || p.partner_open ? "À venda" : "Fechado"}</Badge>
      </div>
      {p.blocked_reason && <p role="alert" className="mt-2 rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">{p.blocked_reason}</p>}
      {edit && <>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{money.map(([k, label]) => <div key={k} className="space-y-1"><Label htmlFor={p.slug + k}>{label}</Label><Input id={p.slug + k} inputMode="decimal" value={f[k]} placeholder="0,00" onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}</div>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">{flags.map(([k, label]) => <div key={k} className="flex items-center gap-2"><Switch id={p.slug + k} checked={f[k]} onCheckedChange={(v) => setF({ ...f, [k]: v })} /><Label htmlFor={p.slug + k}>{label}</Label></div>)}
          <Button size="sm" className="sm:ml-auto" disabled={busy} onClick={() => onSave({ slug: p.slug, homologated: f.homologated, retail: f.retail, partner: f.partner, retailPriceCents: toCents(f.retailPrice), partnerPriceCents: toCents(f.partnerPrice), costCents: toCents(f.cost) })}>Salvar produto</Button></div>
      </>}
    </div>
  );
}

function LiveOperations() {
  const load = useServerFn(getLiveOperationsSummary);
  const q = useQuery({ queryKey: ["live-operations-summary"], queryFn: () => load() });
  const d = q.data;
  const groups = d ? [
    {title:"Pagamentos", rows:[["Aguardando",d.payments.pending],["Confirmados sem reversão de estado",d.payments.paid],["Em revisão ou disputa",d.payments.review],["Reembolsados",d.payments.refunded],["Expirados",d.payments.expired],["Valor dos pagamentos em estado pago",brl(d.payments.paid_cents)],["Valor acumulado revertido",brl(d.payments.reversed_cents)]]},
    {title:"Carteiras", rows:[["Carteiras reais",d.wallets.count],["Saldo total",brl(d.wallets.balance_cents)],["Reservado",brl(d.wallets.reserved_cents)],["Déficit",brl(d.wallets.deficit_cents)],["Suspensas",d.wallets.frozen]]},
    {title:"Pedidos de varejo", rows:[["Aguardando pagamento",d.retail.awaiting_payment],["Aguardando verificação",d.retail.holder_pending],["Pagos e verificados, não concluídos",d.retail.verified_pending],["Em revisão ou disputa",d.retail.review],["Concluídos",d.retail.completed]]},
    {title:"Fila D6 — componentes", rows:[["Pendentes",d.components.pending],["Em execução",d.components.in_flight],["Em revisão",d.components.review],["Retornos concluídos",d.components.finished]]},
  ] : [];
  return <Card className="mt-6"><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle className="text-base">Visão operacional live</CardTitle><Button variant="outline" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}>Atualizar</Button></div><CardDescription>Indicadores exclusivos de produção, sem dados pessoais. Valores não representam repasse bancário nem receita líquida.</CardDescription></CardHeader>
    <CardContent>
      {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Carregando indicadores…</p> : q.isError || !d ? <p role="alert" className="text-sm text-destructive">Indicadores indisponíveis. Nenhum saldo estimado será exibido.</p> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{groups.map(g => <div key={g.title} className="rounded-lg border p-4"><h3 className="mb-3 font-medium">{g.title}</h3><dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-sm">{g.rows.map(([label,value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right tabular-nums">{value}</dd></div>)}</dl></div>)}</div>}
    </CardContent>
  </Card>;
}
