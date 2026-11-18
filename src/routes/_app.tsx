import { useEffect } from "react";
import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { AppHeader } from "@/components/app-header";
import { FaixaSomenteConsulta } from "@/components/faixa-somente-consulta";
import {
  BarraDeAbas,
  PonteDaAba,
  QuadrosDasAbas,
  useMensagensDasAbas,
} from "@/components/abas-de-trabalho";
import { useAuth } from "@/lib/auth";
import { initPreferences, clearPreferences } from "@/lib/preferences/store";
import { ABA_PRINCIPAL, fecharTodasAsAbas, useAbas, useDentroDeAba } from "@/lib/abas";
import { cn } from "@/lib/utils";
import { acompanharExportacoes } from "@/lib/conexos/exportacao-cliente";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

/**
 * Dentro de uma aba (1.4.19), login, troca de senha e acesso negado são da
 * JANELA inteira: abri-los no quadro deixaria um login dentro de uma aba.
 */
function SairDaAba({ para }: { para: string }) {
  useEffect(() => {
    window.top?.location.assign(para);
  }, [para]);
  return null;
}

function AppLayout() {
  const { user, isAuthenticated, isAuthorized, isLoading } = useAuth();
  const dentroDeAba = useDentroDeAba();

  // Load user preferences from DB as soon as we know who the user is
  useEffect(() => {
    if (user?.username) {
      initPreferences(user.username);
    } else {
      clearPreferences();
    }
  }, [user?.username]);

  // Exportação pedida antes de recarregar a página, ou em outra aba (1.4.27):
  // o aviso de andamento, ou o de planilha pronta, volta a aparecer.
  useEffect(() => {
    if (user?.username && !user.mustChangePassword) acompanharExportacoes();
  }, [user?.username, user?.mustChangePassword]);

  // Saiu do sistema: as abas eram desta sessão (1.4.19).
  useEffect(() => {
    if (!isLoading && !isAuthenticated && !dentroDeAba) fecharTodasAsAbas();
  }, [isLoading, isAuthenticated, dentroDeAba]);

  if (isLoading)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  const destino = !isAuthenticated
    ? "/login"
    : !isAuthorized
      ? "/access-denied"
      : user?.mustChangePassword
        ? "/change-password"
        : null;
  if (destino) {
    return dentroDeAba ? <SairDaAba para={destino} /> : <Navigate to={destino} replace />;
  }

  return dentroDeAba ? <LayoutDaAba /> : <LayoutPrincipal />;
}

function LayoutPrincipal() {
  const { abas, ativa } = useAbas();
  useMensagensDasAbas();
  // Com outra aba à frente, a tela principal continua montada (e com o seu
  // tamanho), só invisível e fora do alcance do teclado e do mouse.
  const principalAtras = abas.length > 0 && ativa !== ABA_PRINCIPAL;

  return (
    <SidebarProvider>
      {/* `bg-muted/30` saiu daqui: era uma camada opaca entre o degradê do
          `body` e as superfícies de vidro, e sem o degradê visível o vidro não
          refrata nada. */}
      <div className="flex h-screen w-full overflow-hidden">
        <AppSidebar />
        <SidebarInset className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <AppHeader />
          <FaixaSomenteConsulta />
          <BarraDeAbas />
          <div className="relative flex min-h-0 flex-1 flex-col">
            <main
              className={cn(
                "flex flex-1 flex-col overflow-y-auto p-1.5 pt-0",
                principalAtras && "pointer-events-none invisible",
              )}
              aria-hidden={principalAtras || undefined}
              inert={principalAtras || undefined}
            >
              <Outlet />
            </main>
            <QuadrosDasAbas />
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

/**
 * A tela dentro de uma aba (1.4.19): só o conteúdo. O menu lateral e o
 * cabeçalho são da janela principal; daqui só sobram as abas da PRÓPRIA tela
 * (Consulta · Auditoria · Conferências), quando ela tem — ver `AppHeader`.
 */
function LayoutDaAba() {
  return (
    <SidebarProvider>
      <div className="group/tela-da-aba flex h-screen w-full overflow-hidden">
        <SidebarInset className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <AppHeader />
          <FaixaSomenteConsulta />
          {/* Sem as abas da tela, o cabeçalho some, e o respiro do topo volta. */}
          <main className="flex flex-1 flex-col overflow-y-auto p-1.5 pt-0 group-has-[#abas-no-topo:empty]/tela-da-aba:pt-1.5">
            <Outlet />
          </main>
          <PonteDaAba />
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
