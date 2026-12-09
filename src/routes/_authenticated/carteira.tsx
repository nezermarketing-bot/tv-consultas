import { useEffect, useRef, useState } from "react";
import { ShieldCheck, Wallet, QrCode } from "lucide-react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createTestTopup, listTestTopups, reconcileTopup } from "@/lib/stripe-wallet.functions";
import { TOPUP_MIN, TOPUP_MAX, validTopupAmount } from "@/lib/stripe-wallet-validation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { creditTestWallet, getWallets } from "@/lib/carteira.functions";
import { formatCents, formatDateTime } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/carteira")({
  head: () => ({ meta: [{ title: "Carteira — TV Consultas" }, { name: "description", content: "Carteira" }, { property: "og:title", content: "Carteira — TV Consultas" }, { property: "og:description", content: "Carteira" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Carteira,
});

const ENTRY: Record<string, string> = { credit_test: "Crédito fictício", stripe_credit_test:"Recarga PIX de teste", reserve: "Reserva", settle: "Débito", release: "Liberação" };

function Carteira() {
  const me = useMe();
  const fn = useServerFn(getWallets);
  const credit = useServerFn(creditTestWallet);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["carteira"], queryFn: () => fn() });
  const c = useMutation({ mutationFn: (walletId: string) => credit({ data: { walletId, amountCents: 10000 } }), onSuccess: (r) => { toast.info(r.message); qc.invalidateQueries({ queryKey: ["carteira"] }); }, onError: (e) => toast.error(e.message) });
  return (
    <>
      <PageHeader title="Carteira" description="Créditos de uso exclusivo para consultas. Ambiente de teste — nenhum saldo pode ser sacado ou transferido." />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.wallets.length ? <EmptyState title="Nenhuma carteira" /> : (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {q.data.wallets.map((w) => (
              <Card key={w.id}>
                <CardHeader><CardTitle className="text-base">{w.partner_name ?? "Equipe interna"} <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-xs font-normal text-accent-foreground">{w.is_fictitious ? "Fictícia · teste" : w.environment}</span></CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="text-2xl font-semibold">{formatCents(w.balance_cents - w.reserved_cents)}</p>
                  <p className="text-muted-foreground">Saldo {formatCents(w.balance_cents)} · Reservado {formatCents(w.reserved_cents)}</p>
                  {me.role === "admin" && w.is_fictitious && <Button size="sm" variant="outline" className="mt-2" disabled={c.isPending} onClick={() => c.mutate(w.id)}>Adicionar R$ 100,00 fictícios</Button>}
                </CardContent>
              </Card>
            ))}
          </div>
          {(me.role==="admin"||me.role==="financeiro"||me.role==="parceiro")&&<TestTopups/>}
          <Card>
            <CardHeader><CardTitle className="text-base">Extrato de movimentações</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {!q.data.ledger.length ? <p className="text-sm text-muted-foreground">Sem movimentações.</p> : (
                <Table><TableHeader><TableRow><TableHead>Data</TableHead><TableHead>Tipo</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Saldo após</TableHead><TableHead className="text-right">Reservado após</TableHead></TableRow></TableHeader>
                  <TableBody>{q.data.ledger.map((l) => (
                    <TableRow key={l.id}><TableCell className="whitespace-nowrap">{formatDateTime(l.created_at)}</TableCell><TableCell>{ENTRY[l.entry_type] ?? l.entry_type}</TableCell><TableCell className="text-right">{formatCents(l.amount_cents)}</TableCell><TableCell className="text-right">{formatCents(l.balance_after)}</TableCell><TableCell className="text-right">{formatCents(l.reserved_after)}</TableCell></TableRow>
                  ))}</TableBody></Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

function TestTopups(){
 const me=useMe(),qc=useQueryClient();
 const list=useServerFn(listTestTopups),open=useServerFn(createTestTopup),reconcile=useServerFn(reconcileTopup);
 const q=useQuery({queryKey:["stripe-topups"],queryFn:()=>list(),refetchInterval:15000});
 const [value,setValue]=useState("100");
 const [intent,setIntent]=useState<{amount:number;key:string}|null>(null);
 const lock=useRef(false);
 const storageKey="tv-consultas-topup-"+me.userId;
 useEffect(()=>{try{const raw=sessionStorage.getItem(storageKey);if(raw){const x=JSON.parse(raw) as {amount:number;key:string};if(validTopupAmount(x.amount)&&typeof x.key==="string"){setIntent(x);setValue((x.amount/100).toFixed(2).replace(".",","));}}}catch{}},[storageKey]);
 const amount=Math.round(Number(value.replace(",","."))*100);
 const m=useMutation({mutationFn:async(x:{amount:number;key:string})=>open({data:{amount:x.amount,attempt:x.key}}),onSuccess:r=>{window.location.assign(r.url);},onError:()=>toast.error("Não foi possível abrir o pagamento. A mesma intenção será reutilizada na próxima tentativa."),onSettled:()=>{lock.current=false;void qc.invalidateQueries({queryKey:["stripe-topups"]});}});
 const check=useMutation({mutationFn:(id:string)=>reconcile({data:{id}}),onSuccess:r=>{toast.info(r.credited?"Recarga de teste confirmada.": "Situação: "+(labels[r.status]??r.status));void qc.invalidateQueries({queryKey:["stripe-topups"]});void qc.invalidateQueries({queryKey:["carteira"]});},onError:()=>toast.error("Conciliação indisponível ou pagamento em revisão.")});
 const labels:Record<string,string>={pending:"Pendente",paid:"Confirmada",expired:"Expirada",disputed:"Contestada",review:"Em revisão"};
 function buy(){
  if(lock.current||m.isPending||!q.data?.enabled||!validTopupAmount(amount))return;
  const x=intent??{amount,key:crypto.randomUUID()};
  if(x.amount!==amount)return;
  lock.current=true;setIntent(x);try{sessionStorage.setItem(storageKey,JSON.stringify(x));}catch{}m.mutate(x);
 }
 return <Card className="overflow-hidden">
  <CardHeader className="border-b border-border"><div className="flex items-center gap-3"><Wallet className="size-6 text-gold"/><div><CardTitle className="font-serif text-xl">Créditos pré-pagos</CardTitle><p className="mt-1 text-xs text-muted-foreground">PIX via Stripe · ambiente de teste · sem saque</p></div></div></CardHeader>
  <CardContent className="space-y-5 pt-6">
   {q.isLoading?<LoadingState/>:q.error?<ErrorState error={q.error} onRetry={()=>q.refetch()}/>:<>
    {me.role==="parceiro"&&<div className="space-y-4">
     {!q.data?.enabled&&<p className="rounded-lg border border-gold/30 bg-accent p-3 text-sm">Checkout de teste aguardando configuração segura da Stripe. Nenhum pagamento real está habilitado.</p>}
     <fieldset disabled={Boolean(intent)||m.isPending||!q.data?.enabled} className="space-y-3">
      <Label>Selecione o valor</Label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[50,100,250,500,1000,5000].map(v=><Button type="button" key={v} variant={amount===v*100?"default":"outline"} onClick={()=>setValue(String(v))}>{formatCents(v*100)}</Button>)}</div>
      <Label htmlFor="topup-value">Valor personalizado (R$)</Label><Input id="topup-value" inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)} placeholder="100,00"/>
     </fieldset>
     <p className="text-xs text-muted-foreground">De {formatCents(TOPUP_MIN)} a {formatCents(TOPUP_MAX)} por recarga de teste. O saldo só é creditado após confirmação do pagamento.</p>
     <div className="flex flex-wrap items-center gap-3"><Button disabled={!validTopupAmount(amount)||!q.data?.enabled||m.isPending} onClick={buy}><QrCode className="size-4"/>{m.isPending?"Abrindo checkout…":intent?"Retomar recarga de teste":"Comprar créditos de teste"}</Button>{intent&&<Button variant="outline" disabled={m.isPending} onClick={()=>{setIntent(null);try{sessionStorage.removeItem(storageKey);}catch{}}}>Nova recarga</Button>}</div>
     <p className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-gold"/>Pagamento processado no checkout seguro da Stripe.</p>
    </div>}
    <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Recarga</TableHead><TableHead>Valor</TableHead><TableHead>Situação</TableHead><TableHead/></TableRow></TableHeader><TableBody>{q.data?.topups.map(t=><TableRow key={t.id}><TableCell className="whitespace-nowrap">{formatDateTime(t.created_at)}</TableCell><TableCell>{formatCents(t.amount_cents)}</TableCell><TableCell>{labels[t.status]??t.status}</TableCell><TableCell>{t.status==="pending"&&q.data.enabled&&<Button size="sm" variant="outline" disabled={check.isPending} onClick={()=>check.mutate(t.id)}>Verificar</Button>}</TableCell></TableRow>)}</TableBody></Table>{!q.data?.topups.length&&<p className="py-3 text-sm text-muted-foreground">Nenhuma recarga de teste registrada.</p>}</div>
   </>}
  </CardContent>
 </Card>;
}
