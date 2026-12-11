import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import {getRetailPrices,setRetailPrice} from "@/lib/retail-catalog.functions";
import { listPartners } from "@/lib/admin.functions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listCatalog, listCatalogAdmin, setPrice, syncCatalog } from "@/lib/catalogo.functions";
import { CatalogManager } from "@/components/app/CatalogManager";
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
  const m = useMutation({ mutationFn: (cents: number) => fn({ data: { catalogId, partnerAccountId, salePriceCents: cents } }), onSuccess: (r) => { toast.success(r.message); void qc.invalidateQueries({ queryKey: ["catalogo"] }); void qc.invalidateQueries({ queryKey: ["catalogo-admin"] }); }, onError: (e) => toast.error(e.message) });
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!v.trim()) { toast.error("Informe um valor."); return; } const n = Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100); if (!Number.isFinite(n) || n < 0) { toast.error("Valor inválido"); return; } m.mutate(n); }}>
      <Input aria-label="Preço de venda em reais" className="w-28" value={v} onChange={(e) => setV(e.target.value)} placeholder="0,00" inputMode="decimal" />
      <Button size="sm" variant="outline" type="submit" disabled={m.isPending}>Salvar</Button>
    </form>
  );
}

function RetailPriceEditor({catalogId,current,enabled}:{catalogId:string;current:number|null;enabled:boolean}){
 const fn=useServerFn(setRetailPrice),qc=useQueryClient();
 const [v,setV]=useState(current==null?"":(current/100).toFixed(2).replace(".",","));
 const [active,setActive]=useState(enabled);
 const m=useMutation({mutationFn:()=>{const cents=Math.round(Number(v.replace(/\./g,"").replace(",","."))*100);if(!v.trim()||!Number.isSafeInteger(cents)||cents<100)throw Error("Informe um preço válido.");return fn({data:{catalogId,priceCents:cents,enabled:active}});},onSuccess:r=>{toast.success(r.message);void qc.invalidateQueries({queryKey:["retail-prices"]});void qc.invalidateQueries({queryKey:["public-catalog"]});},onError:e=>toast.error(e.message)});
 return <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();m.mutate();}}><Input aria-label="Preço cliente final" className="w-28" value={v} inputMode="decimal" onChange={e=>setV(e.target.value)} placeholder="0,00"/><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>Exibir</label><Button size="sm" type="submit" disabled={m.isPending}>Salvar</Button></form>;
}
function Catalogo() {
  const me = useMe();
  const isAdmin = me.role === "admin";
  return isAdmin ? <AdminCatalogo /> : <ChannelCatalogo />;
}

function ChannelCatalogo() {
  const fn = useServerFn(listCatalog);
  const q = useQuery({ queryKey: ["catalogo"], queryFn: () => fn() });
  return (
    <>
      <PageHeader title="Catálogo" description="Produtos disponíveis para o seu canal." />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="Catálogo vazio" description="Aguardando sincronização pelo administrador." /> : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Categoria</TableHead><TableHead>Documentos</TableHead><TableHead>Autorização</TableHead><TableHead>Preço de venda</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.map((p) => (
              <TableRow key={p.id} className={p.active ? "" : "opacity-50"}>
                <TableCell><p className="font-medium">{p.nome}</p><p className="text-xs text-muted-foreground">{p.descricao}</p></TableCell>
                <TableCell>{p.categoria ?? "—"}</TableCell>
                <TableCell className="uppercase">{p.documentos.join(", ")}</TableCell>
                <TableCell>{p.pede_autorizacao ? "Exigida" : "—"}</TableCell>
                <TableCell>{!p.active ? "Indisponível" : p.sale_price_cents != null ? formatCents(p.sale_price_cents) : "Não configurado"}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

function AdminCatalogo() {
  const fn = useServerFn(listCatalogAdmin);
  const sync = useServerFn(syncCatalog);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["catalogo-admin"], queryFn: () => fn() });
  const s = useMutation({ mutationFn: () => sync(), onSuccess: (r) => { (r.ok ? toast.success : toast.error)(r.message); for (const k of ["catalogo-admin", "catalogo", "public-catalog"]) void qc.invalidateQueries({ queryKey: [k] }); }, onError: (e) => toast.error(e.message) });
  const [partnerId, setPartnerId] = useState("default");
  const retailFn = useServerFn(getRetailPrices);
  const retail = useQuery({ queryKey: ["retail-prices"], queryFn: () => retailFn() });
  const partnersFn = useServerFn(listPartners);
  const partners = useQuery({ queryKey: ["parceiros"], queryFn: () => partnersFn() });
  return (
    <>
      <PageHeader title="Catálogo" description="Produtos avulsos e diagnósticos compostos. Apresentação por canal e preços independentes para parceiros e clientes finais." actions={<Button onClick={() => s.mutate()} disabled={s.isPending}><RefreshCw className="mr-1 h-4 w-4" />{s.isPending ? "Sincronizando…" : "Sincronizar catálogo"}</Button>} />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="Catálogo vazio" description="Configure a chave de teste e clique em Sincronizar catálogo." /> : (<>
        <CatalogManager rows={q.data} retailPrices={retail.data} />
        <h2 className="mb-2 font-sans text-lg font-semibold">Preços</h2>
        <div className="mb-4 space-y-3 rounded-xl border bg-card p-4"><p className="text-sm text-muted-foreground">Configure a tabela padrão dos parceiros, preços individuais ou a tabela exclusiva do cliente final. Os valores valem apenas para o sandbox.</p><Select value={partnerId} onValueChange={setPartnerId}><SelectTrigger aria-label="Tabela de preços" className="max-w-sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">Parceiros — tabela padrão</SelectItem><SelectItem value="retail">Cliente final — varejo</SelectItem>{partners.data?.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Categoria</TableHead><TableHead>Documentos</TableHead><TableHead>Autorização</TableHead><TableHead>Custo fornecedor</TableHead><TableHead>Preço de venda</TableHead><TableHead>Sincronizado</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.filter((p) => !p.pres.deleted_at).map((p) => (
              <TableRow key={p.id} className={p.active ? "" : "opacity-50"}>
                <TableCell><p className="font-medium">{p.pres.display_name ?? p.nome}</p><p className="text-xs text-muted-foreground">Técnico: {p.nome}</p></TableCell>
                <TableCell>{p.pres.category ?? p.categoria ?? "—"}</TableCell>
                <TableCell className="uppercase">{p.documentos.join(", ")}</TableCell>
                <TableCell>{p.pede_autorizacao ? "Exigida" : "—"}</TableCell>
                <TableCell>{formatCents(p.cost_cents)}</TableCell>
                <TableCell>{partnerId==="retail" ? retail.isLoading?<span>Carregando…</span>:retail.error?<span>Falha ao carregar</span>:<RetailPriceEditor key={p.id+"retail"} catalogId={p.id} current={retail.data?.find(x=>x.catalog_id===p.id)?.price_cents??null} enabled={retail.data?.find(x=>x.catalog_id===p.id)?.enabled??false}/> : <PriceEditor key={p.id+partnerId} catalogId={p.id} partnerAccountId={partnerId==="default"?null:partnerId} current={partnerId==="default"?p.sale_price_cents:p.partnerPrices.find(x=>x.partner_account_id===partnerId)?.sale_price_cents??null} />}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{formatDateTime(p.synced_at)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      </>)}
    </>
  );
}
