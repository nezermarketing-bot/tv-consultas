import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Archive, ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Pencil, Power, RotateCcw, Star, Trash2 } from "lucide-react";
import { applyCatalogPresentation, reorderCatalog, type CatalogPresentationInput, type listCatalogAdmin } from "@/lib/catalogo.functions";
import { buildChannelView, CHANNEL_LABELS, CHANNELS, channelFlag, commercialStatus, moveItem, moveTo, PRODUCT_ICONS, retailPrice, STATUS_LABELS, type Channel, type CommercialStatus, type Presentation, type ProductIconKey } from "@/lib/catalog-presentation";
import { formatCents } from "@/lib/format";
import { ICONS, ProductIcon } from "@/components/app/ProductIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Row = Awaited<ReturnType<typeof listCatalogAdmin>>[number];
type RetailPrice = { catalog_id: string; price_cents: number; enabled: boolean };
type Action = "disable" | "enable" | "archive" | "restore";
const STATUS_TONE: Record<CommercialStatus, string> = { ativo: "border-success/30 bg-success/10 text-success", desativado: "border-warning/30 bg-warning/10 text-warning", arquivado: "border-border bg-muted text-muted-foreground", excluido: "border-destructive/30 bg-destructive/10 text-destructive" };
const CONFIRM_TEXT: Record<Action, { title: string; body: string }> = {
  disable: { title: "Desativar comercialização?", body: "Novas consultas e pedidos ficam bloqueados em TODOS os canais. Consultas em andamento, histórico, relatórios e preços continuam intactos." },
  enable: { title: "Reativar comercialização?", body: "O produto volta a aceitar novos pedidos nos canais em que estiver visível." },
  archive: { title: "Arquivar produto?", body: "O produto some de todos os canais e não aceita novos pedidos. É reversível: use Restaurar quando quiser." },
  restore: { title: "Restaurar produto?", body: "O produto volta aos canais em que estiver visível, com as mesmas configurações." },
};

