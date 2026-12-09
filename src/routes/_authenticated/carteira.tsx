import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { creditTestWallet, getWallets } from "@/lib/carteira.functions";
import { formatCents, formatDateTime } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/carteira")({
  head: () => ({ meta: [{ title: "Carteira — TV Consultas" }, { name: "description", content: "Carteira" }, { property: "og:title", content: "Carteira — TV Consultas" }, { property: "og:description", content: "Carteira" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Carteira,
});

const ENTRY: Record<string, string> = { credit_test: "Crédito fictício", reserve: "Reserva", settle: "Débito", release: "Liberação" };

function Carteira() {
  const me = useMe();
  const fn = useServerFn(getWallets);
  const credit = useServerFn(creditTestWallet);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["carteira"], queryFn: () => fn() });
  const c = useMutation({ mutationFn: (walletId: string) => credit({ data: { walletId, amountCents: 10000 } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["carteira"] }); }, onError: (e) => toast.error(e.message) });
  return (
    <>
      <PageHeader title="Carteira" description="Carteiras de TESTE fictícias, separadas do saldo do fornecedor. Recargas reais (PIX/gateway) e integração com o CRM ainda não existem." />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.wallets.length ? <EmptyState title="Nenhuma carteira" /> : (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {q.data.wallets.map((w) => (
              <Card key={w.id}>
                <CardHeader><CardTitle className="text-base">{w.partner_name ?? "Equipe interna"} <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-xs font-normal text-accent-foreground">{w.is_fictitious ? "Fictícia · teste" : w.environment}</span></CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="text-2xl font-semibold">{formatCents(w.balance_cents - w.reserved_cents)}</p>
                  <p className="text-muted-foreground">Saldo {formatCents(w.balance_cents)} · Reservado {formatCents(w.reserved_cents)}</p>
                  {me.role === "admin" && w.is_fictitious && <Button size="sm" variant="outline" className="mt-2" disabled={c.isPending} onClick={() => c.mutate(w.id)}>Adicionar R$ 100,00 fictícios</Button>}
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Livro-razão (imutável)</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {!q.data.ledger.length ? <p className="text-sm text-muted-foreground">Sem movimentações.</p> : (
                <Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Tipo</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Saldo após</TableHead><TableHead className="text-right">Reservado após</TableHead></TableRow></TableHeader>
                  <TableBody>{q.data.ledger.map((l) => (
                    <TableRow key={l.id}><TableCell className="whitespace-nowrap">{formatDateTime(l.created_at)}</TableCell><TableCell>{ENTRY[l.entry_type] ?? l.entry_type}</TableCell><TableCell className="text-right">{formatCents(l.amount_cents)}</TableCell><TableCell className="text-right">{formatCents(l.balance_after)}</TableCell><TableCell className="text-right">{formatCents(l.reserved_after)}</TableCell></TableRow>
                  ))}</TableBody></Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
