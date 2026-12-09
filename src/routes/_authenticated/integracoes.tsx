import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getIntegrationStatus } from "@/lib/admin.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/integracoes")({
  head: () => ({ meta: [{ title: "Integrações — TV Consultas" }, { name: "description", content: "Integrações" }, { property: "og:title", content: "Integrações — TV Consultas" }, { property: "og:description", content: "Integrações" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Integracoes,
});

const KEY: Record<string, string> = { configurada: "Configurada", ausente: "Não configurada", invalida: "Inválida (não é phk_teste_)" };

function Integracoes() {
  const fn = useServerFn(getIntegrationStatus);
  const q = useQuery({ queryKey: ["integracoes"], queryFn: () => fn() });
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <>
      <PageHeader title="Integrações" description="Fornecedores de dados e integrações futuras." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Partner Hub</CardTitle></CardHeader><CardContent>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Base</dt><dd className="break-all font-mono text-xs">{d.baseUrl}</dd>
            <dt className="text-muted-foreground">Ambiente ativo</dt><dd>Teste (sandbox)</dd>
            <dt className="text-muted-foreground">Chave de teste</dt><dd>{KEY[d.keys.test]}</dd>
            <dt className="text-muted-foreground">Produção</dt><dd>Desabilitada (bloqueada no banco)</dd>
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">A chave fica apenas no servidor; nunca é exibida aqui.</p>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">CRM (futuro)</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground space-y-2">
          <p>Não implementado. Nenhuma chamada ao CRM existente é feita.</p>
          <p>Contrato previsto (ver README): autenticação servidor-a-servidor, webhooks assinados e idempotentes, escopos e mapeamento de organização. Até lá, uso real permanece bloqueado.</p>
        </CardContent></Card>
      </div>
    </>
  );
}
