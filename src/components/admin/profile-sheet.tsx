import { useState, useEffect } from "react";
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
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import type { AccessProfile } from "@/lib/admin/types";
import type { Permissao } from "@/lib/auth/permissions";
import { createProfile, updateProfile } from "@/lib/admin/profiles-store";

type ModuleItem = { perm: Permissao; label: string };
type ModuleGroup = { id: string; label: string; items: ModuleItem[] };

const MODULE_GROUPS: ModuleGroup[] = [
  {
    id: "cadastros",
    label: "Cadastros",
    items: [
      { perm: "cadastros.ver", label: "Visualizar" },
      { perm: "cadastros.editar", label: "Editar" },
    ],
  },
  {
    id: "contratos",
    label: "Contratos",
    items: [
      { perm: "contratos.ver", label: "Visualizar" },
      { perm: "contratos.editar", label: "Editar" },
    ],
  },
  {
    id: "produtos",
    label: "Produtos",
    items: [
      { perm: "produtos.ver", label: "Visualizar" },
      { perm: "produtos.editar", label: "Editar" },
      { perm: "produtos.gerar_conexos", label: "Gerar conexos" },
    ],
  },
  {
    id: "conexos",
    label: "Conexos",
    items: [
      { perm: "conexos.ver", label: "Visualizar" },
      { perm: "conexos.editar", label: "Editar" },
      { perm: "conexos.gerar_complemento", label: "Gerar complemento" },
      { perm: "conexos.importar", label: "Importar histórico" },
      { perm: "conexos.atualizar_em_massa", label: "Atualizar em massa" },
      { perm: "conexos.exportar", label: "Exportar" },
      { perm: "conexos.gerenciar_colunas", label: "Gerenciar colunas" },
    ],
  },
  {
    id: "administracao",
    label: "Administração",
    items: [{ perm: "administracao.ver", label: "Acessar" }],
  },
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile?: AccessProfile;
};

export function ProfileSheet({ open, onOpenChange, profile }: Props) {
  const isEdit = !!profile;
  const isSystem = !!profile?.isSystem;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [perms, setPerms] = useState<Set<Permissao>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(profile?.name ?? "");
      setDescription(profile?.description ?? "");
      setPerms(new Set(profile?.permissions ?? []));
    }
  }, [open, profile]);

  function toggle(perm: Permissao) {
    setPerms((prev) => {
      const next = new Set(prev);
      if (next.has(perm)) next.delete(perm);
      else next.add(perm);
      return next;
    });
  }

  function toggleModule(group: ModuleGroup, check: boolean) {
    setPerms((prev) => {
      const next = new Set(prev);
      for (const item of group.items) {
        if (check) next.add(item.perm);
        else next.delete(item.perm);
      }
      return next;
    });
  }

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const data = {
        name,
        description,
        permissions: Array.from(perms),
      };
      if (isEdit && profile) {
        updateProfile(profile.id, data);
      } else {
        createProfile(data);
      }
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col w-full sm:max-w-[580px]" side="right">
        <SheetHeader className="space-y-1 shrink-0">
          <SheetTitle>{isEdit ? "Editar perfil" : "Novo perfil"}</SheetTitle>
          <SheetDescription>
            {isSystem
              ? "Perfis de sistema têm permissões fixas e não podem ser editados."
              : "Defina o nome e as permissões concedidas a este perfil."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto py-4 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="profile-name">Nome do perfil</Label>
            <Input
              id="profile-name"
              placeholder="Ex.: Operador de Contratos"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isSystem || saving}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="profile-desc">Descrição</Label>
            <Textarea
              id="profile-desc"
              placeholder="Descreva brevemente o papel deste perfil…"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isSystem || saving}
            />
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Permissões por módulo</Label>
              <Badge variant="secondary" className="tabular-nums text-xs">
                {perms.size} concedida{perms.size !== 1 ? "s" : ""}
              </Badge>
            </div>

            {MODULE_GROUPS.map((group) => {
              const allChecked = group.items.every((i) => perms.has(i.perm));
              const someChecked = group.items.some((i) => perms.has(i.perm));

              return (
                <div
                  key={group.id}
                  className="rounded-md border border-border bg-muted/30 p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`module-${group.id}`}
                      checked={allChecked ? true : someChecked ? "indeterminate" : false}
                      onCheckedChange={(v) => toggleModule(group, v === true)}
                      disabled={isSystem || saving}
                    />
                    <label
                      htmlFor={`module-${group.id}`}
                      className="text-sm font-semibold cursor-pointer"
                    >
                      {group.label}
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 pl-6">
                    {group.items.map((item) => (
                      <div key={item.perm} className="flex items-center gap-1.5">
                        <Checkbox
                          id={item.perm}
                          checked={perms.has(item.perm)}
                          onCheckedChange={() => toggle(item.perm)}
                          disabled={isSystem || saving}
                        />
                        <label
                          htmlFor={item.perm}
                          className="text-xs text-muted-foreground cursor-pointer select-none"
                        >
                          {item.label}
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <SheetFooter className="shrink-0 pt-2 border-t border-border">
          {isSystem ? (
            <Button variant="outline" onClick={() => onOpenChange(false)} className="w-full">
              Fechar
            </Button>
          ) : (
            <Button
              onClick={handleSave}
              disabled={!name.trim() || saving}
              className="w-full"
            >
              {saving ? "Salvando…" : isEdit ? "Salvar alterações" : "Criar perfil"}
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
