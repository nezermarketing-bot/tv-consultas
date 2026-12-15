import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BarChart3, BookOpen, Building2, ClipboardList, FileSearch, History, LogOut, Plug, Rocket, ScrollText, Settings, Users, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getMe } from "@/lib/app.functions";
import { MeContext } from "@/hooks/use-me";
import { ROLE_LABELS } from "@/lib/format";
import type { Role } from "@/lib/authz";
import { BrandLogo, BrandMark } from "@/components/app/Brand";
import { ErrorState, LoadingState, SandboxBadge } from "@/components/app/States";
import { Button } from "@/components/ui/button";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: Layout,
});

const NAV: { to: string; label: string; icon: typeof BarChart3; roles: Role[] }[] = [
  { to: "/consultas/nova", label: "Central de Consultas", icon: FileSearch, roles: ["admin", "operador", "parceiro"] },
  { to: "/dashboard", label: "Início", icon: BarChart3, roles: ["admin", "financeiro", "operador", "parceiro"] },
  { to: "/consultas", label: "Minhas consultas", icon: History, roles: ["admin", "financeiro", "operador", "parceiro"] },
  { to: "/clientes", label: "Clientes", icon: Users, roles: ["admin", "operador", "parceiro"] },
  { to: "/catalogo", label: "Catálogo", icon: BookOpen, roles: ["admin"] },
  { to: "/carteira", label: "Carteira", icon: Wallet, roles: ["admin", "financeiro", "parceiro"] },
  { to: "/parceiros", label: "Parceiros", icon: Building2, roles: ["admin"] },
  { to: "/financeiro", label: "Financeiro", icon: ClipboardList, roles: ["admin", "financeiro"] },
  { to: "/integracoes", label: "Integrações", icon: Plug, roles: ["admin", "financeiro"] },
  { to: "/go-live", label: "Go-live", icon: Rocket, roles: ["admin", "financeiro"] },
  { to: "/configuracoes", label: "Configurações", icon: Settings, roles: ["admin"] },
  { to: "/auditoria", label: "Auditoria", icon: ScrollText, roles: ["admin"] },
];

function Layout() {
  const fetchMe = useServerFn(getMe);
  const me = useQuery({ queryKey: ["me"], queryFn: () => fetchMe() });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains("dark");
    root.classList.add("dark");
    return () => { if (!wasDark) root.classList.remove("dark"); };
  }, []);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  if (me.isLoading) return <LoadingState label="Verificando acesso…" />;
  if (me.error) return <div className="p-8"><ErrorState error={me.error} onRetry={() => me.refetch()} /></div>;
  const actor = me.data?.actor;
  if (!actor) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-lg border p-8 text-center">
          <BrandMark className="mx-auto h-10 w-10" />
          <h1 className="mt-4 text-xl font-semibold">Aguardando liberação</h1>
          <p className="mt-2 text-sm text-muted-foreground">Sua conta ainda não tem vínculo com a organização. Peça ao administrador um convite para este e-mail e confirme seu endereço.</p>
          <div className="mt-6 flex justify-center gap-2"><Button variant="outline" onClick={() => me.refetch()}>Verificar novamente</Button><Button variant="ghost" onClick={signOut}>Sair</Button></div>
        </div>
      </div>
    );
  }
  const items = NAV.filter((n) => n.roles.includes(actor.role));

  return (
    <MeContext.Provider value={actor}>
      <SidebarProvider>
        <Sidebar collapsible="offcanvas">
          <SidebarHeader>
            <div className="space-y-3 px-2 py-5"><BrandLogo className="w-full" /><p className="border-t border-sidebar-border pt-3 text-[10px] font-semibold uppercase tracking-[.2em] text-gold">TV Consultas</p></div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup><SidebarGroupContent><SidebarMenu>
              {items.map((n) => {
                const active = n.to === "/consultas" ? path === "/consultas" || (/^\/consultas\/(?!nova)/.test(path)) : path.startsWith(n.to);
                return (
                  <SidebarMenuItem key={n.to}>
                    <SidebarMenuButton asChild isActive={active}>
                      <Link to={n.to}><n.icon aria-hidden /> <span>{n.label}</span></Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu></SidebarGroupContent></SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <div className="px-2 text-xs">
              <p className="truncate font-medium">{actor.fullName || actor.email}</p>
              <p className="opacity-70">{ROLE_LABELS[actor.role]}{actor.partnerName ? ` · ${actor.partnerName}` : ""}</p>
            </div>
            <SidebarMenu><SidebarMenuItem><SidebarMenuButton onClick={signOut}><LogOut aria-hidden /> <span>Sair</span></SidebarMenuButton></SidebarMenuItem></SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
            <SidebarTrigger aria-label="Abrir menu" />
            <div className="ml-auto flex items-center gap-3"><SandboxBadge /><div className="hidden text-right text-xs sm:block"><p className="font-medium">{actor.fullName || actor.email}</p><p className="text-muted-foreground">{actor.partnerName || actor.orgName}</p></div><Button size="sm" variant="outline" onClick={signOut}><LogOut className="size-4"/> Sair</Button></div>
          </header>
          <main className="premium-app mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8"><Outlet /></main>
        </SidebarInset>
      </SidebarProvider>
    </MeContext.Provider>
  );
}
