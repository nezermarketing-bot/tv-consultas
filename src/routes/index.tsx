import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, Layers, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/app/Brand";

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
    <div className="min-h-screen bg-primary text-primary-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-3"><BrandMark className="h-9 w-9" /><span className="font-serif text-lg font-semibold">TV Consultas</span></div>
        <Button asChild variant="secondary"><Link to="/auth">Entrar</Link></Button>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-24 pt-16">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold">Ecossistema TV Bancário</p>
        <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight sm:text-5xl">Consultas cadastrais e financeiras com finalidade registrada e trilha de auditoria.</h1>
        <p className="mt-6 max-w-2xl text-lg text-primary-foreground/75">Acesso restrito à equipe interna e a parceiros autorizados. Esta versão opera exclusivamente em ambiente de testes (sandbox).</p>
        <div className="mt-10"><Button asChild size="lg" className="bg-gold text-gold-foreground hover:bg-gold/90"><Link to="/auth">Acessar a central</Link></Button></div>
        <div className="mt-20 grid gap-6 sm:grid-cols-3">
          {[
            { icon: ShieldCheck, t: "Autorização e finalidade", d: "Cada consulta exige cliente vinculado, finalidade legítima e autorização documentada." },
            { icon: Layers, t: "Multi-fornecedor", d: "Arquitetura preparada para vários fornecedores; primeiro: Partner Hub." },
            { icon: Scale, t: "Carteira e conciliação", d: "Reserva, liquidação e estorno registrados em livro-razão imutável." },
          ].map(({ icon: I, t, d }) => (
            <div key={t} className="rounded-lg border border-primary-foreground/15 p-6">
              <I className="h-6 w-6 text-gold" aria-hidden />
              <h2 className="mt-4 text-lg font-semibold">{t}</h2>
              <p className="mt-2 text-sm text-primary-foreground/70">{d}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
