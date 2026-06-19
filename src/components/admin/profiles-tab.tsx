import { useState, useEffect, useCallback } from "react";
import { Plus, Pencil, Trash2, Lock, ShieldCheck } from "lucide-react";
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
import type { AccessProfile } from "@/lib/admin/types";
import { ProfileSheet } from "./profile-sheet";

export function ProfilesTab() {
  const [profiles, setProfiles] = useState<AccessProfile[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing,   setEditing]   = useState<AccessProfile | undefined>();
  const [deleting,  setDeleting]  = useState<AccessProfile | undefined>();

  const reload = useCallback(async () => {
    const { listProfiles } = await import("@/lib/admin/profile-actions");
    setProfiles(await listProfiles());
  }, []);

  useEffect(() => { reload(); }, [reload]);

  function openNew() { setEditing(undefined); setSheetOpen(true); }
  function openEdit(p: AccessProfile) { setEditing(p); setSheetOpen(true); }

  async function confirmDelete() {
    if (!deleting) return;
    const { deleteProfileAction } = await import("@/lib/admin/profile-actions");
    await deleteProfileAction({ data: { id: deleting.id } });
    setDeleting(undefined);
    reload();
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              Perfis de acesso
            </CardTitle>
            <CardDescription className="mt-1">
              Gerencie perfis personalizados com permissões por módulo.
              Perfis de sistema são somente leitura.
            </CardDescription>
          </div>
          <Button size="sm" onClick={openNew} className="shrink-0">
            <Plus className="h-4 w-4 mr-1.5" />
            Novo perfil
          </Button>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead className="text-center">Permissões</TableHead>
                <TableHead className="text-center">Tipo</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {profiles.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground max-w-[260px] truncate">
                    {p.description || "—"}
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge variant="secondary" className="tabular-nums">
                      {p.permissions.length}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    {p.isSystem ? (
                      <Badge variant="outline" className="text-xs gap-1">
                        <Lock className="h-3 w-3" />
                        Sistema
                      </Badge>
                    ) : (
                      <Badge className="text-xs">Personalizado</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7"
                              onClick={() => openEdit(p)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{p.isSystem ? "Visualizar" : "Editar"}</TooltipContent>
                        </Tooltip>
                        {!p.isSystem && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon"
                                className="h-7 w-7 text-destructive hover:text-destructive"
                                onClick={() => setDeleting(p)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Excluir perfil</TooltipContent>
                          </Tooltip>
                        )}
                      </TooltipProvider>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <ProfileSheet open={sheetOpen} onOpenChange={setSheetOpen}
        profile={editing} onSaved={reload} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir perfil?</AlertDialogTitle>
            <AlertDialogDescription>
              O perfil <strong>"{deleting?.name}"</strong> será removido permanentemente.
              Usuários com este perfil ficarão sem perfil de acesso atribuído.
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
