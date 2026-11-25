import { useRouterState, useNavigate, Link } from "@tanstack/react-router";
import { LogOut, ChevronRight, Home, Sun, Moon } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ID_ABAS_NO_TOPO } from "@/components/abas-no-topo";
import { Relogio } from "@/components/relogio";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { ABA_PRINCIPAL, useAbas, useDentroDeAba } from "@/lib/abas";
import { cn } from "@/lib/utils";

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
  administracao: "Administração",
  novo: "Novo",
  editar: "Editar",
};

// Ids do sistema têm prefixo + traço ("c-lxk2abc", "p-...", "u-..."): não devem
// aparecer crus no breadcrumb. Segmento com dígito ou nesse formato é omitido.
const pareceId = (trecho: string) => /\d/.test(trecho) || /^[a-z]{1,5}-/.test(trecho);
const rotular = (seg: string) =>
  LABELS[seg] ?? (pareceId(seg) ? null : seg.charAt(0).toUpperCase() + seg.slice(1));

export function AppHeader() {
  const pathname = useRouterState({ select: (estado) => estado.location.pathname });
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  // Abas de trabalho (1.4.19). Dentro de uma aba, o cabeçalho só carrega as
  // abas da tela (e some sem elas); na janela principal, com outra aba à
  // frente, o caminho é o dela e as abas da tela principal saem de vista.
  const dentroDeAba = useDentroDeAba();
  const { abas, ativa } = useAbas();
  const abaAFrente = ativa === ABA_PRINCIPAL ? null : abas.find((aba) => aba.id === ativa);

  const crumbs = abaAFrente
    ? [{ seg: abaAFrente.id, label: abaAFrente.titulo }]
    : pathname
        .split("/")
        .filter(Boolean)
        .map((seg) => ({ seg, label: rotular(seg) }))
        .filter((crumb): crumb is { seg: string; label: string } => crumb.label !== null);

  const initials = (user?.displayName ?? "US")
    .split(" ")
    .map((nome) => nome[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  // Aguarda o servidor apagar a sessão antes de sair. Navegar antes deixaria o
  // cookie vivo se a chamada falhasse.
  const handleLogout = async () => {
    await logout();
    navigate({ to: "/login" });
  };

  return (
    // Descolado das bordas e arredondado: o cabeçalho deixou de ser uma faixa
    // que divide a tela e virou uma camada que flutua sobre o degradê. A altura
    // caiu de 72px para 52px junto — a faixa larga só fazia sentido quando ela
    // era o topo da página.
    // sobreposicao-ok: é fixo, mas nada rola POR BAIXO dele — o <main> que rola
    // é irmão, não filho (ver _app.tsx). Só o degradê parado fica atrás.
    <header
      className={cn(
        "sticky top-0 z-30 m-1.5 flex h-10 items-center gap-2.5 rounded-xl bg-[var(--vidro-topo)] px-3 text-sidebar-foreground vidro",
        dentroDeAba && "has-[#abas-no-topo:empty]:hidden",
      )}
    >
      {!dentroDeAba && (
        <SidebarTrigger className="-ml-1 text-sidebar-foreground hover:bg-[oklch(1_0_0_/_0.12)] hover:text-sidebar-foreground" />
      )}

      <nav
        className={cn(
          "hidden shrink-0 items-center gap-1 text-[12.5px] text-sidebar-foreground/60",
          !dentroDeAba && "md:flex",
        )}
      >
        <Link
          to="/"
          className="flex items-center gap-1 hover:text-sidebar-foreground transition-colors"
        >
          <Home className="h-3.5 w-3.5" />
          <span>Início</span>
        </Link>
        {crumbs.map((crumb, i) => (
          <span key={i} className="flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 opacity-40" />
            <span
              className={
                i === crumbs.length - 1
                  ? "font-semibold text-sidebar-foreground tracking-tight"
                  : "text-sidebar-foreground/60"
              }
            >
              {crumb.label}
            </span>
          </span>
        ))}
      </nav>

      {/* As abas da tela, quando ela tem (ver `abas-no-topo.tsx`). Vazio, o
          ponto só empurra o relógio e o avatar para a direita. */}
      <div
        id={ID_ABAS_NO_TOPO}
        className={cn("flex min-w-0 flex-1 justify-center", abaAFrente && "invisible")}
      />

      <div className={cn("flex shrink-0 items-center gap-1.5", dentroDeAba && "hidden")}>
        <Relogio />

        {/* Separa informação de ação: à esquerda o que se lê, à direita o que
            se clica. Sem ele o relógio, a lua e o avatar leem como uma fileira
            frouxa de coisas sem relação entre si. */}
        <div aria-hidden className="hidden h-5 w-px bg-[oklch(1_0_0_/_0.18)] sm:block" />

        <Button
          variant="ghost"
          size="icon"
          className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
          title={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="rounded-full">
              <Avatar className="h-7 w-7">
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
            {user?.groups.map((grupo) => (
              <DropdownMenuItem key={grupo} className="text-xs" disabled>
                {grupo}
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
