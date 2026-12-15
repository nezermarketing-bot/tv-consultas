import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, AlertTriangle, Wallet, Plus, Star } from "lucide-react";
import { ProductIcon } from "@/components/app/ProductIcon";
import { createConsultation, type CreateResult } from "@/lib/consultas.functions";
import { listCatalog } from "@/lib/catalogo.functions";
import { getWallets } from "@/lib/carteira.functions";
import { checkProductionSupplier } from "@/lib/admin.functions";
import { FINALIDADES, formatCents, type Finalidade } from "@/lib/format";
import { formatDocumentInput, parseDocument } from "@/lib/documents";
import { SANDBOX_FIXTURES, isSandboxFixture } from "@/lib/sandbox-fixtures";
import { useMe } from "@/hooks/use-me";
import { DocumentInput } from "@/components/app/DocumentInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { EmptyState, ErrorState, LoadingState, SandboxBadge } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/consultas/nova")({
  head: () => ({ meta: [{ title: "Central de Consultas — TV Consultas" }, { name: "description", content: "Escolha a consulta e informe o documento." }] }),
  component: NovaConsulta,
});

function NovaConsulta() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useMe();
  const catFn = useServerFn(listCatalog);
  const walletFn = useServerFn(getWallets);
  const create = useServerFn(createConsultation);
  const catalog = useQuery({ queryKey: ["catalogo"], queryFn: () => catFn(), enabled: me.role !== "financeiro" });
  const wallets = useQuery({ queryKey: ["carteira"], queryFn: () => walletFn(), enabled: me.role !== "operador" && me.role !== "financeiro" });
  const [document, setDocument] = useState("");
  const [slug, setSlug] = useState("");
  const [finalidade, setFinalidade] = useState<Finalidade>("analise_credito");
  const [desc, setDesc] = useState("");
  const [autorizacao, setAutorizacao] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reconsulta, setReconsulta] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const sending = useRef(false);
  // Order, copy and visibility come from the channel view on the server (no hard-coded rank).
  const products = catalog.data ?? [];
  const product = products.find(p => p.slug === slug);
  const parsed = parseDocument(document);
  const wallet = wallets.data?.wallets.find(w => w.environment === "test" && w.partner_account_id === (me.role === "parceiro" ? me.partnerAccountId : null));
  const saldo = wallet ? Number(wallet.balance_cents)-Number(wallet.reserved_cents) : null;
  const ready = Boolean(parsed && isSandboxFixture(parsed.canonical) && product?.active && product.sale_price_cents != null && product.documentos.includes(parsed.type) && (finalidade !== "outra" || desc.trim()) && (!product.pede_autorizacao || autorizacao) && (saldo === null || saldo >= product.sale_price_cents));
  const m = useMutation({
    mutationFn: (confirmReconsulta: boolean) => {
      if (!product || product.sale_price_cents === null || !parsed || !ready) throw new Error("Confira documento, preço e finalidade.");
      return create({ data: { idempotencyKey: idemKey, document: parsed.canonical, productSlug: product.slug, expectedPriceCents: product.sale_price_cents, finalidade, ...(finalidade === "outra" ? { finalidadeDescricao: desc.trim() } : {}), autorizacaoConfirmada: autorizacao, confirmCharge: true, confirmReconsulta } });
    },
    onSuccess: (r: CreateResult) => {
      if (r.kind === "needs_reconsulta_confirm") { setReconsulta(r.message); return; }
      if (r.kind === "error") { toast.error(r.message); setIdemKey(crypto.randomUUID()); qc.invalidateQueries({queryKey:["catalogo"]}); qc.invalidateQueries({queryKey:["carteira"]}); return; }
      qc.invalidateQueries({queryKey:["carteira"]});
      qc.invalidateQueries({queryKey:["dashboard"]});
      toast.success(r.message);
      navigate({ to: "/consultas/$id", params: { id: r.id } });
    },
    onError: () => toast.error("Não foi possível confirmar a resposta. Tente novamente com a mesma solicitação ou consulte o histórico."),
    onSettled: () => { sending.current = false; },
  });
  function submit(repeat: boolean) {
    if (sending.current || !ready) return;
    sending.current = true;
    m.mutate(repeat);
  }
  function choose(next: string) {
    setSlug(next); setDocument(""); setFinalidade("analise_credito"); setDesc(""); setAutorizacao(false); setIdemKey(crypto.randomUUID());
  }
  if (me.role === "financeiro") return <Navigate to="/dashboard" />;
  if (catalog.isLoading) return <LoadingState />;
  if (catalog.error) return <ErrorState error={catalog.error} onRetry={() => catalog.refetch()} />;

  return (
    <div className="space-y-7">
      {!product ? <>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="font-sans text-3xl font-semibold tracking-tight">Central de Consultas</h1><p className="mt-1 text-muted-foreground">Escolha a consulta. O valor só sai do seu saldo depois que você confirmar.</p></div><SandboxBadge /></div>
        {me.role === "admin" && <OfficeSupplierStatus />}
        {me.role !== "operador" && <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5"><div className="flex items-center gap-4"><span className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-gold"><Wallet className="size-5" /></span><div><p className="text-sm text-muted-foreground">Seu saldo de teste</p><p className="text-2xl font-semibold">{wallets.isLoading ? "Carregando…" : saldo === null ? "Indisponível" : formatCents(saldo)}</p></div></div><Button asChild className="bg-gold text-gold-foreground hover:bg-gold/90"><Link to="/carteira"><Plus className="size-4" /> Carteira / créditos</Link></Button></div>}
        {!products.length ? <EmptyState title="Catálogo vazio" description="Aguardando sincronização dos produtos do fornecedor." action={me.role==="admin"?<Button asChild><Link to="/catalogo">Sincronizar catálogo</Link></Button>:undefined}/> :
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {products.map(p => { const available=p.active&&p.sale_price_cents!=null; return (
              <article key={p.id} className="flex min-h-52 flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-gold/60">
                <div className="flex items-start justify-between gap-2"><span className="flex items-center gap-2"><span className="rounded-xl border border-gold/30 bg-gold/10 p-2.5 text-gold"><ProductIcon icon={p.icon} name={p.nome} className="size-5" /></span>{p.featured&&<span className="inline-flex items-center gap-1 rounded-full border border-gold/40 px-2 py-0.5 text-xs text-gold"><Star className="size-3"/>Destaque</span>}</span><span className={available?"rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-xs text-success":"rounded-full border px-2 py-0.5 text-xs text-muted-foreground"}>{available?"Disponível":p.active?"Sem preço":"Indisponível"}</span></div>
                <h2 className="mt-4 font-sans text-lg font-semibold">{p.nome}</h2><p className="mt-1 flex-1 text-sm leading-relaxed text-muted-foreground">{p.descricao || p.documentos.join(" / ").toUpperCase()}</p>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2"><span className="text-xl font-bold text-gold">{p.sale_price_cents==null?"—":formatCents(p.sale_price_cents)}</span><Button className="bg-gold text-gold-foreground hover:bg-gold/90" disabled={!available} onClick={()=>choose(p.slug)}>Consultar <ArrowRight className="size-4"/></Button></div>
              </article>);
            })}
          </div>}
      </> : <>
        <Button variant="ghost" className="-ml-3 text-muted-foreground" disabled={m.isPending} onClick={()=>choose("")}><ArrowLeft className="size-4"/>Central de Consultas</Button>
        <div className="flex items-start gap-4"><div className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-gold"><ProductIcon icon={product.icon} name={product.nome} className="size-7"/></div><div><h1 className="font-sans text-3xl font-semibold">{product.nome}</h1><p className="mt-2 max-w-3xl text-muted-foreground">{product.descricao}</p></div></div>
        <div className="rounded-2xl border bg-card p-5 sm:p-8">
          <fieldset disabled={m.isPending} className="space-y-5">
            <DocumentInput value={document} onChange={v=>{setDocument(v);setIdemKey(crypto.randomUUID());}} label={product.documentos.length===1?product.documentos[0]!.toUpperCase():"CPF ou CNPJ"}/>
            {parsed && !product.documentos.includes(parsed.type) && <p className="text-sm text-destructive">Este produto não aceita {parsed.type.toUpperCase()}.</p>}
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Documentos de teste (sandbox)</summary><div className="mt-2 flex flex-wrap gap-2">{SANDBOX_FIXTURES.map(f=><Button key={f.canonical} size="sm" variant="outline" type="button" onClick={()=>setDocument(formatDocumentInput(f.canonical))}>{f.label}</Button>)}</div></details>
            {parsed && !isSandboxFixture(parsed.canonical) && <p className="text-sm text-warning">Use somente documentos fictícios de teste; produção está bloqueada.</p>}
            <div className="space-y-2"><Label>Finalidade da consulta</Label><Select value={finalidade} onValueChange={v=>setFinalidade(v as Finalidade)}><SelectTrigger aria-label="Finalidade da consulta"><SelectValue/></SelectTrigger><SelectContent>{(Object.keys(FINALIDADES) as Finalidade[]).map(k=><SelectItem key={k} value={k}>{FINALIDADES[k]}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">A finalidade informada fica registrada no histórico da consulta.</p></div>
            {finalidade==="outra"&&<div className="space-y-2"><Label htmlFor="desc">Descreva a finalidade</Label><Textarea id="desc" maxLength={200} value={desc} onChange={e=>setDesc(e.target.value)}/></div>}
            {product.pede_autorizacao&&<label className="flex items-start gap-3 text-sm"><Checkbox checked={autorizacao} onCheckedChange={v=>setAutorizacao(v===true)}/><span>Confirmo a autorização exigida para esta consulta de teste.</span></label>}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-5"><div><span className="text-muted-foreground">Valor: </span><strong className="text-2xl text-gold">{formatCents(product.sale_price_cents)}</strong>{saldo!==null&&product.sale_price_cents!==null&&saldo<product.sale_price_cents&&<p className="text-sm text-destructive">Saldo insuficiente.</p>}</div><Button size="lg" className="bg-gold text-gold-foreground hover:bg-gold/90" disabled={!ready||m.isPending} onClick={()=>setConfirmOpen(true)}>{m.isPending?"Enviando…":"Continuar"}</Button></div>
          </fieldset>
        </div>
      </>}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Confirmar consulta</AlertDialogTitle><AlertDialogDescription>{product?.nome} · {parsed?.display} · {FINALIDADES[finalidade]}. Será reservado {formatCents(product?.sale_price_cents)} da carteira fictícia de teste. Nenhum dinheiro real será movimentado.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={!ready||m.isPending} onClick={()=>submit(false)}>Confirmar consulta</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={reconsulta!==null} onOpenChange={o=>!o&&setReconsulta(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle className="flex items-center gap-2"><AlertTriangle className="size-5 text-warning"/>Reconsulta cobrada</AlertDialogTitle><AlertDialogDescription>{reconsulta} Deseja confirmar uma nova cobrança?</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={!ready||m.isPending} onClick={()=>{setReconsulta(null);submit(true);}}>Consultar novamente</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

/** Existing read-only preflight. The backend enforces admin access and does not submit consultations. */
function OfficeSupplierStatus() {
  const me = useMe();
  const load = useServerFn(checkProductionSupplier);
  const q = useQuery({queryKey:["office-supplier-readiness",me.orgId,me.userId],queryFn:()=>load(),enabled:false,retry:false,staleTime:0});
  const d=q.data;
  return <section className="space-y-4 rounded-2xl border border-gold/30 bg-card p-5" aria-label="Operação interna do escritório">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="font-semibold">Operação interna · saldo comercial do fornecedor</h2><p className="mt-1 text-sm text-muted-foreground">Saldo pré-abastecido na Partner Hub, separado da carteira fictícia abaixo. Consulta de saldo e catálogo não gera cobrança.</p></div>
      <Button variant="outline" disabled={q.isFetching} onClick={()=>void q.refetch()}>{q.isFetching?"Validando…":"Verificar saldo real"}</Button>
    </div>
    {q.isError || (d && !d.ok) ? <p role="alert" className="text-sm text-destructive">Não foi possível confirmar o saldo comercial. Nenhum valor estimado será exibido.</p> : d?.ok && !q.isFetching ? <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Saldo informado pelo fornecedor</p><strong className="text-xl">{formatCents(d.balanceCents)}</strong></div>
      {([["D6",d.d6],["Rating",d.rating]] as const).map(([name,item])=><div key={name} className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">{name} · custo informado</p><strong>{item.costCents===null?"Indisponível":formatCents(item.costCents)}</strong><p className="text-xs text-muted-foreground">{item.sufficientBalance?"Saldo suficiente para o custo cotado":"Saldo insuficiente ou não confirmado"}</p></div>)}
    </div>:null}
    <p className="text-sm text-muted-foreground">A Central ainda executa consultas de teste. Consultas reais permanecem restritas à homologação administrativa em Integrações, sujeitas à conciliação de pedidos pendentes. Saldo suficiente não significa produto liberado.</p>
    <Button asChild variant="outline"><Link to="/integracoes">Abrir homologação e integrações <ArrowRight className="size-4"/></Link></Button>
  </section>;
}
