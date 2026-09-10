// src/components/app-sidebar.tsx

import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import {
  FolderKanban,
  FileText,
  Package,
  Link2,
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
  LayoutDashboard,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarFooter,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { usePermissions } from "@/lib/auth/permissions";
import type { Permissao } from "@/lib/auth/permission-types";
import { APP_VERSION } from "@/lib/version";

type NavItem = {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Permissao;
};

type NavGroup = {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
};

const cadastrosGroup: NavGroup = {
  title: "Cadastros",
  icon: FolderKanban,
  items: [
    {
      title: "Pessoas / Clientes / Fornecedores",
      url: "/cadastros/pessoas",
      icon: Users,
      permission: "cadastros.pessoas.visualizar",
    },
    {
      title: "Tipos de solicitação",
      url: "/cadastros/tipos-solicitacao",
      icon: Tag,
      permission: "cadastros.tipos_solicitacao.visualizar",
    },
    {
      title: "Situações de pagamento",
      url: "/cadastros/situacoes-pagamento",
      icon: CreditCard,
      permission: "cadastros.situacoes_pagamento.visualizar",
    },
    {
      title: "Origem da despesa",
      url: "/cadastros/origem-despesa",
      icon: Coins,
      permission: "cadastros.origem_despesa.visualizar",
    },
    {
      title: "Tipos de obra",
      url: "/cadastros/tipos-obra",
      icon: Film,
      permission: "cadastros.tipos_obra.visualizar",
    },
    {
      title: "Funções",
      url: "/cadastros/funcoes",
      icon: Briefcase,
      permission: "cadastros.funcoes.visualizar",
    },
    {
      title: "Países",
      url: "/cadastros/paises",
      icon: Globe2,
      permission: "cadastros.paises.visualizar",
    },
    {
      title: "Moedas",
      url: "/cadastros/moedas",
      icon: DollarSign,
      permission: "cadastros.moedas.visualizar",
    },
    {
      title: "Índices de reajuste",
      url: "/cadastros/indices",
      icon: TrendingUp,
      permission: "cadastros.indices.visualizar",
    },
    {
      title: "Orçamento",
      url: "/cadastros/orcamento",
      icon: Wallet,
      permission: "cadastros.orcamento.visualizar",
    },
  ],
};

const operacionalItems: NavItem[] = [
  { title: "Contratos", url: "/contratos", icon: FileText, permission: "contratos.visualizar" },
  { title: "Produtos", url: "/produtos", icon: Package, permission: "produtos.visualizar" },
  { title: "Conexos", url: "/conexos", icon: Link2 },
];

const adminItems: NavItem[] = [
  {
    title: "Administração",
    url: "/administracao",
    icon: Shield,
    permission: "administracao.acessar",
  },
];

/**
 * Rótulo do menu que revela o texto inteiro ao passar o mouse — mas só quando
 * ele está de fato cortado.
 *
 * O `title` fixo em todo item faria o navegador mostrar uma dica também no que
 * já se lê inteiro, e uma dica que repete o que está na tela é ruído. A medição
 * é uma leitura de layout por item, feita no `ref` (ou seja, uma vez, quando o
 * nó entra) — não custa nada em rolagem nem em render.
 *
 * ⚠️ A medição depende da largura do menu. Se ela virar ajustável, isto precisa
 * remedir — hoje `SIDEBAR_WIDTH` é constante.
 */
function RotuloMenu({ texto }: { texto: string }) {
  const [cortado, setCortado] = useState(false);
  const medir = useCallback((el: HTMLSpanElement | null) => {
    if (el) setCortado(el.scrollWidth > el.clientWidth + 1);
  }, []);
  return (
    <span ref={medir} className="truncate" title={cortado ? texto : undefined}>
      {texto}
    </span>
  );
}

export function AppSidebar() {
  const { state, setOpen } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (url: string) => pathname === url || pathname.startsWith(url + "/");
  const { has } = usePermissions();

  const visibleCadastros = cadastrosGroup.items.filter((i) => !i.permission || has(i.permission));
  const visibleOperacional = operacionalItems.filter((i) => !i.permission || has(i.permission));
  const visibleAdmin = adminItems.filter((i) => !i.permission || has(i.permission));

  const cadastrosOpen = cadastrosGroup.items.some((i) => isActive(i.url));
  const [openCadastros, setOpenCadastros] = useState(cadastrosOpen);

  return (
    <Sidebar collapsible="icon" variant="floating" className="border-r-0">
      <SidebarHeader className="p-0">
        <div className="flex h-[46px] items-center justify-center overflow-hidden px-2.5">
          <img
            src="/logo.png"
            alt="Conexos — Gestão de Direitos Conexos"
            className="h-full w-full object-contain"
          />
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={pathname === "/"} tooltip="Início">
                  <Link to="/">
                    <LayoutDashboard className="h-4 w-4" />
                    <span>Início</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Operacional</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <Collapsible
                open={openCadastros}
                onOpenChange={(open) => {
                  if (collapsed) {
                    setOpen(true);
                    setOpenCadastros(true);
                  } else {
                    setOpenCadastros(open);
                  }
                }}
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
                      {visibleCadastros.map((sub) => (
                        <SidebarMenuSubItem key={sub.url}>
                          <SidebarMenuSubButton asChild isActive={isActive(sub.url)}>
                            <Link to={sub.url}>
                              <sub.icon className="h-3.5 w-3.5" />
                              <RotuloMenu texto={sub.title} />
                            </Link>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>

              {visibleOperacional.map((item) => (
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

      <SidebarSeparator />
      <SidebarFooter>
        <SidebarMenu>
          {visibleAdmin.map((item) => (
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
        <div className="px-3 pb-1 pt-1 text-[10px] text-sidebar-foreground/45 group-data-[collapsible=icon]:hidden">
          Versão {APP_VERSION}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