export function CatalogManager({ rows, retailPrices }: { rows: Row[]; retailPrices: RetailPrice[] | undefined }) {
  const qc = useQueryClient();
  const apply = useServerFn(applyCatalogPresentation);
  const reorder = useServerFn(reorderCatalog);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"todos" | CommercialStatus>("todos");
  const [hiddenIn, setHiddenIn] = useState<"todos" | Channel>("todos");
  const [preview, setPreview] = useState<Channel>("internal");
  const [editing, setEditing] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<{ row: Row; action: Action } | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [deleteText, setDeleteText] = useState("");
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  const serverOrder = useMemo(() => rows.filter((r) => !r.pres.deleted_at).map((r) => r.id), [rows]);
  const [order, setOrder] = useState(serverOrder);
  useEffect(() => setOrder(serverOrder), [serverOrder]);
  const dirty = order.join() !== serverOrder.join();
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const ordered = useMemo(() => [...order.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r)), ...rows.filter((r) => r.pres.deleted_at)], [order, byId, rows]);
  const filtering = search.trim() !== "" || status !== "todos" || hiddenIn !== "todos";
  const visibleRows = ordered.filter((r) => {
    const q = search.trim().toLowerCase();
    if (q && ![r.nome, r.slug, r.pres.display_name ?? "", r.pres.category ?? r.categoria ?? ""].some((v) => v.toLowerCase().includes(q))) return false;
    if (status !== "todos" && commercialStatus(r.pres) !== status) return false;
    if (hiddenIn !== "todos" && channelFlag(r.pres, hiddenIn)) return false;
    return true;
  });

  const invalidate = () => { for (const k of ["catalogo-admin", "catalogo", "public-catalog"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const act = useMutation({
    mutationFn: (input: CatalogPresentationInput) => apply({ data: input }),
    onSuccess: (r) => { toast.success(r.message); invalidate(); },
    onError: (e) => toast.error(e.message),
  });
  const saveOrder = useMutation({
    mutationFn: () => reorder({ data: { ids: order } }),
    onSuccess: (r) => { toast.success(r.message); invalidate(); },
    onError: (e) => { toast.error(e.message); invalidate(); },
  });

  // Fiel ao servidor: mesma função de visão usada por listCatalog/getRetailCatalog, na ordem local.
  const previewRows = buildChannelView(order.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r)).map((r, i) => ({ item: r, pres: { ...r.pres, sort_order: i } })), preview)
    .filter((p) => preview !== "retail" || p.active);
  const previewPrice = (p: Row) => preview === "retail" ? (retailPrices ? retailPrice(p, retailPrices) : null) : p.sale_price_cents !== null && p.sale_price_cents >= p.cost_cents ? p.sale_price_cents : null;

  return (
    <section aria-labelledby="gestao-catalogo" className="mb-8 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><h2 id="gestao-catalogo" className="font-sans text-lg font-semibold">Gestão comercial do catálogo</h2><p className="text-sm text-muted-foreground">Nome comercial, ordem, destaque e visibilidade por canal. O nome técnico do fornecedor continua nos relatórios e no histórico.</p></div>
        <div className="flex shrink-0 gap-2">{dirty && <Button variant="outline" size="sm" onClick={() => setOrder(serverOrder)} disabled={saveOrder.isPending}>Desfazer</Button>}<Button size="sm" onClick={() => saveOrder.mutate()} disabled={!dirty || saveOrder.isPending}>{saveOrder.isPending ? "Salvando…" : "Salvar ordem"}</Button></div>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input aria-label="Buscar no catálogo" placeholder="Buscar por nome, código ou categoria" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}><SelectTrigger aria-label="Filtrar por situação"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="todos">Todas as situações</SelectItem>{(Object.keys(STATUS_LABELS) as CommercialStatus[]).map((k) => <SelectItem key={k} value={k}>{STATUS_LABELS[k]}</SelectItem>)}</SelectContent></Select>
        <Select value={hiddenIn} onValueChange={(v) => setHiddenIn(v as typeof hiddenIn)}><SelectTrigger aria-label="Filtrar por canal oculto"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="todos">Qualquer visibilidade</SelectItem>{CHANNELS.map((c) => <SelectItem key={c} value={c}>Oculto em: {CHANNEL_LABELS[c]}</SelectItem>)}</SelectContent></Select>
      </div>
      {filtering && <p className="text-xs text-muted-foreground">Com filtros ativos, a ordem não pode ser alterada. Limpe a busca e os filtros para reordenar.</p>}
      <ol className="space-y-2" aria-label="Produtos do catálogo na ordem de exibição">
        {visibleRows.map((r) => {
          const st = commercialStatus(r.pres), idx = order.indexOf(r.id), deleted = st === "excluido", canMove = !filtering && !deleted;
          return (
            <li key={r.id} draggable={canMove} onDragStart={() => setDragFrom(idx)} onDragOver={(e) => { if (canMove && dragFrom !== null) e.preventDefault(); }} onDrop={() => { if (dragFrom !== null && canMove) setOrder((o) => moveTo(o, dragFrom, idx)); setDragFrom(null); }} onDragEnd={() => setDragFrom(null)}
              className={"rounded-lg border p-3 " + (deleted ? "opacity-60" : "") + (dragFrom === idx ? " border-gold" : "")} data-testid="catalog-manager-row">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 sm:flex sm:items-center">
                <div className="flex shrink-0 items-center gap-1">
                  <GripVertical className={"size-4 " + (canMove ? "cursor-grab text-muted-foreground" : "text-muted")} aria-hidden="true" />
                  <Button size="icon" variant="ghost" className="size-8" aria-label={`Subir ${r.pres.display_name ?? r.nome}`} disabled={!canMove || idx <= 0} onClick={() => setOrder((o) => moveItem(o, r.id, -1))}><ArrowUp className="size-4" /></Button>
                  <Button size="icon" variant="ghost" className="size-8" aria-label={`Descer ${r.pres.display_name ?? r.nome}`} disabled={!canMove || idx < 0 || idx >= order.length - 1} onClick={() => setOrder((o) => moveItem(o, r.id, 1))}><ArrowDown className="size-4" /></Button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><ProductIcon icon={r.pres.icon} name={r.nome} className="size-4 shrink-0 text-gold" /><p className="truncate font-medium">{r.pres.display_name ?? r.nome}</p>{r.pres.featured && <Star className="size-3.5 shrink-0 text-gold" aria-label="Destaque" />}<span className={"rounded-full border px-2 py-0.5 text-xs " + STATUS_TONE[st]}>{STATUS_LABELS[st]}</span>{!r.active && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Inativo no fornecedor</span>}</div>
                  <p className="truncate text-xs text-muted-foreground">Técnico: {r.nome} · {r.slug}</p>
                  {!deleted && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{CHANNELS.map((c) => <label key={c} className="flex items-center gap-2 text-xs"><Switch checked={channelFlag(r.pres, c)} disabled={act.isPending || st === "arquivado"} onCheckedChange={(v) => act.mutate({ action: "visibility", catalogId: r.id, patch: { channel: c, visible: v } })} aria-label={`Exibir ${r.pres.display_name ?? r.nome} em ${CHANNEL_LABELS[c]}`} />{channelFlag(r.pres, c) ? <Eye className="size-3" aria-hidden="true" /> : <EyeOff className="size-3" aria-hidden="true" />}{CHANNEL_LABELS[c]}</label>)}</div>}
                </div>
                {!deleted && <div className="col-span-2 flex flex-wrap gap-1 sm:col-span-1 sm:shrink-0">
                  <Button size="sm" variant="outline" onClick={() => setEditing(r)}><Pencil className="size-3.5" />Editar</Button>
                  {st !== "arquivado" && <Button size="sm" variant="outline" onClick={() => setConfirm({ row: r, action: r.pres.sales_enabled ? "disable" : "enable" })}><Power className="size-3.5" />{r.pres.sales_enabled ? "Desativar" : "Reativar"}</Button>}
                  <Button size="sm" variant="outline" onClick={() => setConfirm({ row: r, action: st === "arquivado" ? "restore" : "archive" })}>{st === "arquivado" ? <><RotateCcw className="size-3.5" />Restaurar</> : <><Archive className="size-3.5" />Arquivar</>}</Button>
                  <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setDeleting(r); setDeleteText(""); }}><Trash2 className="size-3.5" />Excluir</Button>
                </div>}
              </div>
            </li>
          );
        })}
        {!visibleRows.length && <li className="rounded-lg border p-4 text-sm text-muted-foreground">Nenhum produto encontrado com esses filtros.</li>}
      </ol>

      <div className="space-y-3 border-t pt-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h3 className="min-w-0 font-sans font-semibold">Prévia do canal{dirty ? " (ordem não salva)" : ""}</h3><Select value={preview} onValueChange={(v) => setPreview(v as Channel)}><SelectTrigger aria-label="Canal da prévia" className="w-56"><SelectValue /></SelectTrigger><SelectContent>{CHANNELS.map((c) => <SelectItem key={c} value={c}>{CHANNEL_LABELS[c]}</SelectItem>)}</SelectContent></Select></div>
        {preview === "partner" && <p className="text-xs text-muted-foreground">Preço exibido: tabela padrão de parceiros. Parceiros com preço individual veem o próprio valor.</p>}
        {!previewRows.length ? <p className="text-sm text-muted-foreground">Nenhum produto aparece neste canal.</p> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="catalog-preview">{previewRows.map((p) => { const row = byId.get(p.id); const price = row ? previewPrice(row) : null; const ok = p.orderable && price !== null; return (
          <article key={p.id} className={"rounded-xl border p-4 " + (p.featured ? "border-gold/60" : "")}>
            <div className="flex items-center justify-between gap-2"><span className="rounded-lg border border-gold/30 bg-gold/10 p-2 text-gold"><ProductIcon icon={p.icon} name={row?.nome ?? p.nome} className="size-4" /></span><span className="text-xs text-muted-foreground">{ok ? "Disponível" : p.orderable ? "Sem preço" : "Indisponível"}</span></div>
            <p className="mt-2 font-medium">{p.nome}</p>{p.categoria && <p className="text-xs text-gold">{p.categoria}</p>}<p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{p.descricao}</p>
            <p className="mt-2 font-semibold text-gold">{price === null ? "—" : formatCents(price)}</p>
          </article>); })}</div>}
      </div>

      {editing && <EditDialog key={editing.id} row={editing} pending={act.isPending} onClose={() => setEditing(null)} onSave={(patch) => act.mutate({ action: "edit", catalogId: editing.id, patch }, { onSuccess: () => setEditing(null) })} />}
      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm ? CONFIRM_TEXT[confirm.action].title : ""}</AlertDialogTitle><AlertDialogDescription>{confirm ? `${confirm.row.pres.display_name ?? confirm.row.nome}: ${CONFIRM_TEXT[confirm.action].body}` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={act.isPending} onClick={() => { if (confirm) act.mutate({ action: confirm.action, catalogId: confirm.row.id }); setConfirm(null); }}>Confirmar</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir comercialmente de forma permanente?</AlertDialogTitle><AlertDialogDescription asChild><div className="space-y-2 text-sm text-muted-foreground"><p><strong>{deleting?.pres.display_name ?? deleting?.nome}</strong> sairá de todos os canais para sempre e não voltará com a sincronização do fornecedor. Esta ação não pode ser desfeita.</p><p>Nada técnico é apagado: o cadastro do fornecedor, preços, histórico de consultas e pedidos, relatórios e a composição do D6 são preservados. Para algo reversível, use Arquivar.</p></div></AlertDialogDescription></AlertDialogHeader><div className="space-y-1"><Label htmlFor="confirm-delete">Digite EXCLUIR para confirmar</Label><Input id="confirm-delete" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" /></div><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction disabled={deleteText !== "EXCLUIR" || act.isPending} onClick={() => { if (deleting && deleteText === "EXCLUIR") act.mutate({ action: "delete", catalogId: deleting.id, patch: { confirm: "EXCLUIR" } }); setDeleting(null); }}>Excluir permanentemente</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </section>
  );
}

