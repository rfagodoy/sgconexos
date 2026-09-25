import { useState, useEffect, useCallback, useMemo } from "react";
import { Plus, Pencil, Trash2, UserCheck, UserX, Users, Lock, LockOpen } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataTable, type ColumnDef } from "@/components/conexos/data-table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  const [deleting, setDeleting] = useState<ManagedUser | undefined>();
  const [desbloqueando, setDesbloqueando] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [{ listUsers }, { listProfiles }] = await Promise.all([
      import("@/lib/admin/user-actions"),
      import("@/lib/admin/profile-actions"),
    ]);
    const [u, p] = await Promise.all([listUsers(), listProfiles()]);
    setUsers(u);
    setProfiles(p);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  function openNew() {
    setEditing(undefined);
    setSheetOpen(true);
  }
  function openEdit(u: ManagedUser) {
    setEditing(u);
    setSheetOpen(true);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const { deleteUserAction } = await import("@/lib/admin/user-actions");
    await deleteUserAction({ data: { id: deleting.id } });
    setDeleting(undefined);
    reload();
  }

  /**
   * Levanta o bloqueio por tentativas na hora, sem esperar os 15 minutos.
   *
   * Recarrega a lista inteira em vez de só apagar o selo localmente: o estado
   * de bloqueio dos OUTROS usuários também pode ter mudado enquanto esta tela
   * estava aberta (o prazo corre sozinho), e mostrar "bloqueado" para quem já
   * liberou faria o administrador desbloquear quem não precisava.
   */
  async function desbloquear(u: ManagedUser) {
    setDesbloqueando(u.id);
    try {
      const { unlockUserAction } = await import("@/lib/admin/user-actions");
      await unlockUserAction({ data: { id: u.id } });
      toast.success(`Acesso de "${u.name}" desbloqueado.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao desbloquear.");
    } finally {
      setDesbloqueando(null);
    }
  }

  function getProfileName(profileId: string) {
    return profiles.find((p) => p.id === profileId)?.name ?? "—";
  }

  const active = users.filter((u) => u.active).length;
  const bloqueados = users.filter((u) => u.bloqueio.bloqueado).length;

  const columns = useMemo<ColumnDef<ManagedUser>[]>(
    () => [
      {
        id: "name",
        header: "Nome",
        type: "text",
        accessor: (u) => u.name,
        width: 200,
        grow: true,
        render: (u) => <span className="font-medium">{u.name}</span>,
      },
      {
        id: "login",
        header: "Login",
        type: "text",
        accessor: (u) => u.login,
        width: 140,
        render: (u) => <span className="font-mono text-xs">{u.login}</span>,
      },
      {
        id: "email",
        header: "E-mail",
        type: "text",
        accessor: (u) => u.email || "",
        width: 240,
        render: (u) => <span className="text-muted-foreground">{u.email || "—"}</span>,
      },
      {
        id: "perfil",
        header: "Perfil",
        type: "enum",
        accessor: (u) => getProfileName(u.profileId),
        enumOptions: profiles.map((p) => p.name),
        width: 160,
        render: (u) => (
          <Badge variant="outline" className="text-xs">
            {getProfileName(u.profileId)}
          </Badge>
        ),
      },
      {
        id: "status",
        header: "Status",
        type: "enum",
        accessor: (u) => (u.active ? "Ativo" : "Inativo"),
        enumOptions: ["Ativo", "Inativo"],
        width: 110,
        render: (u) =>
          u.active ? (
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
        accessor: (u) => (u.bloqueio.bloqueado ? "Bloqueado" : "Liberado"),
        enumOptions: ["Liberado", "Bloqueado"],
        width: 150,
        render: (u) =>
          u.bloqueio.bloqueado ? (
            <Badge
              variant="secondary"
              className="text-xs gap-1 text-amber-700 bg-amber-50 border-amber-200"
            >
              <Lock className="h-3 w-3" />
              Bloqueado
              {u.bloqueio.minutosRestantes !== null && ` · ${u.bloqueio.minutosRestantes} min`}
            </Badge>
          ) : u.bloqueio.falhas > 0 ? (
            // Falha sem bloqueio ainda: quem está errando a senha aparece ANTES
            // de virar bloqueio, que é quando dá para ajudar sem ninguém travar.
            <span className="text-xs text-muted-foreground">
              {u.bloqueio.falhas} tentativa{u.bloqueio.falhas !== 1 ? "s" : ""}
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
        width: 124,
        render: (u) => (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <TooltipProvider>
              {u.bloqueio.bloqueado && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-amber-700 hover:text-amber-800"
                      disabled={desbloqueando === u.id}
                      onClick={() => desbloquear(u)}
                    >
                      <LockOpen className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Desbloquear acesso agora
                    {u.bloqueio.minutosRestantes !== null &&
                      ` (liberaria sozinho em ${u.bloqueio.minutosRestantes} min)`}
                  </TooltipContent>
                </Tooltip>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => openEdit(u)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Editar usuário</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    onClick={() => setDeleting(u)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Excluir usuário</TooltipContent>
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
            getRowId={(u) => u.id}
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

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir usuário?</AlertDialogTitle>
            <AlertDialogDescription>
              O usuário <strong>"{deleting?.name}"</strong> ({deleting?.login}) será removido
              permanentemente. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
