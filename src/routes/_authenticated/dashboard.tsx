import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CheckCircle2, FileSearch, Hourglass, Wallet, XCircle } from "lucide-react";
import { getDashboard } from "@/lib/app.functions";
import { formatCents } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — TV Consultas" }, { name: "description", content: "Visão geral das consultas e da carteira." }, { property: "og:title", content: "Dashboard — TV Consultas" }, { property: "og:description", content: "Visão geral das consultas e da carteira." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Dashboard,
});

function Stat({ label, value, icon: I, tone }: { label: string; value: string | number; icon: typeof Wallet; tone?: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5">
        <div className={`rounded-md p-2.5 ${tone ?? "bg-secondary text-primary"}`}><I className="h-5 w-5" aria-hidden /></div>
        <div className="min-w-0"><p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p><p className="truncate text-2xl font-semibold">{value}</p></div>
      </CardContent>
    </Card>
  );
}

function Dashboard() {
  const me = useMe();
  const [days, setDays] = useState(30);
  const fn = useServerFn(getDashboard);
  const q = useQuery({ queryKey: ["dashboard", days], queryFn: () => fn({ data: { days } }) });
  const canCreate = me.role !== "financeiro";
  return (
    <>
      <PageHeader title="Dashboard" description="Dados reais do banco no período selecionado (ambiente de testes)." actions={
        <>
          <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
            <SelectTrigger className="w-40" aria-label="Período"><SelectValue /></SelectTrigger>
            <SelectContent>{[7, 30, 90, 365].map((d) => <SelectItem key={d} value={String(d)}>Últimos {d} dias</SelectItem>)}</SelectContent>
          </Select>
          {canCreate && <Button asChild><Link to="/consultas/nova"><FileSearch className="mr-1 h-4 w-4" />Nova consulta</Link></Button>}
          <Button asChild variant="outline"><Link to="/consultas" search={{ page: 1 }}>Histórico</Link></Button>
        </>
      } />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {q.data.showWallet && <Stat label="Saldo fictício (teste)" value={formatCents(q.data.wallet.saldo - q.data.wallet.reservado)} icon={Wallet} tone="bg-accent text-accent-foreground" />}
            <Stat label="Volume (concluídas)" value={formatCents(q.data.volume)} icon={Wallet} />
            <Stat label="Concluídas" value={q.data.counts.concluidas} icon={CheckCircle2} tone="bg-success/15 text-success" />
            <Stat label="Processando" value={q.data.counts.processando} icon={Hourglass} tone="bg-warning/15 text-warning" />
            <Stat label="Falhas" value={q.data.counts.falhas} icon={XCircle} tone="bg-destructive/10 text-destructive" />
            <Stat label="Em revisão" value={q.data.counts.revisao} icon={AlertTriangle} tone="bg-accent text-accent-foreground" />
          </div>
          {q.data.counts.total === 0 ? (
            <EmptyState title="Nenhuma consulta no período" description="Os gráficos aparecem assim que houver consultas registradas." action={canCreate ? <Button asChild><Link to="/consultas/nova">Fazer consulta de teste</Link></Button> : undefined} />
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader><CardTitle className="text-base">Consultas por dia</CardTitle></CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={q.data.series}><CartesianGrid strokeDasharray="3 3" className="stroke-border" /><XAxis dataKey="dia" tickFormatter={(d: string) => d.slice(8, 10) + "/" + d.slice(5, 7)} fontSize={12} /><YAxis allowDecimals={false} fontSize={12} /><Tooltip /><Bar dataKey="consultas" name="Consultas" fill="var(--chart-1)" radius={[4, 4, 0, 0]} /></BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Por produto</CardTitle></CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={q.data.products} layout="vertical"><XAxis type="number" allowDecimals={false} fontSize={12} /><YAxis type="category" dataKey="nome" width={100} fontSize={12} /><Tooltip /><Bar dataKey="total" name="Consultas" fill="var(--chart-2)" radius={[0, 4, 4, 0]} /></BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}
