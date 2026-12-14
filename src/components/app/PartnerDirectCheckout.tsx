import {useEffect,useRef,useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {DocumentInput} from "@/components/app/DocumentInput";
import {Checkbox} from "@/components/ui/checkbox";
import {formatCents} from "@/lib/format";
import {parseDocument} from "@/lib/documents";
import {isSandboxFixture} from "@/lib/sandbox-fixtures";
import {downloadInstitutionalReport} from "@/lib/institutional-report-download";
import {GROUP_LOGO_DATA_URL} from "@/lib/group-brand";
import {getPartnerDirectAvailability,createPartnerDirectOrder,listPartnerDirectOrders,getPartnerDirectOrder,advancePartnerDirectOrder,resumePartnerDirectOrder} from "@/lib/partner-direct.functions";
const labels:Record<string,string>={awaiting_payment:"Aguardando Pix",paid:"Pagamento confirmado",processing:"Consultando bases",completed:"Diagnóstico pronto",review:"Em revisão",expired:"Expirado",reversed:"Pagamento revertido"};
const terminal=["completed","review","expired","reversed"];
type Product={slug:string;nome:string;sale_price_cents:number|null;pede_autorizacao:boolean;active:boolean;documentos:string[]};
export function PartnerDirectCheckout({products,userKey}:{products:readonly Product[];userKey:string}){
 const availFn=useServerFn(getPartnerDirectAvailability),create=useServerFn(createPartnerDirectOrder),historyFn=useServerFn(listPartnerDirectOrders),get=useServerFn(getPartnerDirectOrder),advance=useServerFn(advancePartnerDirectOrder),resume=useServerFn(resumePartnerDirectOrder),qc=useQueryClient();
 const avail=useQuery({queryKey:["partner-direct-availability",userKey],queryFn:()=>availFn()});
 const history=useQuery({queryKey:["partner-direct-history",userKey],queryFn:()=>historyFn(),enabled:avail.data?.enabled===true});
 const [slug,setSlug]=useState(""),[document,setDocument]=useState(""),[auth,setAuth]=useState(false),[confirmed,setConfirmed]=useState(false),[attempt,setAttempt]=useState(()=>crypto.randomUUID()),[orderId,setOrderId]=useState("");
 const locked=useRef(false);
 useEffect(()=>{const id=new URLSearchParams(window.location.search).get("pedido");if(id&&/^[0-9a-f-]{36}$/i.test(id))setOrderId(id);},[]);
 const order=useQuery({queryKey:["partner-direct-order",userKey,orderId],queryFn:()=>get({data:{id:orderId}}),enabled:!!orderId});
 const state=order.data?.status;
 const refresh=useMutation({mutationFn:()=>advance({data:{id:orderId}}),onSuccess:r=>{qc.setQueryData(["partner-direct-order",userKey,r.id],r);void qc.invalidateQueries({queryKey:["partner-direct-history",userKey]});}});
 useEffect(()=>{
  if(!orderId||!state||terminal.includes(state)||!avail.data?.enabled)return;
  let stopped=false,timer:ReturnType<typeof setTimeout>;
  const tick=async()=>{try{await refresh.mutateAsync();}catch{/* persisted order remains authoritative */}if(!stopped)timer=setTimeout(tick,6500);};
  timer=setTimeout(tick,1200);return()=>{stopped=true;clearTimeout(timer);};
 },[orderId,state,avail.data?.enabled]);
 const choices=products.filter(p=>["diagnostico-seis-bases","rating"].includes(p.slug)&&p.active&&p.sale_price_cents!==null&&p.documentos.includes("cpf"));
 const product=choices.find(p=>p.slug===slug),parsed=parseDocument(document);
 const ready=Boolean(avail.data?.enabled&&product&&parsed?.type==="cpf"&&isSandboxFixture(parsed.canonical)&&confirmed&&(!product.pede_autorizacao||auth));
 const buy=useMutation({mutationFn:async()=>{if(!ready||!parsed||!product||product.sale_price_cents===null)throw Error("Confira os dados.");return create({data:{slug:product.slug as "diagnostico-seis-bases"|"rating",document:parsed.canonical,price:product.sale_price_cents,attempt,authorization:auth,confirm:true}});},onSuccess:r=>{setOrderId(r.id);window.history.replaceState(null,"","/consultas/nova?pedido="+r.id);if(r.url)window.location.assign(r.url);},onError:()=>toast.error("Pagamento não confirmado. Consulte o histórico ou repita a mesma solicitação."),onSettled:()=>{locked.current=false;void qc.invalidateQueries({queryKey:["partner-direct-history",userKey]});}});
 const resumePay=useMutation({mutationFn:()=>resume({data:{id:orderId}}),onSuccess:r=>{if(r.url)window.location.assign(r.url);else void order.refetch();},onError:()=>toast.error("Não foi possível retomar o pagamento.")});
 const reset=()=>{setAttempt(crypto.randomUUID());setConfirmed(false);setAuth(false);};
 if(!avail.data?.enabled&&!orderId)return null;
 return <section className="rounded-2xl border border-gold/30 bg-card p-5 space-y-4">
  <div><h2 className="text-xl font-semibold">Comprar diagnóstico direto via Pix</h2><p className="text-sm text-muted-foreground">Pagamento único, sem recarga da carteira. Ambiente de teste — nenhum dinheiro real.</p></div>
  {!orderId&&avail.data?.enabled&&<fieldset disabled={buy.isPending} className="space-y-3">
   <div className="flex flex-wrap gap-2">{choices.map(p=><Button key={p.slug} variant={slug===p.slug?"default":"outline"} onClick={()=>{setSlug(p.slug);reset();}}>{p.nome} · {formatCents(p.sale_price_cents)}</Button>)}</div>
   {product&&<><DocumentInput value={document} onChange={v=>{setDocument(v);reset();}} label="CPF de teste"/>
   {product.pede_autorizacao&&<label className="flex gap-2 text-sm"><Checkbox checked={auth} onCheckedChange={v=>{setAuth(v===true);setAttempt(crypto.randomUUID());}}/>Confirmo a autorização exigida no ambiente de teste.</label>}
   <label className="flex gap-2 text-sm"><Checkbox checked={confirmed} onCheckedChange={v=>setConfirmed(v===true)}/>Confirmo o pagamento de teste de {formatCents(product.sale_price_cents)}.</label>
   <Button disabled={!ready||buy.isPending} onClick={()=>{if(!locked.current){locked.current=true;buy.mutate();}}}>Pagar com Pix de teste</Button></>}
  </fieldset>}
  {orderId&&<div className="space-y-3"><Button variant="ghost" onClick={()=>{setOrderId("");setSlug("");setDocument("");reset();window.history.replaceState(null,"","/consultas/nova");}}>Voltar aos pedidos</Button>
   {order.isLoading&&<p>Carregando pedido…</p>}{order.error&&<p role="alert">Pedido indisponível.</p>}
   {order.data&&<><p className="font-semibold">{order.data.product} · {formatCents(order.data.price)}</p><p>{labels[order.data.status]??order.data.status} · {order.data.complete}/{order.data.total} consultas</p>
   {order.data.items.map(i=><p key={i.name} className="text-sm">{i.name} — {i.status}</p>)}
   {state==="awaiting_payment"&&<Button disabled={resumePay.isPending||!avail.data?.enabled} onClick={()=>resumePay.mutate()}>Retomar Pix</Button>}
   {order.data.report&&<Button onClick={()=>{const r=order.data?.report;if(r)void downloadInstitutionalReport(r,GROUP_LOGO_DATA_URL,orderId).catch(()=>toast.error("Não foi possível gerar o PDF."));}}>Baixar relatório PDF</Button>}</>}
  </div>}
  {!orderId&&history.data?.length?<div className="space-y-2"><h3 className="font-semibold">Pedidos Pix</h3>{history.data.map(o=><Button key={o.id} variant="outline" className="h-auto whitespace-normal text-left mr-2" onClick={()=>{setOrderId(o.id);window.history.replaceState(null,"","/consultas/nova?pedido="+o.id);}}>{o.product_name} · {labels[o.status]??o.status} · {formatCents(o.price_cents)}</Button>)}</div>:null}
 </section>;
}
