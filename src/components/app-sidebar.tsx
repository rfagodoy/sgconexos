import { Link, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import {
  LayoutDashboard,
  FolderKanban,
  FileText,
  Package,
  Link2,
  Upload,
  Download,
  Shield,
  ChevronDown,
  Users,
  Tag,
  CreditCard,
  Coins,
  Film,
  Briefcase,
  Globe2,
  DollarSign,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

type NavItem = {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
};

type NavGroup = {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
};

const mainItems: NavItem[] = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
];

const cadastrosGroup: NavGroup = {
  title: "Cadastros",
  icon: FolderKanban,
  items: [
    { title: "Pessoas / Clientes / Fornecedores", url: "/cadastros/pessoas", icon: Users },
    { title: "Tipos de solicitação", url: "/cadastros/tipos-solicitacao", icon: Tag },
    { title: "Situações de pagamento", url: "/cadastros/situacoes-pagamento", icon: CreditCard },
    { title: "Origem da despesa", url: "/cadastros/origem-despesa", icon: Coins },
    { title: "Tipos de obra", url: "/cadastros/tipos-obra", icon: Film },
    { title: "Funções", url: "/cadastros/funcoes", icon: Briefcase },
    { title: "Países", url: "/cadastros/paises", icon: Globe2 },
    { title: "Moedas", url: "/cadastros/moedas", icon: DollarSign },
    { title: "Índices de reajuste", url: "/cadastros/indices", icon: TrendingUp },
    { title: "Orçamento", url: "/cadastros/orcamento", icon: Wallet },
  ],
};

const operacionalItems: NavItem[] = [
  { title: "Contratos", url: "/contratos", icon: FileText },
  { title: "Produtos", url: "/produtos", icon: Package },
  { title: "Conexos", url: "/conexos", icon: Link2 },
];

const integracaoItems: NavItem[] = [
  { title: "Importações", url: "/importacoes", icon: Upload },
  { title: "Exportações", url: "/exportacoes", icon: Download },
];

const adminItems: NavItem[] = [
  { title: "Administração", url: "/administracao", icon: Shield },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (url: string) =>
    url === "/" ? pathname === "/" : pathname === url || pathname.startsWith(url + "/");

  const cadastrosOpen = cadastrosGroup.items.some((i) => isActive(i.url));
  const [openCadastros, setOpenCadastros] = useState(cadastrosOpen);

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <Link2 className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="flex flex-col leading-tight">
              <span className="text-sm font-semibold text-sidebar-foreground">Conexos</span>
              <span className="text-[10px] uppercase tracking-wider text-sidebar-foreground/60">
                Sistema de Gestão
              </span>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Principal</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Operacional</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <Collapsible
                open={openCadastros}
                onOpenChange={setOpenCadastros}
                className="group/collapsible"
              >
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton tooltip={cadastrosGroup.title} isActive={cadastrosOpen}>
                      <cadastrosGroup.icon className="h-4 w-4" />
                      <span>{cadastrosGroup.title}</span>
                      <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]/collapsible:rotate-180" />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      {cadastrosGroup.items.map((sub) => (
                        <SidebarMenuSubItem key={sub.url}>
                          <SidebarMenuSubButton asChild isActive={isActive(sub.url)}>
                            <Link to={sub.url}>
                              <sub.icon className="h-3.5 w-3.5" />
                              <span className="truncate">{sub.title}</span>
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>

              {operacionalItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Integrações</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {integracaoItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Sistema</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {adminItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={isActive(item.url)} tooltip={item.title}>
                    <Link to={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
