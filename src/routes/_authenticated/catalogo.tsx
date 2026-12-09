import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { listPartners } from "@/lib/admin.functions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listCatalog, setPrice, syncCatalog } from "@/lib/catalogo.functions";
import { formatCents, formatDateTime } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/catalogo")({
  head: () => ({ meta: [{ title: "Catálogo — TV Consultas" }, { name: "description", content: "Catálogo" }, { property: "og:title", content: "Catálogo — TV Consultas" }, { property: "og:description", content: "Catálogo" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Catalogo,
});

function PriceEditor({ catalogId, current, partnerAccountId }: { catalogId: string; current: number | null; partnerAccountId: string | null }) {
  const fn = useServerFn(setPrice);
  const qc = useQueryClient();
  const [v, setV] = useState(current != null ? (current / 100).toFixed(2).replace(".", ",") : "");
  const m = useMutation({ mutationFn: (cents: number) => fn({ data: { catalogId, partnerAccountId, salePriceCents: cents } }), onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ["catalogo"] }); }, onError: (e) => toast.error(e.message) });
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!v.trim()) { toast.error("Informe um valor."); return; } const n = Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100); if (!Number.isFinite(n) || n < 0) { toast.error("Valor inválido"); return; } m.mutate(n); }}>
      <Input aria-label="Preço de venda em reais" className="w-28" value={v} onChange={(e) => setV(e.target.value)} placeholder="0,00" inputMode="decimal" />
      <Button size="sm" variant="outline" type="submit" disabled={m.isPending}>Salvar</Button>
    </form>
  );
}

function Catalogo() {
  const me = useMe();
  const fn = useServerFn(listCatalog);
  const sync = useServerFn(syncCatalog);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["catalogo"], queryFn: () => fn() });
  const s = useMutation({ mutationFn: () => sync(), onSuccess: (r) => { (r.ok ? toast.success : toast.error)(r.message); qc.invalidateQueries({ queryKey: ["catalogo"] }); }, onError: (e) => toast.error(e.message) });
  const isAdmin = me.role === "admin";
  const [partnerId, setPartnerId] = useState("default");
  const partnersFn = useServerFn(listPartners);
  const partners = useQuery({ queryKey: ["parceiros"], queryFn: () => partnersFn(), enabled: isAdmin });
  return (
    <>
      <PageHeader title="Catálogo" description="Produtos e preços sincronizados do fornecedor (GET /produtos). Nenhum produto é inventado." actions={isAdmin ? <Button onClick={() => s.mutate()} disabled={s.isPending}><RefreshCw className="mr-1 h-4 w-4" />{s.isPending ? "Sincronizando…" : "Sincronizar catálogo"}</Button> : undefined} />
      {isAdmin && <div className="mb-4 space-y-3 rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Configure o preço padrão ou uma tabela individual de revenda. Os valores valem apenas para o sandbox.</p><Select value={partnerId} onValueChange={setPartnerId}><SelectTrigger aria-label="Tabela de preços" className="max-w-sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">Tabela padrão</SelectItem>{partners.data?.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>}
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="Catálogo vazio" description={isAdmin ? "Configure a chave de teste e clique em Sincronizar catálogo." : "Aguardando sincronização pelo administrador."} /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Categoria</TableHead><TableHead>Documentos</TableHead><TableHead>Autorização</TableHead>{isAdmin && <TableHead>Custo fornecedor</TableHead>}<TableHead>Preço de venda</TableHead><TableHead>Sincronizado</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.map((p) => (
              <TableRow key={p.id} className={p.active ? "" : "opacity-50"}>
                <TableCell><p className="font-medium">{p.nome}</p><p className="text-xs text-muted-foreground">{p.descricao}</p></TableCell>
                <TableCell>{p.categoria ?? "—"}</TableCell>
                <TableCell className="uppercase">{p.documentos.join(", ")}</TableCell>
                <TableCell>{p.pede_autorizacao ? "Exigida" : "—"}</TableCell>
                {isAdmin && <TableCell>{formatCents(p.cost_cents)}</TableCell>}
                <TableCell>{isAdmin ? <PriceEditor key={p.id+partnerId} catalogId={p.id} partnerAccountId={partnerId==="default"?null:partnerId} current={partnerId==="default"?p.sale_price_cents:p.partnerPrices.find(x=>x.partner_account_id===partnerId)?.sale_price_cents??null} /> : p.sale_price_cents != null ? formatCents(p.sale_price_cents) : "Não configurado"}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{formatDateTime(p.synced_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
