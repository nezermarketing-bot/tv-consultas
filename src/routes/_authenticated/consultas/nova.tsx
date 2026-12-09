import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { createConsultation, type CreateResult } from "@/lib/consultas.functions";
import { listCustomers } from "@/lib/clientes.functions";
import { listCatalog } from "@/lib/catalogo.functions";
import { FINALIDADES, formatCents, type Finalidade } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { EmptyState, ErrorState, LoadingState, PageHeader, SandboxBadge } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/consultas/nova")({
  head: () => ({ meta: [{ title: "Nova consulta — TV Consultas" }, { name: "description", content: "Solicitar nova consulta." }, { property: "og:title", content: "Nova consulta — TV Consultas" }, { property: "og:description", content: "Solicitar nova consulta." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: NovaConsulta,
});

function NovaConsulta() {
  const navigate = useNavigate();
  const cFn = useServerFn(listCustomers);
  const catFn = useServerFn(listCatalog);
  const create = useServerFn(createConsultation);
  const customers = useQuery({ queryKey: ["clientes", ""], queryFn: () => cFn({ data: {} }) });
  const catalog = useQuery({ queryKey: ["catalogo"], queryFn: () => catFn() });
  const [customerId, setCustomerId] = useState("");
  const [slug, setSlug] = useState("");
  const [finalidade, setFinalidade] = useState<Finalidade | "">("");
  const [desc, setDesc] = useState("");
  const [autorizacao, setAutorizacao] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reconsulta, setReconsulta] = useState<string | null>(null);
  // Uma chave por intenção: repetir o clique não gera nova cobrança.
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  const customer = customers.data?.find((c) => c.id === customerId);
  const products = useMemo(() => (catalog.data ?? []).filter((p) => p.active && (!customer || p.documentos.includes(customer.document_type))), [catalog.data, customer]);
  const product = products.find((p) => p.slug === slug);
  const purposes = customer?.activePurposes ?? [];
  const ready = customer && product && finalidade && product.sale_price_cents != null && purposes.includes(finalidade) && (finalidade !== "outra" || desc.trim().length > 0) && (!product.pede_autorizacao || autorizacao);

  const m = useMutation({
    mutationFn: (confirmReconsulta: boolean) => create({ data: { idempotencyKey: idemKey, customerId, productSlug: slug, finalidade: finalidade as Finalidade, ...(finalidade === "outra" ? { finalidadeDescricao: desc.trim() } : {}), autorizacaoConfirmada: autorizacao, confirmCharge: true, confirmReconsulta } }),
    onSuccess: (r: CreateResult) => {
      if (r.kind === "needs_reconsulta_confirm") { setReconsulta(r.message); return; }
      if (r.kind === "error") { toast.error(r.message); setIdemKey(crypto.randomUUID()); return; }
      toast.success(r.message);
      navigate({ to: "/consultas/$id", params: { id: r.id } });
    },
    onError: (e) => toast.error(e.message),
  });

  if (customers.isLoading || catalog.isLoading) return <LoadingState />;
  if (customers.error || catalog.error) return <ErrorState error={customers.error ?? catalog.error} />;

  return (
    <>
      <PageHeader title="Nova consulta" description="Escolha um cliente com autorização ativa, o produto e a finalidade." actions={<SandboxBadge />} />
      {!customers.data?.length ? (
        <EmptyState title="Nenhum cliente autorizado" description="Cadastre um cliente com vínculo e autorização antes de consultar." action={<Button asChild><Link to="/clientes">Cadastrar cliente</Link></Button>} />
      ) : !catalog.data?.length ? (
        <EmptyState title="Catálogo vazio" description="O administrador precisa sincronizar o catálogo do fornecedor." action={<Button asChild variant="outline"><Link to="/catalogo">Ver catálogo</Link></Button>} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardContent className="space-y-5 p-6">
              <div className="space-y-1.5">
                <Label>Cliente autorizado</Label>
                <Select value={customerId} onValueChange={(v) => { setCustomerId(v); setSlug(""); setFinalidade(""); }}>
                  <SelectTrigger aria-label="Cliente"><SelectValue placeholder="Selecione o cliente" /></SelectTrigger>
                  <SelectContent>{customers.data.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} · {c.document_masked}</SelectItem>)}</SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Não encontrou? <Link to="/clientes" className="underline">Cadastre com vínculo e autorização</Link>.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Produto</Label>
                <Select value={slug} onValueChange={setSlug} disabled={!customer}>
                  <SelectTrigger aria-label="Produto"><SelectValue placeholder={customer ? "Selecione o produto" : "Escolha o cliente primeiro"} /></SelectTrigger>
                  <SelectContent>{products.map((p) => <SelectItem key={p.slug} value={p.slug} disabled={p.sale_price_cents == null}>{p.nome}{p.sale_price_cents == null ? " (sem preço configurado)" : ` · ${formatCents(p.sale_price_cents)}`}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Finalidade</Label>
                <Select value={finalidade} onValueChange={(v) => setFinalidade(v as Finalidade)} disabled={!customer}>
                  <SelectTrigger aria-label="Finalidade"><SelectValue placeholder="Selecione a finalidade" /></SelectTrigger>
                  <SelectContent>{(Object.keys(FINALIDADES) as Finalidade[]).map((k) => <SelectItem key={k} value={k} disabled={!purposes.includes(k)}>{FINALIDADES[k]}{!purposes.includes(k) ? " (sem autorização)" : ""}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {finalidade === "outra" && (
                <div className="space-y-1.5"><Label htmlFor="desc">Descreva a finalidade</Label><Textarea id="desc" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} /><p className="text-xs text-muted-foreground">{desc.length}/200</p></div>
              )}
              {product?.pede_autorizacao && (
                <label className="flex items-start gap-3 rounded-md border border-gold/50 bg-accent/50 p-3 text-sm">
                  <Checkbox checked={autorizacao} onCheckedChange={(v) => setAutorizacao(v === true)} className="mt-0.5" />
                  <span>Confirmo que o titular autorizou expressamente esta consulta e que a evidência está registrada no cadastro.</span>
                </label>
              )}
            </CardContent>
          </Card>
          <Card className="h-fit">
            <CardHeader><CardTitle className="text-base">Resumo e cobrança</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Preço</span><span className="text-lg font-semibold">{product ? formatCents(product.sale_price_cents) : "—"}</span></div>
              <p className="text-xs text-muted-foreground">Sandbox: valor debitado apenas da carteira fictícia de teste. Nenhum dinheiro real é movimentado.</p>
              <Button className="w-full" disabled={!ready || m.isPending} onClick={() => setConfirmOpen(true)}>{m.isPending ? "Enviando…" : "Revisar e confirmar"}</Button>
            </CardContent>
          </Card>
        </div>
      )}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar cobrança</AlertDialogTitle>
            <AlertDialogDescription>Será reservado {formatCents(product?.sale_price_cents)} na carteira de teste para consultar “{product?.nome}” de {customer?.name} ({customer?.document_masked}). Finalidade: {finalidade ? FINALIDADES[finalidade] : ""}.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => m.mutate(false)}>Confirmo a cobrança</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={reconsulta !== null} onOpenChange={(o) => !o && setReconsulta(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-warning" />Reconsulta cobrada</AlertDialogTitle>
            <AlertDialogDescription>{reconsulta} Deseja confirmar uma nova cobrança?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Não consultar</AlertDialogCancel><AlertDialogAction onClick={() => { setReconsulta(null); m.mutate(true); }}>Sim, cobrar novamente</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
