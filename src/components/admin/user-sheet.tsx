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
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Info } from "lucide-react";
import type { ManagedUser } from "@/lib/admin/types";
import { useProfiles } from "@/lib/admin/profiles-store";
import { createUser, updateUser } from "@/lib/admin/users-store";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user?: ManagedUser;
};

export function UserSheet({ open, onOpenChange, user }: Props) {
  const profiles = useProfiles();
  const isEdit = !!user;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState("");
  const [profileId, setProfileId] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setName(user?.name ?? "");
      setEmail(user?.email ?? "");
      setLogin(user?.login ?? "");
      setProfileId(user?.profileId ?? "");
      setActive(user?.active ?? true);
      setErrors({});
    }
  }, [open, user]);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = "Nome é obrigatório.";
    if (!login.trim()) e.login = "Login é obrigatório.";
    if (!profileId) e.profileId = "Selecione um perfil.";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      e.email = "Endereço de e-mail inválido.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setSaving(true);
    try {
      const data = {
        name: name.trim(),
        email: email.trim(),
        login: login.trim().toLowerCase(),
        profileId,
        active,
        adSync: false,
      };
      if (isEdit && user) {
        updateUser(user.id, data);
      } else {
        createUser(data);
      }
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col w-full sm:max-w-[480px]" side="right">
        <SheetHeader className="space-y-1 shrink-0">
          <SheetTitle>{isEdit ? "Editar usuário" : "Novo usuário"}</SheetTitle>
          <SheetDescription>
            Preencha os dados e atribua um perfil de acesso ao usuário.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="user-name">Nome completo</Label>
            <Input
              id="user-name"
              placeholder="Ex.: Maria Silva"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={saving}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="user-login">Login de rede</Label>
            <Input
              id="user-login"
              placeholder="Ex.: maria.silva"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              disabled={saving}
            />
            {errors.login && (
              <p className="text-xs text-destructive">{errors.login}</p>
            )}
            <p className="text-xs text-muted-foreground">
              Usuário de domínio (futuro: validado no Active Directory).
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="user-email">
              E-mail{" "}
              <span className="text-muted-foreground font-normal">(opcional)</span>
            </Label>
            <Input
              id="user-email"
              type="email"
              placeholder="Ex.: maria.silva@empresa.com.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={saving}
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="user-profile">Perfil de acesso</Label>
            <Select
              value={profileId}
              onValueChange={setProfileId}
              disabled={saving}
            >
              <SelectTrigger id="user-profile">
                <SelectValue placeholder="Selecione um perfil…" />
              </SelectTrigger>
              <SelectContent>
                {profiles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.profileId && (
              <p className="text-xs text-destructive">{errors.profileId}</p>
            )}
          </div>

          <Separator />

          <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Usuário ativo</p>
              <p className="text-xs text-muted-foreground">
                Usuários inativos não podem fazer login no sistema.
              </p>
            </div>
            <Switch
              checked={active}
              onCheckedChange={setActive}
              disabled={saving}
            />
          </div>

          <div className="flex items-start gap-2 rounded-md border border-dashed border-border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
            <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>
              Integração com Active Directory em planejamento. Quando ativada,
              o status de conta do usuário será validado no AD a cada login.
            </span>
          </div>
        </div>

        <SheetFooter className="shrink-0 pt-2 border-t border-border">
          <Button
            onClick={handleSave}
            disabled={saving}
            className="w-full"
          >
            {saving ? "Salvando…" : isEdit ? "Salvar alterações" : "Criar usuário"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
