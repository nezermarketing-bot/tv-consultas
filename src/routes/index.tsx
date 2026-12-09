import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, Layers, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/app/Brand";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "TV Consultas — TV Bancário" },
      { name: "description", content: "Central de consultas cadastrais e financeiras para equipe interna e parceiros autorizados do TV Bancário." },
      { property: "og:title", content: "TV Consultas — TV Bancário" },
      { property: "og:description", content: "Central de consultas cadastrais e financeiras para equipe interna e parceiros autorizados." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="premium-public min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <BrandLogo className="w-52 sm:w-72" />
        <Button asChild variant="outline"><Link to="/auth">Entrar</Link></Button>
      </header>
      <main className="relative mx-auto max-w-6xl px-6 pb-24 pt-20 sm:pt-28">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold">Thiago Vieira Group · TV Consultas</p>
        <h1 className="mt-6 max-w-4xl font-serif text-5xl font-medium leading-tight tracking-tight sm:text-7xl">Inteligência financeira.<br/><span className="text-gold">Decisões estratégicas.</span></h1>
        <p className="mt-6 max-w-2xl text-lg text-muted-foreground">Acesso restrito à equipe interna e a parceiros autorizados. Esta versão opera exclusivamente em ambiente de testes (sandbox).</p>
        <div className="mt-10"><Button asChild size="lg" className="bg-gold text-gold-foreground hover:bg-gold/90"><Link to="/auth">Acessar a central</Link></Button></div>
        <div className="mt-20 grid gap-6 sm:grid-cols-3">
          {[
            { icon: ShieldCheck, t: "Autorização e finalidade", d: "Consultas por documento, com finalidade registrada e autorização quando exigida." },
            { icon: Layers, t: "Relatórios executivos", d: "Indicadores e registros organizados em relatórios institucionais." },
            { icon: Scale, t: "Créditos para consultas", d: "Acompanhe o saldo e o consumo de serviços no extrato da plataforma." },
          ].map(({ icon: I, t, d }) => (
            <div key={t} className="rounded-lg border border-border bg-card p-6">
              <I className="h-6 w-6 text-gold" aria-hidden />
              <h2 className="mt-4 text-lg font-semibold">{t}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </main><footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 border-t border-border px-6 py-6 text-xs text-muted-foreground"><span>Thiago Vieira Group · Soluções Financeiras</span><span>TV Consultas · Ambiente de testes</span></footer>
    </div>
  );
}
