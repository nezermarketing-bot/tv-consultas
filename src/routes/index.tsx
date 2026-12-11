import {createFileRoute,Link} from "@tanstack/react-router";
import {useEffect,useRef,useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {ArrowRight,ShieldCheck,Layers,LockKeyhole,FileDown,CheckCircle2,Clock3,ScanLine,Mail,RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {BrandLogo} from "@/components/app/Brand";
import {DocumentInput} from "@/components/app/DocumentInput";
import {EmailInput} from "@/components/app/EmailInput";
import {supabase} from "@/integrations/supabase/client";
import {getRetailCatalog} from "@/lib/retail-catalog.functions";
import {createRetailOrder,getRetailOrder,updateRetailOrder,listMyRetailOrders,resumeMyRetailCheckout} from "@/lib/retail-orders.functions";
import {D6_SLUG,D6_MEMBERS} from "@/lib/five-bases";
import {ProductIcon} from "@/components/app/ProductIcon";
import {formatCents} from "@/lib/format";
import {parseDocument,formatDocumentInput} from "@/lib/documents";
import {SANDBOX_FIXTURES,isSandboxFixture} from "@/lib/sandbox-fixtures";
import {downloadInstitutionalReport} from "@/lib/institutional-report-download";
import {GROUP_LOGO_DATA_URL} from "@/lib/group-brand";

export const Route=createFileRoute("/")({head:()=>({meta:[{title:"TV Consultas | Thiago Vieira Group"},{name:"description",content:"Diagnósticos cadastrais e financeiros para o próprio titular, com relatório executivo."}]}),component:Index});
const labels:Record<string,string>={awaiting_payment:"Aguardando confirmação do PIX",paid:"Pagamento confirmado",processing:"Consultando as bases",completed:"Seu diagnóstico está pronto",review:"Diagnóstico em revisão",expired:"Pagamento expirado",reversed:"Pagamento em revisão financeira"};
const terminal=["completed","review","expired","reversed"];

function Index(){
 const qc=useQueryClient(),catalogFn=useServerFn(getRetailCatalog),create=useServerFn(createRetailOrder),get=useServerFn(getRetailOrder),update=useServerFn(updateRetailOrder),historyFn=useServerFn(listMyRetailOrders),resumeFn=useServerFn(resumeMyRetailCheckout);
 const catalog=useQuery({queryKey:["public-catalog"],queryFn:()=>catalogFn()});
 const [identity,setIdentity]=useState<{id:string;email:string}|null>(null),[authReady,setAuthReady]=useState(false),[email,setEmail]=useState(""),[mailSent,setMailSent]=useState(false),[authBusy,setAuthBusy]=useState(false);
 const [slug,setSlug]=useState(""),[document,setDocument]=useState(""),[consent,setConsent]=useState(false),[orderId,setOrderId]=useState("");
 const [attempt,setAttempt]=useState(()=>crypto.randomUUID()),[locked,setLocked]=useState(false),busy=useRef(false);
 useEffect(()=>{
  let live=true;
  const read=async()=>{const {data}=await supabase.auth.getUser();if(live){setIdentity(data.user?.email_confirmed_at&&data.user.email?{id:data.user.id,email:data.user.email}:null);setAuthReady(true);}};
  void read();
  const {data:sub}=supabase.auth.onAuthStateChange(()=>{void read();});
  const id=new URLSearchParams(window.location.search).get("pedido");if(id&&/^[0-9a-f-]{36}$/i.test(id))setOrderId(id);
  return()=>{live=false;sub.subscription.unsubscribe();};
 },[]);
 const products=catalog.data?.products??[]; // order and visibility come from the retail channel view
 const product=products.find(p=>p.slug===slug),parsed=parseDocument(document);
 const ready=Boolean(identity&&catalog.data?.checkoutEnabled&&product?.price_cents!=null&&parsed&&isSandboxFixture(parsed.canonical)&&consent);
 const history=useQuery({queryKey:["retail-history",identity?.id],queryFn:()=>historyFn(),enabled:!!identity});
 const order=useQuery({queryKey:["retail-order",identity?.id,orderId],queryFn:()=>get({data:{id:orderId}}),enabled:!!identity&&!!orderId});
 const state=order.data?.status;
 const resume=useMutation({mutationFn:()=>resumeFn({data:{id:orderId}}),onSuccess:r=>{if(r.url)window.location.assign(r.url);else void order.refetch();},onError:()=>toast.error("Não foi possível retomar este pagamento. Atualize o pedido antes de tentar novamente.")});
 const refresh=useMutation({mutationFn:(id:string)=>update({data:{id}}),onSuccess:r=>{qc.setQueryData(["retail-order",identity?.id,r.id],r);void qc.invalidateQueries({queryKey:["retail-history",identity?.id]});}});
 useEffect(()=>{
  if(!identity||!orderId||!state||terminal.includes(state))return;
  let stopped=false;let timer:ReturnType<typeof setTimeout>;
  const tick=async()=>{try{await refresh.mutateAsync(orderId);}catch{/* persisted state stays unchanged */}if(!stopped)timer=setTimeout(tick,6500);};
  timer=setTimeout(tick,1200);return()=>{stopped=true;clearTimeout(timer);};
 },[identity?.id,orderId,state]);
 const buy=useMutation({mutationFn:async()=>{if(!ready||!product||product.price_cents==null||!parsed)throw Error("Revise os dados.");return create({data:{slug:product.slug,document:parsed.canonical,price:product.price_cents,attempt,confirm:true}});},onSuccess:r=>{setOrderId(r.id);window.history.replaceState(null,"","/?pedido="+r.id);if(r.url)window.location.assign(r.url);else void qc.invalidateQueries({queryKey:["retail-history",identity?.id]});},onError:()=>toast.error("Não foi possível abrir o pagamento. Consulte seus pedidos ou tente a mesma solicitação novamente."),onSettled:()=>{busy.current=false;}});
 async function sendAccess(e:React.FormEvent){
  e.preventDefault();if(authBusy)return;setAuthBusy(true);
  try{const {error}=await supabase.auth.signInWithOtp({email:email.trim().toLowerCase(),options:{emailRedirectTo:window.location.origin+"/",shouldCreateUser:true}});if(error)throw error;setMailSent(true);}catch{toast.error("Não foi possível enviar o acesso. Tente novamente.");}finally{setAuthBusy(false);}
 }
 async function logout(){await supabase.auth.signOut();setIdentity(null);setOrderId("");qc.removeQueries({queryKey:["retail-order"]});qc.removeQueries({queryKey:["retail-history"]});window.history.replaceState(null,"","/");}
 function choose(next:string){if(locked)return;setSlug(next);setAttempt(crypto.randomUUID());setDocument("");setConsent(false);documentScroll("compra");}
 function documentScroll(id:string){window.document.getElementById(id)?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});}
 function backToCatalog(){setOrderId("");setLocked(false);setSlug("");setDocument("");setConsent(false);window.history.replaceState(null,"","/");window.scrollTo(0,0);}
 function openOrder(id:string){setOrderId(id);window.history.replaceState(null,"","/?pedido="+id);documentScroll("acompanhamento");}
 return <div className="premium-public min-h-screen bg-background text-foreground">
  <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8"><BrandLogo className="w-56 sm:w-72"/><div className="flex flex-wrap items-center gap-2">{identity&&<Button variant="ghost" onClick={logout}>Sair</Button>}<Button asChild variant="outline"><Link to="/auth">Área do parceiro</Link></Button></div></header>
  <main className="mx-auto max-w-7xl px-5 sm:px-8">
   {!orderId&&<>
   <section className="relative grid gap-10 pb-16 pt-12 lg:grid-cols-[1.25fr_1fr] lg:items-center lg:py-24">
    <div><p className="text-xs font-semibold uppercase tracking-[.25em] text-gold">Thiago Vieira Group · Inteligência financeira</p><h1 className="mt-6 font-serif text-5xl leading-[1.08] tracking-tight sm:text-7xl">Conheça seu cenário.<br/><span className="text-gold">Decida com clareza.</span></h1><p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">Consulte seus próprios registros cadastrais e financeiros. Um diagnóstico organizado, uma leitura executiva e um relatório institucional para baixar.</p><div className="mt-8 flex flex-wrap gap-3"><Button size="lg" className="bg-gold text-gold-foreground" onClick={()=>documentScroll("produtos")}>Escolher meu diagnóstico <ArrowRight className="size-4"/></Button><Button size="lg" variant="outline" onClick={()=>documentScroll("acompanhamento")}>Acompanhar pedido</Button></div><p className="mt-4 text-xs text-muted-foreground">Ambiente de teste. Nenhum pagamento real ou consulta de documento real está habilitado.</p></div>
    <div className="relative overflow-hidden rounded-3xl border border-gold/30 bg-card p-7 shadow-2xl sm:p-10"><div className="absolute inset-0 bg-gradient-to-br from-gold/10 to-transparent pointer-events-none"/><div className="relative"><ScanLine className="mb-7 size-10 text-gold"/><p className="text-xs font-semibold uppercase tracking-[.2em] text-gold">Diagnóstico integrado</p><h2 className="mt-3 font-sans font-bold text-3xl">Seis bases. Uma visão.</h2><div className="mt-6 space-y-3">{D6_MEMBERS.map(b=><div key={b.slug} className="flex items-center gap-3 rounded-lg border border-border bg-background/50 p-3"><Layers className="size-4 text-gold"/><span>{b.name}</span></div>)}</div><p className="mt-6 text-sm text-muted-foreground">Cinco consultas integradas, incluindo SPC/Serasa em um único retorno e CADIN. Sem somar dívidas potencialmente repetidas.</p></div></div>
   </section>
   <section className="grid gap-4 border-y border-border py-6 sm:grid-cols-3">{[{I:ShieldCheck,t:"Acesso do titular",d:"Verificação do e-mail e acesso privado ao pedido."},{I:LockKeyhole,t:"Checkout protegido",d:"PIX de teste, confirmação independente do navegador."},{I:FileDown,t:"Relatório executivo",d:"Resultado em tela e PDF com identidade institucional."}].map(({I,t,d})=><div key={t} className="flex gap-3 p-3"><I className="size-6 shrink-0 text-gold"/><div><p className="font-semibold">{t}</p><p className="mt-1 text-sm text-muted-foreground">{d}</p></div></div>)}</section>
   <section id="produtos" className="scroll-mt-8 py-16"><p className="text-xs uppercase tracking-[.2em] text-gold">Escolha sua consulta</p><h2 className="mt-3 font-serif text-4xl">Diagnósticos disponíveis</h2><p className="mt-3 text-muted-foreground">Selecione o serviço. A tabela de cliente final é independente da tabela dos parceiros.</p>
    {catalog.isLoading?<p className="mt-6" role="status">Carregando catálogo…</p>:catalog.error?<Button className="mt-6" variant="outline" onClick={()=>catalog.refetch()}>Tentar carregar catálogo</Button>:<div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{products.map(p=><article key={p.id} className={"flex flex-col rounded-2xl border p-6 "+(p.featured||p.slug===D6_SLUG?"border-gold/60 bg-gradient-to-br from-gold/10 to-card":"bg-card border-border")}>{p.icon?<ProductIcon icon={p.icon} name={p.nome} className="mb-5 size-6 text-gold"/>:<Layers className="mb-5 size-6 text-gold"/>}<h3 className="font-serif text-2xl">{p.nome}</h3><p className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">{p.descricao}</p><div className="mt-6 flex flex-wrap items-center justify-between gap-3"><span className="font-semibold text-gold">{p.price_cents==null?"Em breve":formatCents(p.price_cents)}</span><Button disabled={p.price_cents==null||locked} variant={p.featured||p.slug===D6_SLUG?"default":"outline"} onClick={()=>choose(p.slug)}>Selecionar <ArrowRight className="size-4"/></Button></div></article>)}</div>}
   </section>
   <section id="compra" className="scroll-mt-8 pb-14">
    {product&&<div className="mx-auto max-w-3xl rounded-3xl border border-gold/30 bg-card p-6 sm:p-10"><p className="text-xs uppercase tracking-[.2em] text-gold">Seu pedido</p><h2 className="mt-3 font-serif text-3xl">{product.nome}</h2><p className="mt-2 text-xl text-gold">{formatCents(product.price_cents)}</p>
     {!catalog.data?.checkoutEnabled&&<p className="mt-5 rounded-lg border p-4 text-sm">Checkout ainda não habilitado para testes. Nenhum valor será cobrado.</p>}
     {!authReady?<p role="status">Verificando acesso…</p>:!identity?<form onSubmit={sendAccess} className="mt-6 space-y-4"><EmailInput value={email} onChange={setEmail} required/><Button disabled={authBusy||mailSent} type="submit"><Mail className="size-4"/>{mailSent?"Link solicitado":"Confirmar e-mail e continuar"}</Button>{mailSent&&<p role="status" className="text-sm text-muted-foreground">Verifique sua caixa de entrada e retorne pelo link. Depois, selecione o diagnóstico novamente.</p>}</form>:<div className="mt-6 space-y-4"><p className="text-sm text-muted-foreground">Acesso verificado: {identity.email}</p><DocumentInput value={document} onChange={v=>{if(!locked)setDocument(v);}} label="CPF de teste" /><div className="flex flex-wrap gap-2">{SANDBOX_FIXTURES.map(f=><Button key={f.canonical} disabled={locked} size="sm" variant="outline" onClick={()=>setDocument(formatDocumentInput(f.canonical))}>{f.label}</Button>)}</div><label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={consent} disabled={locked} onChange={e=>setConsent(e.target.checked)}/><span>Confirmo que estou usando apenas um documento fictício de teste e compreendo que esta consulta não tem validade real.</span></label><Button className="w-full" size="lg" disabled={!ready||buy.isPending} onClick={()=>{if(busy.current||!ready)return;busy.current=true;setLocked(true);buy.mutate();}}>{buy.isPending?"Preparando pagamento…":locked?"Retomar mesmo pagamento de teste":"Continuar para PIX de teste"}</Button></div>}
    </div>}
   </section>
   </>}
   <section id="acompanhamento" className="scroll-mt-8 border-t border-border py-16">
    {orderId&&<Button variant="ghost" className="mb-5" onClick={backToCatalog}>Voltar ao catálogo</Button>}
    <h2 className="font-serif text-4xl">Acompanhe seu diagnóstico</h2><p className="mt-3 text-muted-foreground">Seu relatório fica disponível somente para o e-mail verificado vinculado ao pedido.</p>
    {!identity&&authReady&&<form onSubmit={sendAccess} className="mt-6 max-w-md space-y-3"><EmailInput value={email} onChange={setEmail} required/><Button type="submit" disabled={authBusy||mailSent}>{mailSent?"Link solicitado":"Acessar meus pedidos"}</Button></form>}
    {identity&&history.data?.length!==0&&<div className="mt-6 grid gap-3 sm:grid-cols-2">{history.data?.map(o=><button key={o.id} className="rounded-xl border bg-card p-4 text-left hover:border-gold" onClick={()=>openOrder(o.id)}><span className="font-semibold">{o.product_name}</span><span className="mt-1 block text-xs text-muted-foreground">{labels[o.status]??o.status}</span></button>)}</div>}
    {orderId&&identity&&<div className="mt-8 overflow-hidden rounded-3xl border border-gold/30 bg-card p-6 sm:p-10">
     {order.isLoading?<p role="status">Localizando pedido…</p>:order.error?<p>Pedido indisponível para este acesso. Verifique seu e-mail.</p>:order.data&&<>
      <div className="flex items-start gap-4">{order.data.status==="completed"?<CheckCircle2 className="size-10 text-gold"/>:<Clock3 className="size-10 text-gold motion-safe:animate-pulse"/>}<div><p className="text-xs uppercase tracking-[.2em] text-gold">Pedido registrado · Sandbox</p><h3 className="mt-2 font-serif text-3xl" role="status">{labels[order.data.status]??order.data.status}</h3><p className="mt-2 text-muted-foreground">{order.data.product}</p></div></div>
      <div className="my-6 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Bases concluídas" aria-valuemin={0} aria-valuemax={100} aria-valuenow={order.data.total?Math.round(100*order.data.complete/order.data.total):0}><div className="h-full rounded-full bg-gold transition-all motion-reduce:transition-none" style={{width:(order.data.total?100*order.data.complete/order.data.total:0)+"%"}}/></div>
      <p className="text-sm">{order.data.complete} de {order.data.total} etapas de consulta concluídas</p>
      <div className="mt-5 space-y-2">{order.data.items.map((item,i)=><div key={i} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span>{item.name}</span><span>{["success","no_records"].includes(item.status)?"Concluída":item.status==="failed"||item.status==="ambiguous"?"Em revisão":"Aguardando / processando"}</span></div>)}</div>
      {order.data.status==="awaiting_payment"&&<Button className="mt-5 mr-3" disabled={resume.isPending} onClick={()=>resume.mutate()}>Retomar PIX de teste</Button>}
      {!terminal.includes(order.data.status)&&<Button variant="outline" className="mt-5" disabled={refresh.isPending} onClick={()=>refresh.mutate(orderId)}><RefreshCw className="size-4"/> Atualizar andamento</Button>}
      {order.data.status==="review"&&<p className="mt-5 text-sm text-muted-foreground">O pedido exige conferência. Não refaça o pagamento. Nenhum resultado parcial é apresentado como concluído.</p>}
      {order.data.report&&<div className="mt-8 border-t pt-6"><h3 className="font-serif text-3xl">{order.data.report.verdict?.titulo??"Resultado da consulta"}</h3><p className="mt-3 text-muted-foreground">{order.data.report.verdict?.texto}</p><div className="mt-6 grid gap-3 sm:grid-cols-2">{order.data.report.indicators.map((x,i)=><div key={i} className="rounded-lg border p-4"><p className="text-xs text-muted-foreground">{x.rotulo}</p><p className="mt-1 text-xl font-semibold">{x.valor}</p></div>)}</div>{order.data.report.tables.map((t,i)=><div key={i} className="mt-6 overflow-x-auto"><h4 className="font-semibold">{t.titulo}</h4><table className="mt-3 w-full text-left text-sm"><thead><tr>{t.colunas.map((c,j)=><th key={j} className="border-b p-2 text-gold">{c}</th>)}</tr></thead><tbody>{t.linhas.map((r,j)=><tr key={j}>{r.map((v,k)=><td key={k} className="border-b p-2">{v==null?"—":typeof v==="object"?JSON.stringify(v):String(v)}</td>)}</tr>)}</tbody></table></div>)}<Button className="mt-6 bg-gold text-gold-foreground" onClick={()=>{if(order.data?.report)void downloadInstitutionalReport(order.data.report,GROUP_LOGO_DATA_URL,order.data.id).catch(()=>toast.error("Falha ao gerar PDF."));}}><FileDown className="size-4"/> Baixar relatório premium</Button><p className="mt-3 text-xs text-muted-foreground">Dados fictícios. A entrega por e-mail depende da configuração do serviço de notificações.</p></div>}
     </>}
    </div>}
   </section>
  </main><footer className="mx-auto flex max-w-7xl flex-wrap justify-between gap-4 border-t border-border px-5 py-6 text-xs text-muted-foreground"><span>Thiago Vieira Group · Soluções Financeiras</span><span>Uso restrito à finalidade da consulta · Ambiente de teste</span></footer>
 </div>;
}
