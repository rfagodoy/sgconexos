import { useState, useEffect, useCallback, useMemo } from "react";
import { Plus, Pencil, Trash2, UserCheck, UserX, Users } from "lucide-react";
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
import { UserSheet } from "./user-sheet";

const SHOW_ALL = Number.MAX_SAFE_INTEGER;

export function UsersTab() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | undefined>();
  const [deleting, setDeleting] = useState<ManagedUser | undefined>();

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

  function getProfileName(profileId: string) {
    return profiles.find((p) => p.id === profileId)?.name ?? "—";
  }

  const active = users.filter((u) => u.active).length;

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
        id: "_actions",
        header: "",
        type: "text",
        accessor: () => "",
        width: 90,
        render: (u) => (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <TooltipProvider>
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
    [profiles],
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
