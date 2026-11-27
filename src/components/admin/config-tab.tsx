import { useState, useEffect } from "react";
import {
  Mail,
  Server,
  Lock,
  User,
  Send,
  Check,
  AlertCircle,
  Eye,
  EyeOff,
  Wifi,
  WifiOff,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  getSmtpConfig,
  saveSmtpConfig,
  testSmtpConnection,
} from "@/lib/admin/system-config-actions";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { useAuth } from "@/lib/auth";
import { SsoSection } from "./sso-section";
import { RECUSA_PORTA_SMTP, portaSmtpPermitida } from "@/lib/admin/regras-administracao";

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="text-xs text-destructive mt-1">{msg}</p>;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
      {children}
    </p>
  );
}

function PasswordField({
  id,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(evento) => onChange(evento.target.value)}
        placeholder={placeholder}
        disabled={disabled}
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

export function ConfigTab() {
  return (
    <PermissionGuard permission="administracao.configuracoes">
      <ConfigTabInner />
    </PermissionGuard>
  );
}

function ConfigTabInner() {
  const { user } = useAuth();
  const { has } = usePermissions();
  const canEdit = has("administracao.configuracoes");

  // Campos do formulário
  const [host, setHost] = useState("");
  const [port, setPort] = useState(587);
  const [secure, setSecure] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [pass, setPass] = useState("");
  const [from, setFrom] = useState("");

  // Estados de UI
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasExistingPass, setHasExistingPass] = useState(false);
  // Servidor e porta gravados: a porta gravada vale mesmo fora da lista.
  const [gravado, setGravado] = useState<{ host: string; port: number } | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Diálogo de teste
  const [testOpen, setTestOpen] = useState(false);
  const [testEmail, setTestEmail] = useState(user?.email ?? "");
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<"idle" | "ok" | "error">("idle");
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    getSmtpConfig()
      .then((cfg) => {
        if (cfg) {
          setHost(cfg.host);
          setPort(cfg.port);
          setSecure(cfg.secure);
          setSmtpUser(cfg.user);
          setFrom(cfg.from);
          setHasExistingPass(cfg.hasPass);
          setGravado({ host: cfg.host, port: cfg.port });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  function validate(): boolean {
    const novosErros: Record<string, string> = {};
    if (!host.trim()) novosErros.host = "Host é obrigatório.";
    if (!smtpUser.trim()) novosErros.smtpUser = "Usuário SMTP é obrigatório.";
    if (!from.trim()) novosErros.from = "Remetente é obrigatório.";
    if (!pass && !hasExistingPass) novosErros.pass = "Senha é obrigatória.";
    // Mesma regra do servidor (1.4.31): portas de e-mail, ou a já gravada
    // para o mesmo servidor.
    const portaGravada =
      gravado !== null &&
      gravado.port === port &&
      gravado.host.trim().toLowerCase() === host.trim().toLowerCase();
    if (!portaSmtpPermitida(port) && !portaGravada) novosErros.port = RECUSA_PORTA_SMTP;
    setErrors(novosErros);
    return Object.keys(novosErros).length === 0;
  }

  async function handleSave() {
    if (!validate()) return;
    setSaving(true);
    setSaveStatus("idle");
    try {
      await saveSmtpConfig({
        data: {
          host: host.trim(),
          port,
          secure,
          user: smtpUser.trim(),
          pass: pass || "", // se vazio e já havia senha, o servidor mantém a existente
          from: from.trim(),
        },
      });
      setSaveStatus("saved");
      setHasExistingPass(true);
      setGravado({ host: host.trim(), port });
      setPass("");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (erro) {
      // A recusa do servidor (1.4.31: remetente fora do formato, host com
      // espaço…) diz o motivo; antes a tela sempre culpava o banco.
      setSaveStatus("error");
      setSaveError(erro instanceof Error && erro.message ? erro.message : null);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    if (!validate()) {
      setTestOpen(true);
      return;
    }
    setTestStatus("idle");
    setTestError(null);
    setTesting(true);
    try {
      await testSmtpConnection({
        data: {
          host: host.trim(),
          port,
          secure,
          user: smtpUser.trim(),
          pass,
          from: from.trim(),
          testEmail,
        },
      });
      setTestStatus("ok");
    } catch (err) {
      setTestStatus("error");
      setTestError(err instanceof Error ? err.message : "Falha ao conectar.");
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
        Carregando configurações…
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-3 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-3">
      {/* Header da seção */}
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Settings2 className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">Servidor de e-mail (SMTP)</h2>
          <p className="text-xs text-muted-foreground">
            Configurações usadas no envio de credenciais e notificações do sistema.
          </p>
        </div>
      </div>

      <Separator />

      {/* Servidor */}
      <section className="space-y-1.5">
        <SectionLabel>Servidor</SectionLabel>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2 space-y-0.5">
            <Label
              htmlFor="smtp-host"
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Server className="h-3.5 w-3.5" /> Host
            </Label>
            <Input
              id="smtp-host"
              placeholder="smtp.empresa.com.br"
              value={host}
              onChange={(evento) => setHost(evento.target.value)}
              disabled={!canEdit || saving}
              className={errors.host ? "border-destructive" : ""}
            />
            <FieldError msg={errors.host} />
          </div>
          <div className="space-y-0.5">
            <Label htmlFor="smtp-port" className="text-xs text-muted-foreground">
              Porta
            </Label>
            <Input
              id="smtp-port"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(evento) => setPort(Number(evento.target.value))}
              disabled={!canEdit || saving}
              className={errors.port ? "border-destructive" : ""}
            />
            <FieldError msg={errors.port} />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border bg-card px-4 py-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">Conexão segura (TLS/SSL)</p>
            <p className="text-xs text-muted-foreground">
              Ative para porta 465 (SSL). Desative para porta 587 (STARTTLS).
            </p>
          </div>
          <Switch checked={secure} onCheckedChange={setSecure} disabled={!canEdit || saving} />
        </div>
      </section>

      {/* Autenticação */}
      <section className="space-y-1.5">
        <SectionLabel>Autenticação</SectionLabel>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-0.5">
            <Label
              htmlFor="smtp-user"
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <User className="h-3.5 w-3.5" /> Usuário
            </Label>
            <Input
              id="smtp-user"
              placeholder="sistema@empresa.com.br"
              value={smtpUser}
              onChange={(evento) => setSmtpUser(evento.target.value)}
              disabled={!canEdit || saving}
              className={errors.smtpUser ? "border-destructive" : ""}
            />
            <FieldError msg={errors.smtpUser} />
          </div>
          <div className="space-y-0.5">
            <Label
              htmlFor="smtp-pass"
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Lock className="h-3.5 w-3.5" /> Senha
              {hasExistingPass && !pass && (
                <span className="text-muted-foreground/60 font-normal">
                  (salva — deixe em branco para manter)
                </span>
              )}
            </Label>
            <PasswordField
              id="smtp-pass"
              value={pass}
              onChange={setPass}
              placeholder={hasExistingPass ? "••••••••" : "Senha do usuário SMTP"}
              disabled={!canEdit || saving}
            />
            <FieldError msg={errors.pass} />
          </div>
        </div>
      </section>

      {/* Remetente */}
      <section className="space-y-1.5">
        <SectionLabel>Remetente</SectionLabel>
        <div className="space-y-0.5">
          <Label
            htmlFor="smtp-from"
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Mail className="h-3.5 w-3.5" /> Nome e endereço do remetente
          </Label>
          <Input
            id="smtp-from"
            placeholder="Sistema Conexos <sistema@empresa.com.br>"
            value={from}
            onChange={(evento) => setFrom(evento.target.value)}
            disabled={!canEdit || saving}
            className={errors.from ? "border-destructive" : ""}
          />
          <FieldError msg={errors.from} />
          <p className="text-[11px] text-muted-foreground">
            Formato:{" "}
            <code className="bg-muted px-1 rounded">Nome exibido &lt;email@dominio.com&gt;</code> ou
            apenas o e-mail.
          </p>
        </div>
      </section>

      {/* Feedback de salvamento */}
      {saveStatus === "saved" && (
        <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30 px-4 py-3 text-sm text-green-800 dark:text-green-300">
          <Check className="h-4 w-4 shrink-0" />
          Configurações salvas com sucesso.
        </div>
      )}
      {saveStatus === "error" && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {saveError ?? "Erro ao salvar. Verifique sua conexão com o banco de dados."}
        </div>
      )}

      {/* Ações */}
      {canEdit && (
        <div className="flex gap-3 pt-2">
          <Button
            variant="outline"
            onClick={() => {
              setTestOpen(true);
              setTestStatus("idle");
              setTestError(null);
            }}
            disabled={saving}
            className="flex items-center gap-2"
          >
            <Wifi className="h-4 w-4" /> Testar conexão
          </Button>
          <Button onClick={handleSave} disabled={saving} className="flex items-center gap-2">
            {saving ? (
              <>
                <Send className="h-4 w-4 animate-pulse" /> Salvando…
              </>
            ) : (
              <>
                <Check className="h-4 w-4" /> Salvar configurações
              </>
            )}
          </Button>
        </div>
      )}

      {/* Diálogo de teste */}
      <Dialog
        open={testOpen}
        onOpenChange={(aberto) => {
          setTestOpen(aberto);
          if (!aberto) {
            setTestStatus("idle");
            setTestError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wifi className="h-4 w-4 text-primary" /> Testar conexão SMTP
            </DialogTitle>
            <DialogDescription>
              Informe o e-mail que receberá a mensagem de teste. As configurações atuais do
              formulário serão usadas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-0.5">
              <Label htmlFor="test-email" className="text-xs text-muted-foreground">
                E-mail de destino
              </Label>
              <Input
                id="test-email"
                type="email"
                value={testEmail}
                onChange={(evento) => setTestEmail(evento.target.value)}
                placeholder="seu@email.com"
                disabled={testing}
              />
            </div>

            {testStatus === "ok" && (
              <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30 px-3 py-2.5 text-sm text-green-800 dark:text-green-300">
                <Check className="h-4 w-4 shrink-0" />
                E-mail enviado! Verifique sua caixa de entrada.
              </div>
            )}
            {testStatus === "error" && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 space-y-1">
                <div className="flex items-center gap-2 text-sm text-destructive">
                  <WifiOff className="h-4 w-4 shrink-0" /> Falha na conexão
                </div>
                {testError && <p className="text-xs text-destructive/80 font-mono">{testError}</p>}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setTestOpen(false)}>
              Fechar
            </Button>
            <Button
              onClick={handleTest}
              disabled={testing || !testEmail}
              className="flex items-center gap-2"
            >
              {testing ? (
                <>
                  <Send className="h-4 w-4 animate-pulse" /> Enviando…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" /> Enviar e-mail de teste
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Login pela conta da empresa (SSO). Arquivo proprio: a configuracao de
          SMTP e a de autenticacao nao se falam, e juntar as duas neste
          componente so faria ele crescer sem ganho. */}
      <Separator />
      <SsoSection podeEditar={canEdit} />
    </div>
  );
}
