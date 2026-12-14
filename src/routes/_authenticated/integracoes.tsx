import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getIntegrationStatus, checkProductionSupplier } from "@/lib/admin.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RealSupplierPilot } from "@/components/app/RealSupplierPilot";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/integracoes")({
  head: () => ({ meta: [{ title: "Integrações — TV Consultas" }, { name: "description", content: "Integrações" }, { property: "og:title", content: "Integrações — TV Consultas" }, { property: "og:description", content: "Integrações" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Integracoes,
});

const KEY: Record<string, string> = { configurada: "Configurada", ausente: "Não configurada", invalida: "Inválida (não é phk_teste_)" };

function Integracoes() {
  const fn = useServerFn(getIntegrationStatus);
  const q = useQuery({ queryKey: ["integracoes"], queryFn: () => fn() });
  const preflightFn = useServerFn(checkProductionSupplier);
  const preflight = useQuery({queryKey:["supplier-production-preflight"],queryFn:()=>preflightFn(),enabled:false,retry:false,staleTime:0});
  const money=(c:number|null)=>c===null?"Não disponível":(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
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
        <Card><CardHeader><CardTitle className="text-base">Integração CRM</CardTitle></CardHeader><CardContent className="text-sm text-muted-foreground space-y-2">
          <p>O acesso por sessão assinada do CRM utiliza o mesmo ambiente TV Consultas e o vínculo exclusivo do parceiro.</p>
          <p>A homologação do vínculo em ambiente publicado e a integração financeira ainda precisam ser confirmadas. Nenhum saldo é transferido entre carteiras automaticamente.</p>
        </CardContent></Card>
      </div>
      {d.canRunProductionPreflight && <Card className="mt-6"><CardHeader><CardTitle>Validação do fornecedor — produção</CardTitle></CardHeader><CardContent className="space-y-4 text-sm">
        <p>Verifica exclusivamente catálogo e saldo disponíveis na API comercial, sem consultar documentos, cobrar ou habilitar produção. Configure a chave comercial no cofre do servidor (PARTNER_HUB_PROD_API_KEY).</p>
        <Button onClick={()=>void preflight.refetch()} disabled={preflight.isFetching}>{preflight.isFetching?"Validando…":"Validar D6 e Rating"}</Button>
        {preflight.isError && <p role="alert">Não foi possível validar a integração.</p>}
        {preflight.data && !preflight.data.ok && <p role="alert">Validação pendente: {preflight.data.reason==="credential"?"chave comercial ausente ou inválida":"catálogo ou saldo indisponível na API."}</p>}
        {preflight.data?.ok && <div className="space-y-3">
          <p>Saldo informado pelo fornecedor: <strong>{money(preflight.data.balanceCents)}</strong></p>
          {([["D6",preflight.data.d6],["Rating",preflight.data.rating]] as const).map(([label,group])=><div key={label} className="rounded-lg border p-3 space-y-1"><strong>{label}</strong><p>Custo informado: {money(group.costCents)} · {group.sufficientBalance?"Saldo suficiente para uma consulta":"Saldo insuficiente ou custo não confirmado"}</p><p>Documentos aceitos: {group.documents.join(", ").toUpperCase()||"Não confirmado"}</p>{group.missing.length>0&&<p>Produtos ausentes ou duplicados: {group.missing.join(", ")}</p>}<p>Autorização específica: {group.requiresAuthorization?"exigida pelo fornecedor":"não indicada pelo catálogo"}</p></div>)}
          <p className="text-muted-foreground">Validação somente de leitura. A venda real continua bloqueada.</p>
        </div>}
      </CardContent></Card>}
      {d.canRunProductionPreflight && <RealSupplierPilot quote={preflight.data?.ok?preflight.data:null}/>}
    </>
  );
}
