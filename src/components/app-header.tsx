import { useRouterState, useNavigate, Link } from "@tanstack/react-router";
import { LogOut, ChevronRight, Home, Sun, Moon, Monitor } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useAuth } from "@/lib/auth";
import { useTheme, type Theme } from "@/lib/theme";

const LABELS: Record<string, string> = {
  "": "Conexos",
  cadastros: "Cadastros",
  pessoas: "Pessoas / Clientes / Fornecedores",
  "tipos-solicitacao": "Tipos de solicitação",
  "situacoes-pagamento": "Situações de pagamento",
  "origem-despesa": "Origem da despesa",
  "tipos-obra": "Tipos de obra",
  funcoes: "Funções",
  paises: "Países",
  moedas: "Moedas",
  indices: "Índices de reajuste",
  orcamento: "Orçamento",
  contratos: "Contratos",
  produtos: "Produtos",
  conexos: "Conexos",
  importacoes: "Importações",
  exportacoes: "Exportações",
  administracao: "Administração",
};

export function AppHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme, resolvedTheme } = useTheme();

  const segments = pathname.split("/").filter(Boolean);

  const initials = (user?.displayName ?? "US")
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const handleLogout = () => {
    logout();
    navigate({ to: "/login" });
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card px-4">
      <SidebarTrigger className="-ml-1" />

      <nav className="hidden items-center gap-1 text-sm text-muted-foreground md:flex">
        <Link to="/conexos" className="flex items-center gap-1 hover:text-foreground">
          <Home className="h-3.5 w-3.5" />
          <span>Início</span>
        </Link>
        {segments.map((seg, i) => (
          <span key={i} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" />
            <span className={i === segments.length - 1 ? "font-medium text-foreground" : ""}>
              {LABELS[seg] ?? seg}
            </span>
          </span>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" title="Alternar tema">
              {resolvedTheme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-[10px] font-normal uppercase text-muted-foreground">
              Tema
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as Theme)}>
              <DropdownMenuRadioItem value="light">
                <Sun className="mr-2 h-4 w-4" />
                Claro
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon className="mr-2 h-4 w-4" />
                Escuro
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">
                <Monitor className="mr-2 h-4 w-4" />
                Sistema
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="hidden text-right text-xs leading-tight md:block">
          <div className="font-medium text-foreground">{user?.displayName}</div>
          <div className="text-muted-foreground">{user?.username}</div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full">
              <Avatar className="h-8 w-8">
                <AvatarFallback className="bg-primary text-primary-foreground text-xs">
                  {initials}
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div className="flex flex-col">
                <span className="text-sm font-medium">{user?.displayName}</span>
                <span className="text-xs text-muted-foreground">{user?.email}</span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-[10px] font-normal uppercase text-muted-foreground">
              Grupos AD
            </DropdownMenuLabel>
            {user?.groups.map((g) => (
              <DropdownMenuItem key={g} className="text-xs" disabled>
                {g}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout}>
              <LogOut className="mr-2 h-4 w-4" />
              Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
