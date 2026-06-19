import { useState, useEffect, useCallback } from "react";
import { Plus, Pencil, Trash2, UserCheck, UserX, Users } from "lucide-react";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ManagedUser }    from "@/lib/admin/types";
import type { AccessProfile }  from "@/lib/admin/types";
import { UserSheet } from "./user-sheet";

export function UsersTab() {
  const [users,    setUsers]    = useState<ManagedUser[]>([]);
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing,   setEditing]   = useState<ManagedUser | undefined>();
  const [deleting,  setDeleting]  = useState<ManagedUser | undefined>();

  const reload = useCallback(async () => {
    const [{ listUsers }, { listProfiles }] = await Promise.all([
      import("@/lib/admin/user-actions"),
      import("@/lib/admin/profile-actions"),
    ]);
    const [u, p] = await Promise.all([listUsers(), listProfiles()]);
    setUsers(u);
    setProfiles(p);
  }, []);

  useEffect(() => { reload(); }, [reload]);

  function openNew() { setEditing(undefined); setSheetOpen(true); }
  function openEdit(u: ManagedUser) { setEditing(u); setSheetOpen(true); }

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
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Login</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead>Perfil</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    Nenhum usuário cadastrado.
                  </TableCell>
                </TableRow>
              ) : (
                users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">{u.name}</TableCell>
                    <TableCell className="font-mono text-xs">{u.login}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{u.email || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">
                        {getProfileName(u.profileId)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      {u.active ? (
                        <Badge variant="secondary"
                          className="text-xs gap-1 text-emerald-700 bg-emerald-50 border-emerald-200">
                          <UserCheck className="h-3 w-3" /> Ativo
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs gap-1 text-slate-500">
                          <UserX className="h-3 w-3" /> Inativo
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7"
                                onClick={() => openEdit(u)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Editar usuário</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={() => setDeleting(u)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Excluir usuário</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <UserSheet open={sheetOpen} onOpenChange={setSheetOpen}
        user={editing} profiles={profiles} onSaved={reload} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir usuário?</AlertDialogTitle>
            <AlertDialogDescription>
              O usuário <strong>"{deleting?.name}"</strong> ({deleting?.login})
              será removido permanentemente. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
