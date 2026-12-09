import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getIntegrationStatus, purgeExpired, updateRetention } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações — TV Consultas" }, { name: "description", content: "Configurações" }, { property: "og:title", content: "Configurações — TV Consultas" }, { property: "og:description", content: "Configurações" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Config,
});

function Config() {
  const fn = useServerFn(getIntegrationStatus), up = useServerFn(updateRetention), pg = useServerFn(purgeExpired);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["integracoes"], queryFn: () => fn() });
  const [days, setDays] = useState("");
  useEffect(() => { if (q.data) setDays(String(q.data.retentionDays)); }, [q.data]);
  const m = useMutation({ mutationFn: () => up({ data: { retentionDays: Number(days) } }), onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries({ queryKey: ["integracoes"] }); }, onError: (e) => toast.error(e.message) });
  const p = useMutation({ mutationFn: () => pg(), onSuccess: (r) => toast.info(r.message), onError: (e) => toast.error(e.message) });
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} />;
  return (
    <>
      <PageHeader title="Configurações" description="Retenção e descarte de dados (LGPD: necessidade e finalidade). Isto não garante conformidade jurídica automática." />
      <Card className="max-w-lg"><CardHeader><CardTitle className="text-base">Retenção de resultados</CardTitle></CardHeader><CardContent className="space-y-4">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className="space-y-1.5"><Label htmlFor="ret">Dias de retenção (1–1825)</Label><Input id="ret" type="number" min={1} max={1825} value={days} onChange={(e) => setDays(e.target.value)} className="w-32" /></div>
          <Button type="submit" disabled={m.isPending}>Salvar</Button>
        </form>
        <Button variant="outline" onClick={() => p.mutate()} disabled={p.isPending}>Descartar resultados expirados agora</Button>
      </CardContent></Card>
    </>
  );
}
