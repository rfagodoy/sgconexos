import { useState, useEffect, useCallback, useMemo } from "react";
import { Plus, Pencil, UserCheck, UserX, Users, Lock, LockOpen } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable, type ColumnDef } from "@/components/conexos/data-table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ManagedUser } from "@/lib/admin/types";
import type { AccessProfile } from "@/lib/admin/types";
import { toast } from "@/lib/toast";
import { UserSheet } from "./user-sheet";

const SHOW_ALL = Number.MAX_SAFE_INTEGER;

export function UsersTab() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | undefined>();
  const [desbloqueando, setDesbloqueando] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [{ listUsers }, { listProfiles }] = await Promise.all([
      import("@/lib/admin/user-actions"),
      import("@/lib/admin/profile-actions"),
    ]);
    const [usuarios, perfis] = await Promise.all([listUsers(), listProfiles()]);
    setUsers(usuarios);
    setProfiles(perfis);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  function openNew() {
    setEditing(undefined);
    setSheetOpen(true);
  }
  function openEdit(usuario: ManagedUser) {
    setEditing(usuario);
    setSheetOpen(true);
  }

  /**
   * Levanta o bloqueio por tentativas na hora, sem esperar os 15 minutos.
   *
   * Recarrega a lista inteira em vez de só apagar o selo localmente: o estado
   * de bloqueio dos OUTROS usuários também pode ter mudado enquanto esta tela
   * estava aberta (o prazo corre sozinho), e mostrar "bloqueado" para quem já
   * liberou faria o administrador desbloquear quem não precisava.
   */
  async function desbloquear(usuario: ManagedUser) {
    setDesbloqueando(usuario.id);
    try {
      const { unlockUserAction } = await import("@/lib/admin/user-actions");
      await unlockUserAction({ data: { id: usuario.id } });
      toast.success(`Acesso de "${usuario.name}" desbloqueado.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao desbloquear.");
    } finally {
      setDesbloqueando(null);
    }
  }

  function getProfileName(profileId: string) {
    return profiles.find((perfil) => perfil.id === profileId)?.name ?? "—";
  }

  const active = users.filter((usuario) => usuario.active).length;
  const bloqueados = users.filter((usuario) => usuario.bloqueio.bloqueado).length;

  const columns = useMemo<ColumnDef<ManagedUser>[]>(
    () => [
      {
        id: "name",
        header: "Nome",
        type: "text",
        accessor: (usuario) => usuario.name,
        width: 200,
        grow: true,
        render: (usuario) => <span className="font-medium">{usuario.name}</span>,
      },
      {
        id: "login",
        header: "Login",
        type: "text",
        accessor: (usuario) => usuario.login,
        width: 140,
        render: (usuario) => <span className="font-mono text-xs">{usuario.login}</span>,
      },
      {
        id: "email",
        header: "E-mail",
        type: "text",
        accessor: (usuario) => usuario.email || "",
        width: 240,
        render: (usuario) => <span className="text-muted-foreground">{usuario.email || "—"}</span>,
      },
      {
        // O perfil EM VIGOR, que é o que dá as permissões. Quando ele veio do
        // grupo do AD e difere do perfil do cadastro (1.4.33), a célula diz.
        id: "perfil",
        header: "Perfil",
        type: "enum",
        accessor: (usuario) => getProfileName(usuario.profileId),
        enumOptions: profiles.map((perfil) => perfil.name),
        width: 200,
        render: (usuario) =>
          usuario.profileId === usuario.perfilBaseId ? (
            <Badge variant="outline" className="text-xs">
              {getProfileName(usuario.profileId)}
            </Badge>
          ) : (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Badge variant="outline" className="text-xs">
                      {getProfileName(usuario.profileId)}
                    </Badge>
                    <span className="truncate text-[11px] text-amber-700">pelo grupo do AD</span>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  Perfil atual pelo grupo do AD: {getProfileName(usuario.profileId)}. Perfil do
                  cadastro: {getProfileName(usuario.perfilBaseId)} — é o que vale quando a pessoa
                  não está em nenhum grupo mapeado.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ),
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (usuario) => (usuario.active ? "Ativo" : "Inativo"),
        enumOptions: ["Ativo", "Inativo"],
        width: 110,
        render: (usuario) =>
          usuario.active ? (
            <Badge
              variant="secondary"
              className="text-xs gap-1 text-emerald-700 bg-emerald-50 border-emerald-200"
            >
              <UserCheck className="h-3 w-3" /> Ativo
            </Badge>
          ) : (
            <Badge variant="secondary" className="text-xs gap-1 text-slate-500">
              <UserX className="h-3 w-3" /> Inativo
            </Badge>
          ),
      },
      {
        id: "acesso",
        header: "Acesso",
        type: "enum",
        accessor: (usuario) => (usuario.bloqueio.bloqueado ? "Bloqueado" : "Liberado"),
        enumOptions: ["Liberado", "Bloqueado"],
        width: 150,
        render: (usuario) =>
          usuario.bloqueio.bloqueado ? (
            <Badge
              variant="secondary"
              className="text-xs gap-1 text-amber-700 bg-amber-50 border-amber-200"
            >
              <Lock className="h-3 w-3" />
              Bloqueado
              {usuario.bloqueio.minutosRestantes !== null &&
                ` · ${usuario.bloqueio.minutosRestantes} min`}
            </Badge>
          ) : usuario.bloqueio.falhas > 0 ? (
            // Falha sem bloqueio ainda: quem está errando a senha aparece ANTES
            // de virar bloqueio, que é quando dá para ajudar sem ninguém travar.
            <span className="text-xs text-muted-foreground">
              {usuario.bloqueio.falhas} tentativa{usuario.bloqueio.falhas !== 1 ? "s" : ""}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          ),
      },
      {
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 96,
        render: (usuario) => (
          <div
            className="flex items-center justify-end gap-1"
            onClick={(evento) => evento.stopPropagation()}
          >
            <TooltipProvider>
              {usuario.bloqueio.bloqueado && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-amber-700 hover:text-amber-800"
                      disabled={desbloqueando === usuario.id}
                      onClick={() => desbloquear(usuario)}
                    >
                      <LockOpen className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Desbloquear acesso agora
                    {usuario.bloqueio.minutosRestantes !== null &&
                      ` (liberaria sozinho em ${usuario.bloqueio.minutosRestantes} min)`}
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => openEdit(usuario)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Editar usuário (inativar e reativar, com motivo)</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profiles, desbloqueando],
  );

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" />
              Usuários do sistema
            </CardTitle>
            <CardDescription className="mt-1">
              {users.length} usuário{users.length !== 1 ? "s" : ""} cadastrado
              {users.length !== 1 ? "s" : ""} · {active} ativo{active !== 1 ? "s" : ""}
              {bloqueados > 0 && (
                <span className="text-amber-700"> · {bloqueados} com acesso bloqueado</span>
              )}
            </CardDescription>
          </div>
          <Button size="sm" onClick={openNew} className="shrink-0">
            <Plus className="h-4 w-4 mr-1.5" />
            Novo usuário
          </Button>
        </CardHeader>
        <CardContent>
          <DataTable<ManagedUser>
            gridId="admin-usuarios"
            rows={users}
            columns={columns}
            search=""
            pageSize={SHOW_ALL}
            getRowId={(usuario) => usuario.id}
            containerHeight=""
          />
        </CardContent>
      </Card>

      <UserSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        user={editing}
        profiles={profiles}
        onSaved={reload}
      />
    </>
  );
}
