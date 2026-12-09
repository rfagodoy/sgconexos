import { useState, useEffect } from "react";
import {
  UserRound,
  AtSign,
  Mail,
  ShieldCheck,
  Info,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Send,
  Copy,
  Check,
  History,
  UserCheck,
  UserX,
  Trash2,
} from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetFooter } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import type { HistoricoStatusUsuario, ManagedUser } from "@/lib/admin/types";
import type { AccessProfile } from "@/lib/admin/types";
import { sendWelcomeEmail, type ResultadoBoasVindas } from "@/lib/admin/email-actions";
import {
  RECUSA_LOGIN_CARACTERES,
  loginTemCaracteresPermitidos,
  permissoesQueFaltam,
} from "@/lib/admin/regras-administracao";
import { usePermissions } from "@/lib/auth/permissions";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user?: ManagedUser;
  profiles: AccessProfile[];
  onSaved?: () => void;
};

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((palavra) => palavra[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="text-xs text-destructive mt-1">{msg}</p>;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
      {children}
    </span>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(evento) => onChange(evento.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        className="pr-9"
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setShow((anterior) => !anterior)}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function UserSheet({ open, onOpenChange, user, profiles, onSaved }: Props) {
  const isEdit = !!user;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState("");
  const [profileId, setProfileId] = useState("");
  const [active, setActive] = useState(true);
  const [newPass, setNewPass] = useState("");
  const [confirm, setConfirm] = useState("");

  const [saving, setSaving] = useState(false);
  /**
   * `criado` (1.4.37): incluído com o login pela conta da empresa ligado —
   * nenhuma senha é gerada nem enviada.
   */
  const [emailStatus, setEmailStatus] = useState<"idle" | "sending" | "sent" | "error" | "criado">(
    "idle",
  );
  const [emailError, setEmailError] = useState<string | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);
  const [fallbackPass, setFallbackPass] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Motivo da inativação/reativação (1.2.2): pedido quando o status muda. */
  const [motivoStatus, setMotivoStatus] = useState("");
  const [historico, setHistorico] = useState<HistoricoStatusUsuario[] | null>(null);
  /**
   * Login pela conta da empresa ligado? (1.4.37) `null` enquanto não se sabe.
   * Ligado, a inclusão não gera nem envia senha: a pessoa entra pelo provedor
   * e a senha local não serve (o servidor recusa — ver `loginAction`).
   */
  const [ssoLigado, setSsoLigado] = useState<boolean | null>(null);
  /** O que espera confirmação (1.4.37): a troca de login ou a exclusão. */
  const [confirmando, setConfirmando] = useState<
    { tipo: "login"; seguir: () => Promise<void> } | { tipo: "excluir" } | null
  >(null);

  useEffect(() => {
    if (open) {
      setName(user?.name ?? "");
      setEmail(user?.email ?? "");
      setLogin(user?.login ?? "");
      // O formulário edita o perfil DO CADASTRO (1.4.33). O perfil em vigor
      // pode ser outro, vindo do grupo do AD: aparece no aviso abaixo do campo.
      setProfileId(user?.perfilBaseId ?? "");
      setActive(user?.active ?? true);
      setNewPass("");
      setConfirm("");
      setErrors({});
      setEmailStatus("idle");
      setEmailError(null);
      setFallbackPass(null);
      setCopiedPass(false);
      setMotivoStatus("");
      setHistorico(null);
      setConfirmando(null);
    }
  }, [open, user]);

  // O estado do login pela conta da empresa, a cada abertura: muda o que a
  // inclusão faz e o aviso da troca de login. Sem resposta, vale o fluxo de
  // senha — o mesmo critério da tela de entrada.
  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setSsoLigado(null);
    import("@/lib/admin/sso-actions")
      .then(({ estadoSsoPublico }) => estadoSsoPublico())
      .then((estado) => vivo && setSsoLigado(estado.habilitado))
      .catch(() => vivo && setSsoLigado(false));
    return () => {
      vivo = false;
    };
  }, [open]);

  /** O login do formulário difere do gravado? */
  const loginMudou = isEdit && login.trim().toLowerCase() !== user!.login.toLowerCase();

  /**
   * Troca de login pede confirmação (1.4.37) antes de qualquer gravação que a
   * leve — "Salvar" e "Gerar nova senha e reenviar" mandam o login também.
   */
  function confirmarLoginE(seguir: () => Promise<void>) {
    if (loginMudou) setConfirmando({ tipo: "login", seguir });
    else void seguir();
  }

  // O histórico de status do usuário aberto, da troca mais recente para a mais antiga.
  useEffect(() => {
    if (!open || !user) return;
    let vivo = true;
    import("@/lib/admin/user-actions")
      .then(({ listarHistoricoStatusUsuario }) =>
        listarHistoricoStatusUsuario({ data: { id: user.id } }),
      )
      .then((lista) => vivo && setHistorico(lista))
      .catch(() => vivo && setHistorico([]));
    return () => {
      vivo = false;
    };
  }, [open, user]);

  /**
   * O status vai mudar ao salvar? Na edição, é o switch diferente do gravado;
   * na criação, nascer inativo também conta como inativação.
   */
  const statusMuda = isEdit ? active !== user!.active : !active;
  const rotuloMotivo = active ? "Motivo da reativação" : "Motivo da inativação";

  const selectedProfile = profiles.find((perfil) => perfil.id === profileId);

  // Dois perfis (1.4.33): quando o perfil em vigor não é o do cadastro, ele
  // veio do grupo do AD, na última entrada pela conta da empresa.
  const perfilPeloGrupo =
    user && user.profileId !== user.perfilBaseId
      ? (profiles.find((perfil) => perfil.id === user.profileId)?.name ?? "—")
      : null;

  // Só os perfis que cabem nas permissões de quem está editando (1.4.31): o
  // servidor recusa dar um perfil com permissão que o autor não tem. O perfil
  // que o usuário já tem (o do cadastro, que é o que este campo mostra)
  // continua na lista, para a seleção não ficar vazia.
  const { all: minhasPermissoes } = usePermissions();
  const perfisOferecidos = profiles.filter(
    (perfil) =>
      perfil.id === user?.perfilBaseId ||
      permissoesQueFaltam(minhasPermissoes, perfil.permissions).length === 0,
  );

  /**
   * `conferirSenhaManual` existe porque nem todo fluxo digita senha.
   *
   * "Gerar nova senha e reenviar" cria a senha sozinho — o campo de senha
   * manual não participa. Validá-lo ali travava a ação com "as senhas não
   * coincidem" e pedia que o administrador repetisse uma senha que ele não
   * tem: ela só existe depois de gerada, e vai por e-mail.
   */
  function validate(conferirSenhaManual = true): boolean {
    const novosErros: Record<string, string> = {};
    if (!name.trim()) novosErros.name = "Nome é obrigatório.";
    if (!login.trim()) novosErros.login = "Login é obrigatório.";
    // Caracteres só para o login novo ou trocado, como no servidor (1.4.31).
    else if (
      (!isEdit || login.trim().toLowerCase() !== user!.login.toLowerCase()) &&
      !loginTemCaracteresPermitidos(login.trim())
    )
      novosErros.login = RECUSA_LOGIN_CARACTERES;
    if (!email.trim()) novosErros.email = "E-mail é obrigatório.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      novosErros.email = "E-mail inválido.";
    if (!profileId) novosErros.profileId = "Selecione um perfil de acesso.";
    if (statusMuda && !motivoStatus.trim())
      novosErros.motivoStatus = active
        ? "Informe o motivo da reativação."
        : "Informe o motivo da inativação.";
    if (conferirSenhaManual && isEdit && newPass) {
      // Mesma regra do servidor e da troca de senha (1.4.31): eram 4 aqui.
      if (newPass.length < 8) novosErros.newPass = "Mínimo de 8 caracteres.";
      if (newPass !== confirm) novosErros.confirm = "As senhas não coincidem.";
    }
    setErrors(novosErros);
    return Object.keys(novosErros).length === 0;
  }

  /**
   * O resultado de `sendWelcomeEmail` (1.4.31). A senha agora é gerada e
   * gravada pelo SERVIDOR; ela só volta para cá quando o e-mail não saiu, para
   * o administrador anotar e comunicar — o mesmo quadro de antes.
   */
  function aplicarResultadoDoEnvio(resultado: ResultadoBoasVindas) {
    if (resultado.enviado) {
      setEmailStatus("sent");
      onSaved?.();
      setTimeout(() => onOpenChange(false), 1800);
      return;
    }
    setEmailStatus("error");
    setEmailError(resultado.erro);
    setFallbackPass(resultado.senha);
    onSaved?.();
  }

  async function handleCreate() {
    if (!validate()) return;
    setSaving(true);
    setEmailStatus("sending");
    setFallbackPass(null);

    const { createUserAction } = await import("@/lib/admin/user-actions");

    try {
      // Sem senha e sem `adSync` (1.4.31): o servidor gera a senha no envio.
      const criado = await createUserAction({
        data: {
          name: name.trim(),
          email: email.trim(),
          login: login.trim().toLowerCase(),
          profileId,
          active,
          ...(statusMuda ? { motivoStatus: motivoStatus.trim() } : {}),
        },
      });

      // Login pela conta da empresa ligado (1.4.37): sem e-mail de boas-vindas
      // e sem senha — a pessoa entra pelo provedor.
      if (ssoLigado) {
        setEmailStatus("criado");
        onSaved?.();
        setTimeout(() => onOpenChange(false), 1800);
        return;
      }

      try {
        aplicarResultadoDoEnvio(await sendWelcomeEmail({ data: { userId: criado.id } }));
      } catch (emailErr) {
        // Falhou antes de gravar a senha (rede, sessão): o usuário existe, sem
        // senha conhecida. "Gerar nova senha e reenviar" resolve.
        setEmailStatus("idle");
        setErrors({
          geral:
            (emailErr instanceof Error ? `${emailErr.message} ` : "") +
            "O usuário foi criado. Abra o cadastro dele e use “Gerar nova senha e reenviar”.",
        });
        onSaved?.();
      }
    } catch (err) {
      setEmailStatus("idle");
      setErrors({ login: err instanceof Error ? err.message : "Erro ao criar usuário." });
    } finally {
      setSaving(false);
    }
  }

  function handleSave() {
    if (!validate()) return;
    confirmarLoginE(salvar);
  }

  async function salvar() {
    setSaving(true);
    const { updateUserAction } = await import("@/lib/admin/user-actions");
    try {
      await updateUserAction({
        data: {
          id: user!.id,
          name: name.trim(),
          email: email.trim(),
          login: login.trim().toLowerCase(),
          profileId,
          active,
          ...(newPass ? { newPassword: newPass } : {}),
          ...(statusMuda ? { motivoStatus: motivoStatus.trim() } : {}),
        },
      });
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      // A recusa do servidor (motivo vazio, usuário que não existe, último
      // administrador) aparece no formulário, que continua aberto.
      setErrors({ geral: err instanceof Error ? err.message : "Não foi possível salvar." });
    } finally {
      setSaving(false);
    }
  }

  function handleResend() {
    if (!validate(false)) return;
    confirmarLoginE(reenviar);
  }

  async function reenviar() {
    setSaving(true);
    setEmailStatus("sending");
    setFallbackPass(null);
    const { updateUserAction } = await import("@/lib/admin/user-actions");
    try {
      // Grava o que está no formulário (o e-mail corrigido, por exemplo) e só
      // então pede a senha nova, que o servidor gera e envia ao e-mail gravado.
      await updateUserAction({
        data: {
          id: user!.id,
          name: name.trim(),
          email: email.trim(),
          login: login.trim().toLowerCase(),
          profileId,
          active,
          ...(statusMuda ? { motivoStatus: motivoStatus.trim() } : {}),
        },
      });
      aplicarResultadoDoEnvio(await sendWelcomeEmail({ data: { userId: user!.id } }));
    } catch (err) {
      setEmailStatus("idle");
      setErrors({ geral: err instanceof Error ? err.message : "Falha ao gerar a nova senha." });
    } finally {
      setSaving(false);
    }
  }

  async function excluir() {
    setSaving(true);
    const { excluirUsuarioAction } = await import("@/lib/admin/user-actions");
    try {
      await excluirUsuarioAction({ data: { id: user!.id } });
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      // A recusa do servidor diz o motivo: já entrou, tem registros, é o
      // próprio usuário, o último administrador.
      setErrors({ geral: err instanceof Error ? err.message : "Não foi possível excluir." });
    } finally {
      setSaving(false);
    }
  }

  function copyPassword() {
    if (!fallbackPass) return;
    navigator.clipboard.writeText(fallbackPass).then(() => {
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col w-full sm:max-w-[480px] gap-0 p-0" side="right">
        <div className="shrink-0 border-b border-border px-6 py-5">
          <div className="flex items-center gap-4">
            <Avatar className="h-14 w-14 shrink-0">
              <AvatarFallback className="bg-primary/10 text-primary font-semibold text-lg">
                {name ? getInitials(name) : <UserRound className="h-6 w-6 opacity-40" />}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-tight truncate">
                {name || (isEdit ? "Editar usuário" : "Novo usuário")}
              </h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                {login ? `@${login}` : "Preencha os dados abaixo"}
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <section className="space-y-3">
            <SectionLabel>Identificação</SectionLabel>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label
                  htmlFor="u-name"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <UserRound className="h-3.5 w-3.5" /> Nome completo
                </Label>
                <Input
                  id="u-name"
                  placeholder="Ex.: Maria Silva"
                  value={name}
                  onChange={(evento) => setName(evento.target.value)}
                  disabled={saving}
                  maxLength={450}
                  className={errors.name ? "border-destructive" : ""}
                />
                <FieldError msg={errors.name} />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="u-login"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <AtSign className="h-3.5 w-3.5" /> Login de rede
                </Label>
                <Input
                  id="u-login"
                  placeholder="maria.silva"
                  value={login}
                  onChange={(evento) => setLogin(evento.target.value.toLowerCase())}
                  disabled={saving}
                  className={errors.login ? "border-destructive" : ""}
                />
                <FieldError msg={errors.login} />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="u-email"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <Mail className="h-3.5 w-3.5" /> E-mail
                </Label>
                <Input
                  id="u-email"
                  type="email"
                  placeholder="maria@empresa.com"
                  value={email}
                  onChange={(evento) => setEmail(evento.target.value)}
                  disabled={saving}
                  maxLength={450}
                  className={errors.email ? "border-destructive" : ""}
                />
                <FieldError msg={errors.email} />
              </div>
            </div>
          </section>

          {isEdit && (
            <section className="space-y-3">
              <SectionLabel>Redefinir senha manualmente</SectionLabel>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="u-pass"
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Lock className="h-3.5 w-3.5" /> Nova senha{" "}
                    <span className="text-muted-foreground/60 font-normal">(opcional)</span>
                  </Label>
                  <PasswordInput
                    id="u-pass"
                    value={newPass}
                    onChange={setNewPass}
                    disabled={saving}
                    placeholder="Deixe em branco para manter"
                  />
                  <FieldError msg={errors.newPass} />
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="u-confirm"
                    className="flex items-center gap-1.5 text-xs text-muted-foreground"
                  >
                    <Lock className="h-3.5 w-3.5" /> Confirmar senha
                  </Label>
                  <PasswordInput
                    id="u-confirm"
                    value={confirm}
                    onChange={setConfirm}
                    disabled={saving}
                    placeholder="Repita a nova senha"
                  />
                  <FieldError msg={errors.confirm} />
                </div>
              </div>
            </section>
          )}

          <section className="space-y-3">
            <SectionLabel>Perfil de acesso</SectionLabel>
            <div className="space-y-1.5">
              <Label
                htmlFor="u-profile"
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Perfil
              </Label>
              <Select value={profileId} onValueChange={setProfileId} disabled={saving}>
                <SelectTrigger
                  id="u-profile"
                  className={errors.profileId ? "border-destructive" : ""}
                >
                  <SelectValue placeholder="Selecione um perfil…" />
                </SelectTrigger>
                <SelectContent>
                  {perfisOferecidos.map((perfil) => (
                    <SelectItem key={perfil.id} value={perfil.id}>
                      <div className="flex items-center gap-2">
                        {perfil.name}
                        {perfil.isSystem && (
                          <Badge variant="outline" className="text-[10px] px-1 py-0">
                            Sistema
                          </Badge>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError msg={errors.profileId} />
              {perfilPeloGrupo && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Perfil atual pelo grupo do AD: <strong>{perfilPeloGrupo}</strong>. O perfil
                    acima é o do cadastro: vale para quem não está em nenhum grupo mapeado. Se você
                    trocar o perfil do cadastro, a troca passa a valer na hora, até a próxima
                    entrada desta pessoa pela conta da empresa, que recalcula pelo grupo.
                  </span>
                </div>
              )}
            </div>

            {selectedProfile && (
              <div className="rounded-lg border bg-muted/30 px-4 py-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{selectedProfile.name}</span>
                  <Badge variant="secondary" className="tabular-nums text-xs">
                    {selectedProfile.permissions.length} permissão
                    {selectedProfile.permissions.length !== 1 ? "ões" : ""}
                  </Badge>
                </div>
                {selectedProfile.description && (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {selectedProfile.description}
                  </p>
                )}
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {(
                    ["administracao", "cadastros", "contratos", "produtos", "conexos"] as const
                  ).map((mod) => {
                    const hasAny = selectedProfile.permissions.some((perm) => perm.startsWith(mod));
                    return hasAny ? (
                      <span
                        key={mod}
                        className="text-[10px] bg-primary/10 text-primary rounded-full px-2 py-0.5 font-medium capitalize"
                      >
                        {mod === "administracao"
                          ? "Administração"
                          : mod.charAt(0).toUpperCase() + mod.slice(1)}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <SectionLabel>Status</SectionLabel>
            <div className="flex items-center justify-between rounded-lg border bg-card px-4 py-3">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Usuário ativo</p>
                <p className="text-xs text-muted-foreground">
                  Usuários inativos não conseguem fazer login.
                </p>
              </div>
              <Switch
                checked={active}
                onCheckedChange={setActive}
                disabled={saving}
                data-campo="ativo"
              />
            </div>

            {/* Inativar e reativar exigem o motivo (1.2.2); vai para o histórico. */}
            {statusMuda && (
              <div className="space-y-1.5">
                <Label
                  htmlFor="u-motivo-status"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground"
                >
                  {active ? (
                    <UserCheck className="h-3.5 w-3.5" />
                  ) : (
                    <UserX className="h-3.5 w-3.5" />
                  )}
                  {rotuloMotivo} <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="u-motivo-status"
                  data-campo="motivo-status"
                  rows={3}
                  maxLength={1000}
                  placeholder={
                    active
                      ? "Ex.: retorno das férias, novo contrato…"
                      : "Ex.: desligamento, fim do contrato, afastamento…"
                  }
                  value={motivoStatus}
                  onChange={(evento) => setMotivoStatus(evento.target.value)}
                  disabled={saving}
                  className={errors.motivoStatus ? "border-destructive" : ""}
                />
                <FieldError msg={errors.motivoStatus} />
              </div>
            )}

            {isEdit && (
              <div className="space-y-1.5" data-historico-status>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <History className="h-3.5 w-3.5" /> Histórico de inativação e reativação
                </p>
                {historico === null ? (
                  <p className="text-xs text-muted-foreground">Carregando…</p>
                ) : historico.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma inativação ou reativação registrada.
                  </p>
                ) : (
                  <ol className="space-y-1.5">
                    {historico.map((registro) => (
                      <li
                        key={registro.id}
                        data-acao-status={registro.acao}
                        className="rounded-md border bg-muted/20 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={
                              registro.acao === "inativacao"
                                ? "font-medium text-slate-600 dark:text-slate-300"
                                : "font-medium text-emerald-700 dark:text-emerald-400"
                            }
                          >
                            {registro.acao === "inativacao" ? "Inativado" : "Reativado"}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {new Date(registro.feitoEm).toLocaleString("pt-BR", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}{" "}
                            · {registro.feitoPorNome}
                          </span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap break-words">{registro.motivo}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </section>

          {errors.geral && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive">
              {errors.geral}
            </p>
          )}

          {emailStatus === "sent" && (
            <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30 px-4 py-3">
              <div className="rounded-full bg-green-100 dark:bg-green-900 p-1.5">
                <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-green-800 dark:text-green-300">
                  E-mail enviado!
                </p>
                <p className="text-xs text-green-700 dark:text-green-400">
                  Credenciais enviadas para {email}.
                </p>
              </div>
            </div>
          )}

          {emailStatus === "criado" && (
            <div className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30 px-4 py-3">
              <div className="rounded-full bg-green-100 dark:bg-green-900 p-1.5">
                <Check className="h-4 w-4 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-green-800 dark:text-green-300">
                  Usuário criado!
                </p>
                <p className="text-xs text-green-700 dark:text-green-400">
                  A entrada é pela conta da empresa. Nenhuma senha foi enviada.
                </p>
              </div>
            </div>
          )}

          {emailStatus === "error" && fallbackPass && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 px-4 py-3 space-y-2">
              <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                {isEdit
                  ? "Senha nova gravada, mas o e-mail não foi enviado."
                  : "Usuário criado, mas o e-mail não foi enviado."}
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-400">{emailError}</p>
              <Separator className="bg-amber-200 dark:bg-amber-800" />
              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                Anote a senha gerada e comunique ao usuário:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-white dark:bg-black/20 border border-amber-200 dark:border-amber-800 px-3 py-1.5 text-sm font-mono tracking-wider">
                  {fallbackPass}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 border-amber-300"
                  onClick={copyPassword}
                >
                  {copiedPass ? (
                    <Check className="h-3.5 w-3.5 text-green-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          )}

          {!isEdit && emailStatus === "idle" && ssoLigado === false && (
            <div className="flex items-start gap-2.5 rounded-lg border border-dashed bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
              <Send className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                Uma senha aleatória será gerada pelo sistema e enviada por e-mail ao usuário ao
                criar o cadastro.
              </span>
            </div>
          )}

          {!isEdit && emailStatus === "idle" && ssoLigado === true && (
            <div
              data-aviso="entrada-pela-empresa"
              className="flex items-start gap-2.5 rounded-lg border border-dashed bg-muted/20 px-4 py-3 text-xs text-muted-foreground"
            >
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                A entrada é pela conta da empresa: o login precisa ser o usuário dessa conta.
                Nenhuma senha é gerada nem enviada.
              </span>
            </div>
          )}
        </div>

        {/*
          EM COLUNA, nao em linha.

          Eram tres botoes lado a lado — Cancelar, "Gerar nova senha e reenviar"
          e Salvar — em 432px uteis (o sheet tem 480px menos o respiro lateral).
          O do meio sozinho passa de 200px e nao encolhe, entao o conjunto
          transbordava e o ultimo botao saia da tela.

          Agora a acao de senha ocupa uma linha propria, acima, e Cancelar +
          Salvar dividem a de baixo. Tambem lê melhor: gerar senha nao e
          alternativa a salvar, e uma acao separada com efeito proprio (troca a
          senha e dispara e-mail na hora, sem passar por "Salvar").
        */}
        <SheetFooter className="shrink-0 flex-col gap-2 border-t border-border px-6 py-4 sm:flex-col sm:space-x-0">
          {isEdit && (
            <Button
              variant="outline"
              onClick={handleResend}
              disabled={saving || emailStatus === "sent"}
              className="w-full justify-center gap-1.5"
            >
              {emailStatus === "sending" ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Enviando…
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" /> Gerar nova senha e reenviar
                </>
              )}
            </Button>
          )}

          {isEdit && (
            <Button
              variant="ghost"
              data-acao="excluir-usuario"
              onClick={() => setConfirmando({ tipo: "excluir" })}
              disabled={saving}
              className="w-full justify-center gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" /> Excluir usuário
            </Button>
          )}

          <div className="flex w-full flex-row gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancelar
            </Button>

            {!isEdit && (
              <Button
                className="flex-1"
                onClick={handleCreate}
                disabled={
                  saving || ssoLigado === null || emailStatus === "sent" || emailStatus === "criado"
                }
              >
                {emailStatus === "sending" ? (
                  <>
                    <Send className="mr-2 h-4 w-4 animate-pulse" />{" "}
                    {ssoLigado ? "Criando…" : "Enviando…"}
                  </>
                ) : emailStatus === "sent" || emailStatus === "criado" ? (
                  <>
                    <Check className="mr-2 h-4 w-4" /> Criado!
                  </>
                ) : ssoLigado ? (
                  <>
                    <UserCheck className="mr-2 h-4 w-4" /> Criar usuário
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" /> Criar e enviar credenciais
                  </>
                )}
              </Button>
            )}

            {isEdit && (
              <Button className="flex-1" onClick={handleSave} disabled={saving}>
                {saving ? "Salvando…" : "Salvar alterações"}
              </Button>
            )}
          </div>
        </SheetFooter>
      </SheetContent>

      {/* Confirmações (1.4.37): troca de login e exclusão. */}
      <AlertDialog open={!!confirmando} onOpenChange={(aberto) => !aberto && setConfirmando(null)}>
        <AlertDialogContent>
          {confirmando?.tipo === "login" ? (
            <AlertDialogHeader>
              <AlertDialogTitle>Alterar o login?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2">
                  <p>
                    O login passa de <strong>{user?.login}</strong> para{" "}
                    <strong>{login.trim().toLowerCase()}</strong>. A pessoa passa a entrar com o
                    login novo e, se estiver no sistema, precisa entrar de novo.
                  </p>
                  <p>
                    As preferências de tela e as visões do sistema criadas pela pessoa acompanham o
                    login novo. A Auditoria e o histórico continuam mostrando o login antigo nos
                    registros já feitos. Com uma importação em andamento, a troca é recusada até a
                    carga ser aplicada ou cancelada.
                  </p>
                  {ssoLigado && (
                    <p className="font-medium text-amber-700 dark:text-amber-400">
                      A entrada é pela conta da empresa: o login novo precisa ser igual ao usuário
                      dessa conta, senão a pessoa não consegue entrar.
                    </p>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
          ) : (
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir o usuário?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2">
                  <p>
                    O cadastro de <strong>{user?.name}</strong> ({user?.login}) será removido. A
                    exclusão fica registrada no histórico de alterações.
                  </p>
                  <p>
                    Só é possível excluir quem nunca entrou no sistema e não tem registros. Se o
                    usuário já foi utilizado, a exclusão é recusada com o motivo — nesse caso,
                    inative-o.
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pedido = confirmando;
                setConfirmando(null);
                if (pedido?.tipo === "login") void pedido.seguir();
                else if (pedido?.tipo === "excluir") void excluir();
              }}
              className={
                confirmando?.tipo === "excluir"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined
              }
            >
              {confirmando?.tipo === "excluir" ? "Excluir" : "Alterar o login"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
