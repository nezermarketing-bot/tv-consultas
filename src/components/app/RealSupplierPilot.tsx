import {useEffect,useState,useRef} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Checkbox} from "@/components/ui/checkbox";
import {DocumentInput} from "@/components/app/DocumentInput";
import {parseDocument} from "@/lib/documents";
import {isSandboxFixture} from "@/lib/sandbox-fixtures";
import {formatCents} from "@/lib/format";
import {downloadInstitutionalReport} from "@/lib/institutional-report-download";
import {GROUP_LOGO_DATA_URL} from "@/lib/group-brand";
import {startRealPilot,getRealPilot,progressRealPilot,listRealPilots,inspectRealPilotOrder} from "@/lib/real-pilot.functions";
type Group={costCents:number|null;documents:string[];sufficientBalance:boolean;missing:string[]};
type Quote={d6:Group;rating:Group};
const labels:Record<string,string>={queued:"Aguardando envio",processing:"Consultando fornecedor",completed:"Relatório real disponível",review:"Revisão obrigatória",pending:"Aguardando",submitted:"Enviada",success:"Concluída",no_records:"Nada consta",failed:"Falhou",ambiguous:"A confirmar"};
export function RealSupplierPilot({quote}:{quote:Quote|null}){
 const qc=useQueryClient(),start=useServerFn(startRealPilot),get=useServerFn(getRealPilot),advance=useServerFn(progressRealPilot),list=useServerFn(listRealPilots),inspect=useServerFn(inspectRealPilotOrder);
 const history=useQuery({queryKey:["real-pilot-history"],queryFn:()=>list()});
 const [id,setId]=useState(""),[slug,setSlug]=useState<"diagnostico-seis-bases"|"rating">("diagnostico-seis-bases"),[doc,setDoc]=useState(""),[evidence,setEvidence]=useState(""),[auth,setAuth]=useState(false),[confirm,setConfirm]=useState(false),[attempt,setAttempt]=useState(()=>crypto.randomUUID());
 const [running,setRunning]=useState(false),locked=useRef(false);
 const order=useQuery({queryKey:["real-pilot-order",id],queryFn:()=>get({data:{id}}),enabled:!!id});
 const review=useQuery({queryKey:["real-pilot-review",id],queryFn:()=>inspect({data:{id}}),enabled:false,retry:false});
 const group=slug==="rating"?quote?.rating:quote?.d6,parsed=parseDocument(doc);
 const ready=!!(group?.sufficientBalance&&group.costCents&&parsed&&!isSandboxFixture(parsed.canonical)&&group.documents.includes(parsed.type)&&evidence.trim().length>=10&&auth&&confirm);
 const create=useMutation({mutationFn:()=>{if(!ready||!group?.costCents||!parsed)throw Error("Confira os dados.");return start({data:{slug,document:parsed.canonical,authorizationRef:evidence.trim(),attempt,expectedCost:group.costCents,confirmAuthorization:true,confirmRealCharge:true}});},onSuccess:r=>{setId(r.id);setDoc("");setEvidence("");setAuth(false);setConfirm(false);setRunning(true);void qc.invalidateQueries({queryKey:["real-pilot-history"]});},onError:e=>toast.error(e.message),onSettled:()=>{locked.current=false;}});
 const step=useMutation({mutationFn:()=>advance({data:{id}}),onSuccess:r=>{qc.setQueryData(["real-pilot-order",r.id],r);void qc.invalidateQueries({queryKey:["real-pilot-history"]});if(r.status==="completed"||r.status==="review")setRunning(false);},onError:e=>{setRunning(false);toast.error(e.message);}});
 useEffect(()=>{if(!running||!id||!order.data||!["queued","processing"].includes(order.data.status))return;
 let stopped=false,timer:ReturnType<typeof setTimeout>;
 const tick=async()=>{try{const r=await step.mutateAsync();if(!stopped&&["queued","processing"].includes(r.status))timer=setTimeout(tick,6500);}catch{/* no new POST automatically after error */}};
 timer=setTimeout(tick,500);return()=>{stopped=true;clearTimeout(timer);};
 },[id,running,order.data?.status]);
 const reset=()=>{setAttempt(crypto.randomUUID());setConfirm(false);};
 return <section className="mt-6 rounded-xl border border-gold/30 bg-card p-5 space-y-4">
 <h2 className="text-xl font-semibold">Homologação com dados reais — administrador</h2>
 <p className="text-sm text-muted-foreground">Consulta comercial da Partner Hub, paga pelo saldo já abastecido do escritório. Não gera cobrança Stripe, crédito ao parceiro nem venda comercial. Utilize apenas documentos com autorização comprovável.</p>
 {!id&&<fieldset disabled={create.isPending} className="space-y-3">
 <div className="flex gap-2 flex-wrap"><Button variant={slug==="diagnostico-seis-bases"?"default":"outline"} onClick={()=>{setSlug("diagnostico-seis-bases");reset();}}>D6 — seis bases</Button><Button variant={slug==="rating"?"default":"outline"} onClick={()=>{setSlug("rating");reset();}}>Rating</Button></div>
 <p className="text-sm">Custo real: {group?.costCents?formatCents(group.costCents):"Valide o fornecedor acima"} · {group?.sufficientBalance?"Saldo suficiente":"Saldo insuficiente ou não validado"}</p>
 <DocumentInput value={doc} onChange={v=>{setDoc(v);reset();}} label="CPF ou CNPJ autorizado"/>
 <label className="text-sm block">Referência do registro de autorização (não cole dados pessoais)<Input value={evidence} maxLength={200} onChange={e=>{setEvidence(e.target.value);reset();}} placeholder="Ex.: número de autorização interna"/></label>
 <label className="flex gap-2 text-sm"><Checkbox checked={auth} onCheckedChange={v=>{setAuth(v===true);reset();}}/>Confirmo que a consulta para análise de crédito é autorizada e tem finalidade legítima.</label>
 <label className="flex gap-2 text-sm"><Checkbox checked={confirm} onCheckedChange={v=>setConfirm(v===true)}/>Autorizo o débito real de até {group?.costCents?formatCents(group.costCents):"valor a confirmar"} no saldo do fornecedor para este pedido.</label>
 <Button disabled={!ready||create.isPending} onClick={()=>{if(!locked.current){locked.current=true;create.mutate();}}}>Executar consulta real autorizada</Button>
 </fieldset>}
 {id&&<div className="space-y-3">
 <Button variant="ghost" disabled={step.isPending||running} onClick={()=>{setId("");reset();}}>Voltar ao histórico</Button>
 {order.isLoading&&<p>Carregando…</p>}{order.error&&<p role="alert">Pedido indisponível.</p>}
 {order.data&&<><p className="font-semibold">{order.data.product} · {labels[order.data.status]} · {formatCents(order.data.costCents)}</p>
 {order.data.items.map(i=><p key={i.name} className="text-sm">{i.name} — {labels[i.status]??i.status}{i.protocol?" · "+i.protocol:""}</p>)}
 {["queued","processing"].includes(order.data.status)&&<Button disabled={running||step.isPending} onClick={()=>setRunning(true)}>{running?"Processando…":"Continuar pedido existente"}</Button>}
 {order.data.status==="review"&&<div className="space-y-2 rounded-lg border p-4"><p role="alert">Resultado ou cobrança não confirmados. Não reenvie. Conciliação manual necessária.</p><Button variant="outline" disabled={review.isFetching} onClick={()=>void review.refetch()}>{review.isFetching?"Conferindo protocolo…":"Conferir protocolo no fornecedor (sem nova cobrança)"}</Button>{review.isError&&<p>Não foi possível confirmar o protocolo.</p>}{review.data&&<div className="space-y-1 text-sm">{review.data.items.map(item=><p key={item.slug}>{item.slug} · {item.protocol??"Sem protocolo"} · {labels[item.state]??item.state}{item.httpStatus!==null?" (HTTP "+item.httpStatus+")":""}</p>)}<p>Saldo informado: {review.data.balanceCents===null?"Indisponível":formatCents(review.data.balanceCents)}</p><p>Estorno não confirmado. A trava permanece ativa até conciliação.</p></div>}</div>}
 {order.data.report&&<Button onClick={()=>{const r=order.data?.report;if(r)void downloadInstitutionalReport(r,GROUP_LOGO_DATA_URL,id).catch(()=>toast.error("Não foi possível gerar o PDF."));}}>Baixar PDF real</Button>}</>}
 </div>}
 {!id&&history.data?.length?<div className="space-y-2"><h3 className="font-semibold">Histórico de homologação real</h3>{history.data.map(o=><Button key={o.id} variant="outline" className="mr-2" onClick={()=>{setId(o.id);setRunning(false);}}>{o.slug==="rating"?"Rating":"D6"} · {labels[o.status]} · {formatCents(o.cost_cents)}</Button>)}</div>:null}
 </section>;
}
