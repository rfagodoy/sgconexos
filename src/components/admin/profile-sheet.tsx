import { useState, useEffect } from "react";
import { Shield, FolderKanban, FileText, Package, Link2, Check } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { AccessProfile } from "@/lib/admin/types";
import { TODAS_PERMISSOES, usePermissions, type Permissao } from "@/lib/auth/permissions";

// ─── Definição dos módulos ────────────────────────────────────────────────────

type CrudPerms = {
  visualizar: Permissao;
  incluir: Permissao;
  alterar: Permissao;
  excluir: Permissao;
};
type CadastroRow = { id: string; label: string; perms: CrudPerms };

const CADASTROS: CadastroRow[] = [
  {
    id: "pessoas",
    label: "Pessoas / Clientes / Fornecedores",
    perms: {
      visualizar: "cadastros.pessoas.visualizar",
      incluir: "cadastros.pessoas.incluir",
      alterar: "cadastros.pessoas.alterar",
      excluir: "cadastros.pessoas.excluir",
    },
  },
  {
    id: "tipos_solicitacao",
    label: "Tipos de solicitação",
    perms: {
      visualizar: "cadastros.tipos_solicitacao.visualizar",
      incluir: "cadastros.tipos_solicitacao.incluir",
      alterar: "cadastros.tipos_solicitacao.alterar",
      excluir: "cadastros.tipos_solicitacao.excluir",
    },
  },
  {
    id: "situacoes_pagamento",
    label: "Situações de pagamento",
    perms: {
      visualizar: "cadastros.situacoes_pagamento.visualizar",
      incluir: "cadastros.situacoes_pagamento.incluir",
      alterar: "cadastros.situacoes_pagamento.alterar",
      excluir: "cadastros.situacoes_pagamento.excluir",
    },
  },
  {
    id: "origem_despesa",
    label: "Origem da despesa",
    perms: {
      visualizar: "cadastros.origem_despesa.visualizar",
      incluir: "cadastros.origem_despesa.incluir",
      alterar: "cadastros.origem_despesa.alterar",
      excluir: "cadastros.origem_despesa.excluir",
    },
  },
  {
    id: "tipos_obra",
    label: "Tipos de obra",
    perms: {
      visualizar: "cadastros.tipos_obra.visualizar",
      incluir: "cadastros.tipos_obra.incluir",
      alterar: "cadastros.tipos_obra.alterar",
      excluir: "cadastros.tipos_obra.excluir",
    },
  },
  {
    id: "funcoes",
    label: "Funções",
    perms: {
      visualizar: "cadastros.funcoes.visualizar",
      incluir: "cadastros.funcoes.incluir",
      alterar: "cadastros.funcoes.alterar",
      excluir: "cadastros.funcoes.excluir",
    },
  },
  {
    id: "paises",
    label: "Países",
    perms: {
      visualizar: "cadastros.paises.visualizar",
      incluir: "cadastros.paises.incluir",
      alterar: "cadastros.paises.alterar",
      excluir: "cadastros.paises.excluir",
    },
  },
  {
    id: "moedas",
    label: "Moedas",
    perms: {
      visualizar: "cadastros.moedas.visualizar",
      incluir: "cadastros.moedas.incluir",
      alterar: "cadastros.moedas.alterar",
      excluir: "cadastros.moedas.excluir",
    },
  },
  {
    id: "indices",
    label: "Índices de reajuste",
    perms: {
      visualizar: "cadastros.indices.visualizar",
      incluir: "cadastros.indices.incluir",
      alterar: "cadastros.indices.alterar",
      excluir: "cadastros.indices.excluir",
    },
  },
  {
    id: "orcamento",
    label: "Orçamento",
    perms: {
      visualizar: "cadastros.orcamento.visualizar",
      incluir: "cadastros.orcamento.incluir",
      alterar: "cadastros.orcamento.alterar",
      excluir: "cadastros.orcamento.excluir",
    },
  },
];

const CRUD_COLS: { key: keyof CrudPerms; label: string }[] = [
  { key: "visualizar", label: "Visualizar" },
  { key: "incluir", label: "Incluir" },
  { key: "alterar", label: "Alterar" },
  { key: "excluir", label: "Excluir" },
];

const SIMPLES_CRUD: { id: string; label: string; icon: React.ReactNode; perms: CrudPerms }[] = [
  {
    id: "contratos",
    label: "Contratos",
    icon: <FileText className="h-4 w-4" />,
    perms: {
      visualizar: "contratos.visualizar",
      incluir: "contratos.incluir",
      alterar: "contratos.alterar",
      excluir: "contratos.excluir",
    },
  },
  {
    id: "produtos",
    label: "Produtos",
    icon: <Package className="h-4 w-4" />,
    perms: {
      visualizar: "produtos.visualizar",
      incluir: "produtos.incluir",
      alterar: "produtos.alterar",
      excluir: "produtos.excluir",
    },
  },
];

