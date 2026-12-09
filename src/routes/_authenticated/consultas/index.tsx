import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { useState } from "react";
import { toast } from "sonner";
import { FileDown, RefreshCw, Search } from "lucide-react";
import { getPdfUrl, listConsultations, refreshStatus } from "@/lib/consultas.functions";
import { STATUS_LABELS } from "@/lib/consultation-state";
import { formatCents, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";
import { StatusBadge } from "@/components/app/StatusBadge";
import { useMe } from "@/hooks/use-me";

const search = z.object({
  page: z.number().default(1).catch(1),
  q: z.string().optional(),
  status: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

export const Route = createFileRoute("/_authenticated/consultas/")({
  validateSearch: search,
  head: () => ({ meta: [{ title: "Histórico — TV Consultas" }, { name: "description", content: "Histórico de consultas." }, { property: "og:title", content: "Histórico — TV Consultas" }, { property: "og:description", content: "Histórico de consultas." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Historico,
});

function Historico() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const me = useMe();
  const page = Math.max(1, s.page);
  const fn = useServerFn(listConsultations);
  const refresh = useServerFn(refreshStatus);
  const pdf = useServerFn(getPdfUrl);
  const qc = useQueryClient();
  const [text, setText] = useState(s.q ?? "");
  const params = { page, ...(s.q ? { q: s.q } : {}), ...(s.status ? { status: s.status } : {}), ...(s.from ? { from: s.from } : {}), ...(s.to ? { to: s.to } : {}) };
  const q = useQuery({ queryKey: ["consultas", params], queryFn: () => fn({ data: params }) });
  const upd = useMutation({ mutationFn: (id: string) => refresh({ data: { id } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["consultas"] }); } , onError: (e) => toast.error(e.message) });
  const dl = useMutation({ mutationFn: (id: string) => pdf({ data: { id } }), onSuccess: (r) => { if (r.url) window.open(r.url, "_blank", "noopener"); else toast.warning(r.message); }, onError: (e) => toast.error(e.message) });
  const totalPages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.perPage)) : 1;

  return (
    <>
      <PageHeader title="Histórico" description={me.role === "parceiro" ? "Somente as consultas da sua conta de parceiro." : "Consultas registradas na organização conforme seu papel."} actions={me.role !== "financeiro" ? <Button asChild><Link to="/consultas/nova">Nova consulta</Link></Button> : undefined} />
      <form className="mb-4 grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(e) => { e.preventDefault(); navigate({ to: ".", search: (p) => ({ ...p, page: 1, q: text || undefined }) }); }}>
        <div className="space-y-1.5 lg:col-span-2"><Label htmlFor="busca">Buscar (protocolo ou produto)</Label><div className="flex gap-2"><Input id="busca" value={text} onChange={(e) => setText(e.target.value)} /><Button type="submit" variant="outline" aria-label="Buscar"><Search className="h-4 w-4" /></Button></div></div>
        <div className="space-y-1.5"><Label>Status</Label>
          <Select value={s.status ?? "all"} onValueChange={(v) => navigate({ to: ".", search: (p) => ({ ...p, page: 1, status: v === "all" ? undefined : v }) })}>
            <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos</SelectItem>{Object.entries(STATUS_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5"><Label htmlFor="de">De</Label><Input id="de" type="date" value={s.from ?? ""} onChange={(e) => navigate({ to: ".", search: (p) => ({ ...p, page: 1, from: e.target.value || undefined }) })} /></div>
        <div className="space-y-1.5"><Label htmlFor="ate">Até</Label><Input id="ate" type="date" value={s.to ?? ""} onChange={(e) => navigate({ to: ".", search: (p) => ({ ...p, page: 1, to: e.target.value || undefined }) })} /></div>
      </form>
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.rows.length ? (
        <EmptyState title="Nenhuma consulta encontrada" description="Ajuste os filtros ou faça uma consulta de teste." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Cliente</TableHead><TableHead>Produto</TableHead><TableHead>Documento</TableHead><TableHead>Status</TableHead><TableHead>Protocolo</TableHead><TableHead className="text-right">Preço</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
              <TableBody>
                {q.data.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(r.created_at)}</TableCell>
                    <TableCell>{r.customer_name ?? "—"}</TableCell>
                    <TableCell>{r.product_name}</TableCell>
                    <TableCell className="font-mono text-xs">{r.document_masked}</TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                    <TableCell className="font-mono text-xs">{r.provider_protocol ?? "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{formatCents(r.price_cents)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button asChild size="sm" variant="ghost"><Link to="/consultas/$id" params={{ id: r.id }}>Abrir</Link></Button>
                        {["processing", "ambiguous", "reconciliation_required"].includes(r.status) && r.provider_protocol && <Button size="sm" variant="ghost" aria-label="Atualizar status" disabled={upd.isPending} onClick={() => upd.mutate(r.id)}><RefreshCw className="h-4 w-4" /></Button>}
                        {["success", "no_records"].includes(r.status) && me.role !== "financeiro" && <Button size="sm" variant="ghost" aria-label="Baixar PDF" disabled={dl.isPending} onClick={() => dl.mutate(r.id)}><FileDown className="h-4 w-4" /></Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Paginação">
            <span className="text-muted-foreground">{q.data.total} consulta(s) · página {page} de {totalPages}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => navigate({ to: ".", search: (p) => ({ ...p, page: page - 1 }) })}>Anterior</Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => navigate({ to: ".", search: (p) => ({ ...p, page: page + 1 }) })}>Próxima</Button>
            </div>
          </nav>
        </>
      )}
    </>
  );
}
