import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { addAuthorization, createCustomer, listCustomers, revokeAuthorization } from "@/lib/clientes.functions";
import { listPartners } from "@/lib/admin.functions";
import { SANDBOX_FIXTURES } from "@/lib/sandbox-fixtures";
import { FINALIDADES, formatDateTime, type Finalidade } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { DocumentInput } from "@/components/app/DocumentInput";
import { EmailInput } from "@/components/app/EmailInput";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";
import { isAuthorizationActive } from "@/lib/authz";

export const Route = createFileRoute("/_authenticated/clientes")({
  head: () => ({ meta: [{ title: "Clientes — TV Consultas" }, { name: "description", content: "Clientes" }, { property: "og:title", content: "Clientes — TV Consultas" }, { property: "og:description", content: "Clientes" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Clientes,
});

function NovoCliente({ onDone }: { onDone: () => void }) {
  const me = useMe();
  const fn = useServerFn(createCustomer);
  const pFn = useServerFn(listPartners);
  const partners = useQuery({ queryKey: ["parceiros"], queryFn: () => pFn(), enabled: me.role !== "parceiro" });
  const [name, setName] = useState("");
  const [doc, setDoc] = useState("");
  const [email, setEmail] = useState("");
  const [partner, setPartner] = useState("none");
  const [purpose, setPurpose] = useState<Finalidade>("analise_credito");
  const [evidence, setEvidence] = useState("");
  const [expires, setExpires] = useState("");
  const m = useMutation({
    mutationFn: () => fn({ data: { name, document: doc, ...(email ? { email } : {}), ...(partner !== "none" ? { partnerAccountId: partner } : {}), purpose, evidence, ...(expires ? { expiresAt: expires } : {}) } }),
    onSuccess: (r) => { if (r.ok) { toast.success(r.message); onDone(); } else toast.error(r.message); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div className="rounded-md border border-gold/50 bg-accent p-3 text-xs text-accent-foreground">
        Sandbox: use somente documentos de teste do fornecedor — {SANDBOX_FIXTURES.map((f) => f.canonical.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")).join(", ")}. Nunca cadastre pessoas reais.
      </div>
      <div className="space-y-1.5"><Label htmlFor="cn">Nome (identifique como fictício)</Label><Input id="cn" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Cliente fictício (sandbox)" /></div>
      <DocumentInput value={doc} onChange={setDoc} />
      <EmailInput value={email} onChange={setEmail} label="E-mail (opcional)" />
      {me.role !== "parceiro" && (
        <div className="space-y-1.5"><Label>Vínculo com parceiro</Label>
          <Select value={partner} onValueChange={setPartner}><SelectTrigger aria-label="Parceiro"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Equipe interna (sem parceiro)</SelectItem>{(partners.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select>
        </div>
      )}
      <div className="space-y-1.5"><Label>Finalidade autorizada</Label>
        <Select value={purpose} onValueChange={(v) => setPurpose(v as Finalidade)}><SelectTrigger aria-label="Finalidade"><SelectValue /></SelectTrigger>
          <SelectContent>{(Object.keys(FINALIDADES) as Finalidade[]).map((k) => <SelectItem key={k} value={k}>{FINALIDADES[k]}</SelectItem>)}</SelectContent></Select>
      </div>
      <div className="space-y-1.5"><Label htmlFor="ev">Evidência da autorização</Label><Textarea id="ev" required minLength={10} maxLength={500} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Ex.: termo assinado em 01/12, arquivado no processo X" /></div>
      <div className="space-y-1.5"><Label htmlFor="ex">Validade (opcional)</Label><Input id="ex" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></div>
      <Button type="submit" className="w-full" disabled={m.isPending}>{m.isPending ? "Salvando…" : "Cadastrar cliente"}</Button>
    </form>
  );
}

function Clientes() {
  const fn = useServerFn(listCustomers);
  const add = useServerFn(addAuthorization);
  const rev = useServerFn(revokeAuthorization);
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const list = useQuery({ queryKey: ["clientes", q], queryFn: () => fn({ data: q ? { q } : {} }) });
  const inv = () => qc.invalidateQueries({ queryKey: ["clientes"] });
  const revoke = useMutation({ mutationFn: (v: { customerId: string; authorizationId: string }) => rev({ data: v }), onSuccess: (r) => { toast.success(r.message); inv(); }, onError: (e) => toast.error(e.message) });
  const addM = useMutation({ mutationFn: (v: { customerId: string; purpose: Finalidade; evidence: string }) => add({ data: v }), onSuccess: (r) => { toast.success(r.message); inv(); }, onError: (e) => toast.error(e.message) });
  return (
    <>
      <PageHeader title="Clientes" description="Clientes vinculados com autorização documentada por finalidade." actions={
        <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button>Novo cliente</Button></DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Novo cliente</DialogTitle></DialogHeader><NovoCliente onDone={() => { setOpen(false); inv(); }} /></DialogContent></Dialog>
      } />
      <div className="mb-4 max-w-sm"><Label htmlFor="bq" className="sr-only">Buscar por nome</Label><Input id="bq" placeholder="Buscar por nome" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {list.isLoading ? <LoadingState /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState title="Nenhum cliente" description="Cadastre um cliente fictício de sandbox para testar." /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.data.map((c) => (
            <Card key={c.id}><CardContent className="space-y-3 p-5">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <div className="min-w-0"><p className="truncate font-semibold">{c.name}</p><p className="font-mono text-xs text-muted-foreground">{c.document_type.toUpperCase()} {c.document_masked}</p></div>
                {c.is_sandbox && <span className="h-fit rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">Fictício</span>}
              </div>
              <p className="text-xs text-muted-foreground">{c.partner_name ? `Parceiro: ${c.partner_name}` : "Equipe interna"}</p>
              <ul className="space-y-1 text-sm">
                {c.authorizations.map((a) => {
                  const active = isAuthorizationActive(a);
                  return (
                    <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1">
                      <span className={active ? "" : "text-muted-foreground line-through"}>{FINALIDADES[a.purpose as Finalidade]} · desde {formatDateTime(a.granted_at)}</span>
                      {active && <Button variant="ghost" size="sm" onClick={() => revoke.mutate({ customerId: c.id, authorizationId: a.id })}>Revogar</Button>}
                    </li>
                  );
                })}
              </ul>
              <Button variant="outline" size="sm" onClick={() => { const ev = window.prompt("Evidência da nova autorização (análise de crédito):"); if (ev && ev.trim().length >= 10) addM.mutate({ customerId: c.id, purpose: "analise_credito", evidence: ev.trim() }); }}>Adicionar autorização</Button>
            </CardContent></Card>
          ))}
        </div>
      )}
    </>
  );
}
