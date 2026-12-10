import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BrandLogo } from "@/components/app/Brand";
import { EmailInput } from "@/components/app/EmailInput";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar — TV Consultas" },
      { name: "description", content: "Acesso restrito à central TV Consultas." },
      { property: "og:title", content: "Entrar — TV Consultas" },
      { property: "og:description", content: "Acesso restrito à central TV Consultas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [crmBusy,setCrmBusy]=useState(false),crmStarted=useRef(false);
  useEffect(()=>{if(crmStarted.current)return;const token=new URLSearchParams(window.location.hash.slice(1)).get("crm");if(!token)return;crmStarted.current=true;window.history.replaceState(null,"",window.location.pathname);setCrmBusy(true);void (async()=>{try{const response=await fetch("/api/crm-sso/exchange",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({assertion:token})});if(!response.ok)throw Error("Acesso indisponível.");const session=await response.json() as {access_token:string;refresh_token:string};const {error}=await supabase.auth.setSession(session);if(error)throw error;navigate({to:"/consultas/nova",replace:true});}catch{toast.error("Não foi possível validar o acesso. Volte ao painel do CRM e tente novamente.");}finally{setCrmBusy(false);}})();},[navigate]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) { toast.error(error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : error.message); return; }
    navigate({ to: "/consultas/nova" });
  }
  async function signup(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { toast.error("A senha deve ter ao menos 8 caracteres."); return; }
    setBusy(true);
    const { error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin + "/consultas/nova", data: { full_name: name.trim() } } });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setSent(true);
  }

  return (
    <div className="premium-public grid min-h-screen bg-background lg:grid-cols-[1.1fr_1fr]">
      <div className="premium-editorial hidden flex-col justify-between border-r border-border p-12 text-foreground lg:flex">
        <BrandLogo className="w-80" />
        <div>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[.25em] text-gold">TV Consultas · Acesso exclusivo</p><h1 className="font-serif text-5xl leading-tight">Inteligência financeira.<br/><span className="text-gold">Sua próxima decisão.</span></h1>
          <p className="mt-3 max-w-md text-muted-foreground">Somente equipe interna e parceiros convidados. O acesso a dados de titulares exige finalidade legítima registrada.</p>
        </div>
        <p className="text-xs text-muted-foreground">Ambiente de testes · nenhuma consulta é cobrada</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-2xl sm:p-10">
          <div className="mb-8 lg:hidden"><BrandLogo className="w-full max-w-64" /></div><p className="mb-2 text-xs font-semibold uppercase tracking-[.18em] text-gold">Área restrita</p><h2 className="mb-6 font-serif text-3xl">Bem-vindo ao TV Consultas</h2>
          <div className="mb-5 space-y-2"><Button asChild variant="outline" className="w-full"><a href="https://crm.tvbancario.com.br/parceiro/painel">{crmBusy?"Validando acesso CRM…":"Entrar com meu acesso do CRM"}</a></Button><p className="text-xs text-muted-foreground">Parceiros utilizam o painel do CRM. Acesso local permanece disponível à equipe e aos vínculos legados durante a transição.</p></div>
          {sent ? (
            <div role="status" className="rounded-lg border p-6">
              <h2 className="text-lg font-semibold">Confirme seu e-mail</h2>
              <p className="mt-2 text-sm text-muted-foreground">Enviamos um link de confirmação para {email}. Após confirmar, entre com sua senha. O acesso só é liberado com convite ou vínculo aprovado.</p>
            </div>
          ) : (
            <Tabs defaultValue="entrar">
              <TabsList className="grid w-full grid-cols-2"><TabsTrigger value="entrar">Entrar</TabsTrigger><TabsTrigger value="criar">Criar conta</TabsTrigger></TabsList>
              <TabsContent value="entrar">
                <form onSubmit={login} className="mt-4 space-y-4">
                  <EmailInput value={email} onChange={setEmail} required />
                  <div className="space-y-1.5"><Label htmlFor="pw">Senha</Label><Input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
                  <Button type="submit" className="w-full" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</Button>
                </form>
              </TabsContent>
              <TabsContent value="criar">
                <form onSubmit={signup} className="mt-4 space-y-4">
                  <div className="space-y-1.5"><Label htmlFor="nm">Nome completo</Label><Input id="nm" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
                  <EmailInput value={email} onChange={setEmail} required />
                  <div className="space-y-1.5"><Label htmlFor="pw2">Senha (mín. 8 caracteres)</Label><Input id="pw2" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
                  <p className="text-xs text-muted-foreground">Criar conta não concede acesso: é preciso um convite do administrador para o mesmo e-mail.</p>
                  <Button type="submit" className="w-full" disabled={busy}>{busy ? "Criando…" : "Criar conta"}</Button>
                </form>
              </TabsContent>
            </Tabs>
          )}
        </div>
      </div>
    </div>
  );
}
