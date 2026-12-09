import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listAudit } from "@/lib/admin.functions";
import { formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/auditoria")({
  head: () => ({ meta: [{ title: "Auditoria — TV Consultas" }, { name: "description", content: "Auditoria" }, { property: "og:title", content: "Auditoria — TV Consultas" }, { property: "og:description", content: "Auditoria" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Auditoria,
});

function Auditoria() {
  const fn = useServerFn(listAudit);
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["auditoria", page], queryFn: () => fn({ data: { page } }) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.perPage)) : 1;
  return (
    <>
      <PageHeader title="Auditoria" description="Registro imutável de ações e acessos (sem documentos completos)." />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} /> : !q.data?.rows.length ? <EmptyState title="Sem eventos" /> : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card"><Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Ação</TableHead><TableHead>Entidade</TableHead><TableHead>Detalhes</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.rows.map((r) => <TableRow key={r.id}><TableCell className="whitespace-nowrap">{formatDateTime(r.created_at)}</TableCell><TableCell className="font-mono text-xs">{r.action}</TableCell><TableCell className="text-xs">{r.entity_type}</TableCell><TableCell className="max-w-md truncate font-mono text-xs">{JSON.stringify(r.metadata)}</TableCell></TableRow>)}</TableBody></Table></div>
          <div className="mt-4 flex justify-end gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button><Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</Button></div>
        </>
      )}
    </>
  );
}
