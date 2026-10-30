import { useEffect } from "react";
import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { AppHeader } from "@/components/app-header";
import { FaixaSomenteConsulta } from "@/components/faixa-somente-consulta";
import { useAuth } from "@/lib/auth";
import { initPreferences, clearPreferences } from "@/lib/preferences/store";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

function AppLayout() {
  const { user, isAuthenticated, isAuthorized, isLoading } = useAuth();

  // Load user preferences from DB as soon as we know who the user is
  useEffect(() => {
    if (user?.username) {
      initPreferences(user.username);
    } else {
      clearPreferences();
    }
  }, [user?.username]);

  if (isLoading)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isAuthorized) return <Navigate to="/access-denied" replace />;
  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;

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
          <main className="flex flex-1 flex-col overflow-y-auto p-1.5 pt-0">
            <Outlet />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