const CONEXOS_PERMS: { perm: Permissao; label: string; description: string }[] = [
  {
    // 1.4.28. Antes qualquer login lia a grade; a migração 052 concedeu esta
    // permissão a todos os perfis que existiam, para nada mudar no dia.
    perm: "conexos.visualizar",
    label: "Visualizar conexos",
    description: "Ver a grade de conexos, o painel e a lista de cargas",
  },
  {
    perm: "conexos.editar",
    label: "Alterar conteúdo",
    description: "Editar campos diretamente na tabela de conexos",
  },
  {
    perm: "conexos.exportar",
    label: "Exportar para XLS",
    description: "Baixar os registros filtrados em planilha",
  },
  {
    perm: "conexos.importar",
    label: "Importar histórico",
    description: "Carregar lotes de registros via arquivo",
  },
  {
    // Separada de "Gerenciar colunas" de propósito: guardar um arranjo de
    // colunas para si é rotina; renomear uma coluna muda o rótulo na tela de
    // TODO MUNDO. Riscos de tamanhos diferentes merecem caixinhas diferentes.
    perm: "conexos.salvar_visao",
    label: "Salvar visões",
    description: "Guardar o arranjo de colunas e filtros como visão — que vale para todos",
  },
  {
    perm: "conexos.gerenciar_colunas",
    label: "Gerenciar colunas",
    description: "Adicionar, remover e reordenar colunas da tabela",
  },
  {
    // 1.1.15. Só lê, mas mostra os valores da base inteira lado a lado com o
    // SharePoint — por isso nasce só no Administrador (migração 031).
    perm: "conexos.conferir_sharepoint",
    label: "Conferir com o SharePoint",
    description:
      "Comparar a planilha do SharePoint com os conexos e ver o motivo de cada diferença",
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function cadAllPerms(cad: CadastroRow) {
  return CRUD_COLS.map((coluna) => cad.perms[coluna.key]);
}
function colAllPerms(key: keyof CrudPerms) {
  return CADASTROS.map((cadastro) => cadastro.perms[key]);
}

function checkState(list: Permissao[], perms: Set<Permissao>): boolean | "indeterminate" {
  const marcadas = list.filter((perm) => perms.has(perm)).length;
  return marcadas === 0 ? false : marcadas === list.length ? true : "indeterminate";
}

// ─── Componente principal ─────────────────────────────────────────────────────

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile?: AccessProfile;
  onSaved?: () => void;
};

export function ProfileSheet({ open, onOpenChange, profile, onSaved }: Props) {
  const isEdit = !!profile;
  const isSystem = !!profile?.isSystem;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [perms, setPerms] = useState<Set<Permissao>>(new Set());
  const [saving, setSaving] = useState(false);
  const disabled = isSystem || saving;

  // Só concede o que tem (1.4.31): o servidor recusa marcar uma permissão que
  // quem edita não tem. Ela fica desligada na tela, a não ser que o perfil já
  // a tivesse ao abrir — essa pode ser desmarcada e remarcada, porque não
  // entra nada novo. No próprio perfil isso deixa só desmarcar.
  const { all: minhasPermissoes } = usePermissions();
  const concedivel = (perm: Permissao) =>
    minhasPermissoes.has(perm) || !!profile?.permissions.includes(perm);
  const travada = (perm: Permissao) => disabled || !concedivel(perm);

  useEffect(() => {
    if (open) {
      setName(profile?.name ?? "");
      setDescription(profile?.description ?? "");
      // Só as permissões que o sistema ainda conhece (1.4.31): chave antiga
      // que ficou gravada no perfil (renomeada em 2026) faria o servidor
      // recusar o salvamento com "permissão desconhecida" — ela não aparece
      // na tela nem vale para nada, então sai ao salvar.
      setPerms(
        new Set((profile?.permissions ?? []).filter((chave) => TODAS_PERMISSOES.includes(chave))),
      );
    }
  }, [open, profile]);

  function toggle(perm: Permissao) {
    if (!concedivel(perm)) return;
    setPerms((anterior) => {
      const proximas = new Set(anterior);
      if (proximas.has(perm)) proximas.delete(perm);
      else proximas.add(perm);
      return proximas;
    });
  }

  function toggleMany(list: Permissao[], check: boolean) {
    setPerms((anterior) => {
      const proximas = new Set(anterior);
      list
        .filter(concedivel)
        .forEach((perm) => (check ? proximas.add(perm) : proximas.delete(perm)));
      return proximas;
    });
  }

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const data = {
        name: name.trim(),
        description: description.trim(),
        permissions: Array.from(perms),
      };
      if (isEdit && profile) {
        const { updateProfileAction } = await import("@/lib/admin/profile-actions");
        await updateProfileAction({ data: { id: profile.id, ...data } });
      } else {
        const { createProfileAction } = await import("@/lib/admin/profile-actions");
        await createProfileAction({ data });
      }
      onSaved?.();
      onOpenChange(false);
    } catch (erro) {
      // A recusa do servidor (1.4.31: tirar o acesso à Administração do próprio
      // perfil ou do último administrador) aparece, e o formulário continua
      // aberto com o que foi marcado. Antes a falha sumia sem aviso.
      toast.error(erro instanceof Error ? erro.message : "Não foi possível salvar o perfil.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col w-full sm:max-w-[620px] gap-0 p-0" side="right">
        {/* ── Cabeçalho fixo ──────────────────────────────────────────────── */}
        <div className="shrink-0 border-b border-border px-6 py-5 space-y-4">
          <SheetHeader className="space-y-0.5 p-0">
            <SheetTitle className="text-lg">{isEdit ? "Editar perfil" : "Novo perfil"}</SheetTitle>
            <SheetDescription>
              {isSystem
                ? "Perfis de sistema têm permissões fixas e não podem ser editados."
                : "Defina o nome, a descrição e as permissões concedidas a este perfil."}
            </SheetDescription>
          </SheetHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label
                htmlFor="profile-name"
                className="text-xs font-medium text-muted-foreground uppercase tracking-wide"
              >
                Nome do perfil
              </Label>
              <Input
                id="profile-name"
                placeholder="Ex.: Operador de Contratos"
                value={name}
                onChange={(evento) => setName(evento.target.value)}
                disabled={disabled}
                maxLength={450}
              />
            </div>
            <div className="space-y-1.5">
              <Label
                htmlFor="profile-desc"
                className="text-xs font-medium text-muted-foreground uppercase tracking-wide"
              >
                Descrição
              </Label>
              <Input
                id="profile-desc"
                placeholder="Papel deste perfil…"
                value={description}
                onChange={(evento) => setDescription(evento.target.value)}
                disabled={disabled}
                maxLength={1000}
              />
            </div>
          </div>
        </div>

        {/* ── Permissões (scrollável) ─────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Permissões por módulo
            </span>
            <Badge variant="secondary" className="tabular-nums text-xs">
              {perms.size} concedida{perms.size !== 1 ? "s" : ""}
            </Badge>
          </div>
          {!isSystem && TODAS_PERMISSOES.some((perm) => !concedivel(perm)) && (
            <p className="text-xs text-muted-foreground">
              As opções desligadas são permissões que você não tem: só um administrador que as tenha
              pode concedê-las.
            </p>
          )}

          {/* Administração */}
          <ModuleSection icon={<Shield className="h-4 w-4" />} title="Administração">
            <div className="space-y-2">
              {[
                {
                  perm: "administracao.acessar" as const,
                  label: "Acessar",
                  description: "Criar e editar usuários e perfis de acesso",
                },
                {
                  perm: "administracao.configuracoes" as const,
                  label: "Gerenciar configurações",
                  description: "Configurar servidor de e-mail e parâmetros do sistema",
                },
                {
                  perm: "administracao.historico" as const,
                  label: "Consultar histórico",
                  description:
                    "Ver quem incluiu, alterou ou excluiu cada cadastro, com os valores antes e depois",
                },
              ].map((item) => (
                <div
                  key={item.perm}
                  className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/20"
                >
                  <div className="space-y-0.5 mr-4">
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="text-xs text-muted-foreground">{item.description}</p>
                  </div>
                  <Switch
                    checked={perms.has(item.perm)}
                    onCheckedChange={() => toggle(item.perm)}
                    disabled={travada(item.perm)}
                  />
                </div>
              ))}
            </div>
          </ModuleSection>

          {/* Cadastros — matriz */}
          <ModuleSection icon={<FolderKanban className="h-4 w-4" />} title="Cadastros">
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col />
                  <col className="w-[84px]" />
                  <col className="w-[72px]" />
                  <col className="w-[72px]" />
                  <col className="w-[72px]" />
                </colgroup>
                <thead>
                  <tr className="bg-muted/60 border-b">
                    {/* Primeira coluna: rótulo + seleção global de todas as linhas */}
                    <th className="text-left pl-4 pr-2 py-2">
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">
                          Cadastro
                        </span>
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={checkState(CADASTROS.flatMap(cadAllPerms), perms)}
                            onCheckedChange={(marcado) =>
                              toggleMany(CADASTROS.flatMap(cadAllPerms), marcado === true)
                            }
                            disabled={disabled}
                          />
                          <span className="text-xs text-muted-foreground">Todos</span>
                        </div>
                      </div>
                    </th>
                    {/* Colunas de permissão: rótulo em cima, checkbox de seleção de coluna embaixo — alinhados com os dados */}
                    {CRUD_COLS.map((col) => (
                      <th key={col.key} className="px-1 py-2">
                        <div className="flex flex-col items-center gap-2">
                          <span className="text-xs font-semibold text-muted-foreground">
                            {col.label}
                          </span>
                          <Checkbox
                            checked={checkState(colAllPerms(col.key), perms)}
                            onCheckedChange={(marcado) =>
                              toggleMany(colAllPerms(col.key), marcado === true)
                            }
                            disabled={disabled}
                            title={`Selecionar todos — ${col.label}`}
                          />
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {CADASTROS.map((cad) => {
                    const rowPerms = cadAllPerms(cad);
                    return (
                      <tr key={cad.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-2.5">
                            <Checkbox
                              checked={checkState(rowPerms, perms)}
                              onCheckedChange={(marcado) => toggleMany(rowPerms, marcado === true)}
                              disabled={disabled}
                            />
                            <span className="text-xs">{cad.label}</span>
                          </div>
                        </td>
                        {CRUD_COLS.map((col) => (
                          <td key={col.key} className="py-2.5 px-1">
                            <div className="flex justify-center">
                              <Checkbox
                                checked={perms.has(cad.perms[col.key])}
                                onCheckedChange={() => toggle(cad.perms[col.key])}
                                disabled={travada(cad.perms[col.key])}
                              />
                            </div>
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ModuleSection>

          {/* Contratos e Produtos — chips de permissão */}
          {SIMPLES_CRUD.map((mod) => (
            <ModuleSection key={mod.id} icon={mod.icon} title={mod.label}>
              <div className="flex flex-wrap gap-2">
                {CRUD_COLS.map((col) => {
                  const active = perms.has(mod.perms[col.key]);
                  const chipTravado = travada(mod.perms[col.key]);
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => !chipTravado && toggle(mod.perms[col.key])}
                      disabled={chipTravado}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium border transition-all select-none",
                        active
                          ? "bg-primary/10 text-primary border-primary/40 shadow-sm"
                          : "bg-transparent text-muted-foreground border-border hover:bg-muted/60 hover:text-foreground",
                        chipTravado && "opacity-50 cursor-default",
                      )}
                    >
                      {active ? (
                        <Check className="h-3 w-3 shrink-0" />
                      ) : (
                        <span className="h-3 w-3 shrink-0 rounded-full border border-current opacity-40" />
                      )}
                      {col.label}
                    </button>
                  );
                })}
              </div>
            </ModuleSection>
          ))}

          {/* Conexos — switches */}
          <ModuleSection icon={<Link2 className="h-4 w-4" />} title="Conexos">
            <div className="space-y-2">
              {CONEXOS_PERMS.map((item) => (
                <div
                  key={item.perm}
                  className="flex items-center justify-between rounded-lg border bg-card px-4 py-3 transition-colors hover:bg-muted/20"
                >
                  <div className="space-y-0.5 mr-4">
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="text-xs text-muted-foreground">{item.description}</p>
                  </div>
                  <Switch
                    checked={perms.has(item.perm)}
                    onCheckedChange={() => toggle(item.perm)}
                    disabled={travada(item.perm)}
                  />
                </div>
              ))}
            </div>
          </ModuleSection>
        </div>

        {/* ── Rodapé fixo ─────────────────────────────────────────────────── */}
        <SheetFooter className="shrink-0 border-t border-border px-6 py-4">
          {isSystem ? (
            <Button variant="outline" onClick={() => onOpenChange(false)} className="w-full">
              Fechar
            </Button>
          ) : (
            <Button onClick={handleSave} disabled={!name.trim() || saving} className="w-full">
              {saving ? "Salvando…" : isEdit ? "Salvar alterações" : "Criar perfil"}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ModuleSection({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <span className="text-primary">{icon}</span>
        {title}
      </div>
      {children}
    </div>
  );
}