function EditDialog({ row, pending, onClose, onSave }: { row: Row; pending: boolean; onClose: () => void; onSave: (p: { display_name: string; description: string; category: string; icon: ProductIconKey | ""; featured: boolean }) => void }) {
  const p: Presentation = row.pres;
  const [name, setName] = useState(p.display_name ?? "");
  const [desc, setDesc] = useState(p.description ?? "");
  const [cat, setCat] = useState(p.category ?? "");
  const [icon, setIcon] = useState<ProductIconKey | "">(p.icon ?? "");
  const [featured, setFeatured] = useState(p.featured);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Apresentação comercial</DialogTitle><DialogDescription>Nome técnico do fornecedor: {row.nome} ({row.slug}). Campos vazios usam o texto do fornecedor.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ display_name: name.trim(), description: desc.trim(), category: cat.trim(), icon, featured }); }}>
          <div className="space-y-1"><Label htmlFor="pres-name">Nome comercial</Label><Input id="pres-name" maxLength={120} value={name} placeholder={row.nome} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="pres-desc">Descrição</Label><Textarea id="pres-desc" maxLength={600} value={desc} placeholder={row.descricao ?? ""} onChange={(e) => setDesc(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="pres-cat">Categoria</Label><Input id="pres-cat" maxLength={60} value={cat} placeholder={row.categoria ?? ""} onChange={(e) => setCat(e.target.value)} /></div>
          <div className="space-y-1"><Label>Ícone</Label><Select value={icon || "auto"} onValueChange={(v) => setIcon(v === "auto" ? "" : (v as ProductIconKey))}><SelectTrigger aria-label="Ícone"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="auto">Automático</SelectItem>{PRODUCT_ICONS.map((k) => <SelectItem key={k} value={k}>{ICONS[k].label}</SelectItem>)}</SelectContent></Select></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={featured} onCheckedChange={setFeatured} aria-label="Destaque" />Marcar como destaque</label>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancelar</Button><Button type="submit" disabled={pending || (name.trim() !== "" && name.trim().length < 2) || (cat.trim() !== "" && cat.trim().length < 2)}>Salvar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
