import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BrandMark } from "@/components/app/Brand";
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
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex">
        <div className="flex items-center gap-3"><BrandMark className="h-10 w-10" /><span className="font-serif text-xl font-semibold">TV Consultas</span></div>
        <div>
          <h1 className="text-3xl font-semibold">Acesso restrito</h1>
          <p className="mt-3 max-w-md text-primary-foreground/75">Somente equipe interna e parceiros convidados. O acesso a dados de titulares exige finalidade legítima registrada.</p>
        </div>
        <p className="text-xs text-primary-foreground/60">Ambiente de testes · nenhuma consulta é cobrada</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><BrandMark /><span className="font-serif text-lg font-semibold">TV Consultas</span></div>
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
