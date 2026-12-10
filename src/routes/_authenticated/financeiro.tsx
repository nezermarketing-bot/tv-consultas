import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {getSalesChannels} from "@/lib/sales-channels.functions";
import { getProviderBalance, listFinance } from "@/lib/carteira.functions";
import { formatCents, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/financeiro")({
  head: () => ({ meta: [{ title: "Financeiro — TV Consultas" }, { name: "description", content: "Financeiro" }, { property: "og:title", content: "Financeiro — TV Consultas" }, { property: "og:description", content: "Financeiro" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Financeiro,
});

function Financeiro() {
  const fn = useServerFn(listFinance);
  const salesFn=useServerFn(getSalesChannels);
  const sales=useQuery({queryKey:["sales-channels"],queryFn:()=>salesFn()});
  const bal = useServerFn(getProviderBalance);
  const q = useQuery({ queryKey: ["financeiro"], queryFn: () => fn() });
  const b = useMutation({ mutationFn: () => bal() });
  return (
    <>
      <PageHeader title="Financeiro" description="Saldo do fornecedor (separado das carteiras), reservas em aberto e conciliação." />
      <Card className="mb-6"><CardHeader><CardTitle className="text-base">Saldo da conta no fornecedor (GET /saldo)</CardTitle></CardHeader><CardContent className="flex flex-wrap items-center gap-4">
        <Button variant="outline" onClick={() => b.mutate()} disabled={b.isPending}>{b.isPending ? "Consultando…" : "Consultar saldo"}</Button>
        {b.data && <p className="text-sm">{b.data.saldoCentavos != null ? <span className="text-lg font-semibold">{formatCents(b.data.saldoCentavos)}</span> : null} <span className="text-muted-foreground">{b.data.message}</span></p>}
      </CardContent></Card>
      <Card className="mb-6"><CardHeader><CardTitle className="font-serif text-xl">Canais de venda e custos</CardTitle></CardHeader><CardContent>{sales.isLoading?<LoadingState/>:sales.error?<ErrorState error={sales.error}/>:sales.data&&<div className="space-y-4"><div className="grid gap-4 sm:grid-cols-3">{[{label:"Varejo pago (teste)",value:sales.data.retail_paid_cents},{label:"Varejo entregue (teste)",value:sales.data.retail_completed_cents},{label:"Custos registrados (teste)",value:sales.data.supplier_cost_cents}].map(x=><div className="rounded-xl border p-4" key={x.label}><p className="text-xs text-muted-foreground">{x.label}</p><p className="mt-2 text-xl font-semibold text-gold">{formatCents(x.value)}</p></div>)}</div>{sales.data.by_channel.map(x=><div key={x.channel} className="flex justify-between border-b py-2 text-sm"><span>{({partner:"Parceiros",internal:"Equipe interna",retail:"Cliente final"} as Record<string,string>)[x.channel]??x.channel} · {x.entries} registros</span><span>{formatCents(x.cents)}</span></div>)}<p className="text-sm text-muted-foreground">Repasses externos bloqueados: integração de recarga e conta de destino ainda não homologadas. Custos registrados não representam transferência efetuada. {sales.data.supplier_review_count} divergência(s) de custo; {sales.data.retail_review_count} pedido(s) em revisão.</p></div>}</CardContent></Card>
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} /> : q.data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-base">Casos de conciliação</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
            {!q.data.cases.length ? <p className="text-muted-foreground">Nenhum caso.</p> : q.data.cases.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"><span>{c.status === "open" ? "Aberto" : "Resolvido"} · {c.reason} · {formatDateTime(c.created_at)}</span><Button asChild size="sm" variant="ghost"><Link to="/consultas/$id" params={{ id: c.request_id }}>Abrir</Link></Button></div>
            ))}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Reservas em aberto</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
            {!q.data.reservations.length ? <p className="text-muted-foreground">Nenhuma reserva pendente.</p> : q.data.reservations.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"><span>{formatCents(r.amount_cents)} · {formatDateTime(r.created_at)}</span><Button asChild size="sm" variant="ghost"><Link to="/consultas/$id" params={{ id: r.request_id }}>Abrir</Link></Button></div>
            ))}
          </CardContent></Card>
        </div>
      )}
    </>
  );
}
