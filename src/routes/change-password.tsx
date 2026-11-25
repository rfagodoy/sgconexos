import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { KeyRound, Eye, EyeOff, Check, AlertCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/change-password")({
  head: () => ({ meta: [{ title: "Definir senha — Gestão de Conexos" }] }),
  component: ChangePasswordPage,
});

function PasswordInput({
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
        className="pr-10 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200"
      />
      <button
        type="button"
        tabIndex={-1}
        onClick={() => setShow((anterior) => !anterior)}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function strength(senha: string): { score: number; label: string; color: string } {
  let pontos = 0;
  if (senha.length >= 8) pontos++;
  if (/[A-Z]/.test(senha)) pontos++;
  if (/[0-9]/.test(senha)) pontos++;
  if (/[^A-Za-z0-9]/.test(senha)) pontos++;
  const labels = ["", "Fraca", "Razoável", "Boa", "Forte"];
  const colors = ["", "bg-red-500", "bg-yellow-400", "bg-blue-500", "bg-green-500"];
  return { score: pontos, label: labels[pontos] ?? "", color: colors[pontos] ?? "" };
}

function ChangePasswordPage() {
  const { user, isLoading, isAuthenticated, patchSession } = useAuth();

  const [nova, setNova] = useState("");
  const [confirma, setConfirma] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!user?.mustChangePassword) return <Navigate to="/" replace />;

  const pw = strength(nova);

  async function handleSubmit() {
    setError(null);
    if (nova.length < 8) {
      setError("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (nova !== confirma) {
      setError("As senhas não coincidem.");
      return;
    }

    setSaving(true);
    try {
      const { changePasswordAction } = await import("@/lib/admin/user-actions");
      // O alvo é o usuário da SESSÃO; não se passa mais o login.
      await changePasswordAction({ data: { newPassword: nova } });
      patchSession({ mustChangePassword: false });
      window.location.assign("/");
    } catch (erro) {
      // A frase do servidor diz o motivo ("A nova senha precisa ser diferente da
      // atual", 1.4.28); sem ela, a genérica.
      setError(
        erro instanceof Error && erro.message
          ? erro.message
          : "Erro ao salvar a senha. Tente novamente.",
      );
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        {/* Card */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          {/* Header colorido */}
          <div className="bg-[#303E9F] px-8 py-7">
            <div className="flex items-center gap-3 mb-1">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/20">
                <KeyRound className="h-5 w-5 text-white" />
              </div>
              <h1 className="text-lg font-semibold text-white">Defina sua senha</h1>
            </div>
            <p className="text-sm text-white/70 ml-12">
              Por segurança, crie uma senha pessoal antes de continuar.
            </p>
          </div>

          {/* Corpo */}
          <form
            className="px-8 py-7 space-y-5"
            onSubmit={(evento) => {
              evento.preventDefault();
              if (saving || nova.length < 8 || nova !== confirma) return;
              handleSubmit();
            }}
          >
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
              {/* Não diz mais "esta é sua primeira entrada": a troca passou a ser
                  exigida a CADA senha definida pelo administrador, então na maioria
                  das vezes não é a primeira — e o texto antigo faria o usuário achar
                  que caiu na tela errada. */}
              <span>
                Olá, <strong>{user.displayName.split(" ")[0]}</strong>! A senha atual foi definida
                pelo administrador. Escolha uma senha que só você conheça.
              </span>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="nova" className="text-sm font-medium text-slate-700">
                Nova senha
              </Label>
              <PasswordInput
                id="nova"
                value={nova}
                onChange={setNova}
                placeholder="Mínimo 8 caracteres"
                disabled={saving}
              />

              {/* Barra de força */}
              {nova.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-colors ${i <= pw.score ? pw.color : "bg-slate-200"}`}
                      />
                    ))}
                  </div>
                  {pw.label && (
                    <p className="text-xs text-slate-500">
                      Força da senha: <span className="font-medium">{pw.label}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="confirma" className="text-sm font-medium text-slate-700">
                Confirme a senha
              </Label>
              <PasswordInput
                id="confirma"
                value={confirma}
                onChange={setConfirma}
                placeholder="Repita a senha"
                disabled={saving}
              />
              {confirma.length > 0 && nova !== confirma && (
                <p className="text-xs text-red-500">As senhas não coincidem.</p>
              )}
              {confirma.length > 0 && nova === confirma && nova.length >= 8 && (
                <p className="text-xs text-green-600 flex items-center gap-1">
                  <Check className="h-3 w-3" /> Senhas conferem
                </p>
              )}
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <Button
              type="submit"
              disabled={saving || nova.length < 8 || nova !== confirma}
              className="w-full"
            >
              {saving ? "Salvando…" : "Salvar e entrar no sistema"}
            </Button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-slate-400">Sistema de Gestão de Conexos</p>
      </div>
    </div>
  );
}
