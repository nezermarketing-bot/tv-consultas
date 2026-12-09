import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { createPartner, inviteMember, listMembers, listPartners, revokeMember } from "@/lib/admin.functions";
import { ROLE_LABELS, formatDateTime } from "@/lib/format";
import type { Role } from "@/lib/authz";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmailInput } from "@/components/app/EmailInput";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/States";

export const Route = createFileRoute("/_authenticated/parceiros")({
  head: () => ({ meta: [{ title: "Parceiros e acessos — TV Consultas" }, { name: "description", content: "Parceiros e acessos" }, { property: "og:title", content: "Parceiros e acessos — TV Consultas" }, { property: "og:description", content: "Parceiros e acessos" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Parceiros,
});

function Parceiros() {
  const qc = useQueryClient();
  const pFn = useServerFn(listPartners), mFn = useServerFn(listMembers), cFn = useServerFn(createPartner), iFn = useServerFn(inviteMember), rFn = useServerFn(revokeMember);
  const partners = useQuery({ queryKey: ["parceiros"], queryFn: () => pFn() });
  const members = useQuery({ queryKey: ["membros"], queryFn: () => mFn() });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("operador");
  const [pid, setPid] = useState("");
  const done = (r: { message: string }) => { toast.info(r.message); qc.invalidateQueries(); };
  const cp = useMutation({ mutationFn: () => cFn({ data: { name } }), onSuccess: (r) => { setName(""); done(r); }, onError: (e) => toast.error(e.message) });
  const inv = useMutation({ mutationFn: () => iFn({ data: { email, role, ...(role === "parceiro" && pid ? { partnerAccountId: pid } : {}) } }), onSuccess: (r) => { setEmail(""); done(r); }, onError: (e) => toast.error(e.message) });
  const rv = useMutation({ mutationFn: (membershipId: string) => rFn({ data: { membershipId } }), onSuccess: done, onError: (e) => toast.error(e.message) });
  if (partners.isLoading || members.isLoading) return <LoadingState />;
  if (partners.error || members.error) return <ErrorState error={partners.error ?? members.error} />;
  const pname = (id: string | null) => partners.data?.find((p) => p.id === id)?.name ?? "—";
  return (
    <>
      <PageHeader title="Parceiros e acessos" description="Acesso somente por convite. Ninguém se autoeleva: papéis são definidos pelo administrador." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Novo parceiro</CardTitle></CardHeader><CardContent>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); cp.mutate(); }}><Label htmlFor="pn" className="sr-only">Nome do parceiro</Label><Input id="pn" required minLength={2} placeholder="Nome do parceiro" value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit" disabled={cp.isPending}>Criar</Button></form>
          <ul className="mt-4 space-y-1 text-sm">{partners.data?.map((p) => <li key={p.id} className="rounded border px-3 py-2">{p.name}</li>)}</ul>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Convidar pessoa</CardTitle></CardHeader><CardContent>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); inv.mutate(); }}>
            <EmailInput value={email} onChange={setEmail} required />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Papel</Label><Select value={role} onValueChange={(v) => setRole(v as Role)}><SelectTrigger aria-label="Papel"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(ROLE_LABELS) as Role[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent></Select></div>
              {role === "parceiro" && <div className="space-y-1.5"><Label>Parceiro</Label><Select value={pid} onValueChange={setPid}><SelectTrigger aria-label="Parceiro do convite"><SelectValue placeholder="Selecione" /></SelectTrigger><SelectContent>{partners.data?.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>}
            </div>
            <Button type="submit" disabled={inv.isPending}>Registrar convite</Button>
          </form>
        </CardContent></Card>
      </div>
      <Card className="mt-6"><CardHeader><CardTitle className="text-base">Membros</CardTitle></CardHeader><CardContent className="overflow-x-auto">
        <Table><TableHeader><TableRow><TableHead>E-mail</TableHead><TableHead>Papel</TableHead><TableHead>Parceiro</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{members.data?.members.map((m) => (
            <TableRow key={m.id}><TableCell>{m.email}</TableCell><TableCell>{ROLE_LABELS[m.role as Role]}</TableCell><TableCell>{pname(m.partner_account_id)}</TableCell><TableCell>{m.active ? "Ativo" : `Revogado ${formatDateTime(m.revoked_at)}`}</TableCell>
              <TableCell>{m.active && !m.isMe && <Button size="sm" variant="ghost" onClick={() => rv.mutate(m.id)}>Revogar</Button>}</TableCell></TableRow>
          ))}</TableBody></Table>
        <h3 className="mt-6 mb-2 text-sm font-semibold">Convites</h3>
        <ul className="space-y-1 text-sm">{members.data?.invites.map((i) => <li key={i.id} className="rounded border px-3 py-2">{i.email} · {ROLE_LABELS[i.role as Role]} · {i.accepted_at ? "aceito" : `expira ${formatDateTime(i.expires_at)}`}</li>)}</ul>
      </CardContent></Card>
    </>
  );
}
