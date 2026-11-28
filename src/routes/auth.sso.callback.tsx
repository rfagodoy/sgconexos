import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { destinoInterno, frasePelaRecusaDoProvedor } from "@/lib/auth/sso-config";

/**
 * Endereço de retorno do provedor OIDC.
 *
 * É esta URL que se registra no Entra ID ou no ADFS. O provedor devolve o
 * navegador para cá com `?code=...&state=...`.
 *
 * ⚠️ Roda no CLIENTE, e não num `loader`, por um motivo prático: esta versão do
 * TanStack Start não tem rota de servidor, e o `loader` roda também no cliente
 * durante navegações — o que faria a troca do código acontecer no lugar errado.
 * Aqui a página só repassa a URL inteira para um server function, que é quem
 * fala com o provedor e cria a sessão. O `code` chega ao servidor de qualquer
 * jeito, e o `client_secret` nunca sai de lá.
 */
export const Route = createFileRoute("/auth/sso/callback")({
  head: () => ({ meta: [{ title: "Entrando… — Gestão de Conexos" }] }),
  component: CallbackSso,
});

function CallbackSso() {
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;

    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);

        // O provedor pode recusar ANTES de qualquer código — consentimento
        // negado, usuário fora do aplicativo, política condicional. O CÓDIGO
        // dele é o diagnóstico, e aparece.
        //
        // O texto livre (`error_description`) não aparece mais (1.4.33, revisão
        // de 27/11/2026, S8): ele vem da URL, e a URL é escrita por quem montou
        // o link. Mostrá-lo punha a frase de um estranho ("sua conta foi
        // bloqueada, ligue para…") numa página com o endereço do sistema. Dele
        // só se aproveita o código AADSTS/MSIS, que tem formato fixo.
        const erroProvedor = params.get("error");
        if (erroProvedor) {
          setErro(frasePelaRecusaDoProvedor(erroProvedor, params.get("error_description")));
          return;
        }

        const { concluirLoginSso } = await import("@/lib/admin/sso-actions");
        const { destino } = await concluirLoginSso({
          data: { url: window.location.href },
        });

        // `assign`, não `navigate`: a sessão nasceu num cookie que o cliente não
        // consegue ler, e uma carga completa é o que faz o app reidratar já
        // autenticado, pelo mesmo caminho de um F5.
        //
        // Só caminho deste site (1.4.33, S4): o servidor já confere, e a página
        // confere de novo antes de navegar — `assign` com "javascript:…" ou
        // com outro endereço é exatamente o que não pode acontecer aqui.
        window.location.assign(destinoInterno(destino));
      } catch (falha) {
        if (!vivo) return;
        setErro(falha instanceof Error ? falha.message : "Não foi possível concluir a entrada.");
      }
    })();

    return () => {
      vivo = false;
    };
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        {!erro ? (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
            <p className="mt-4 text-sm text-muted-foreground">Concluindo a entrada…</p>
          </>
        ) : (
          <div className="rounded-2xl border border-destructive/40 bg-destructive/5 p-6 text-left">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div>
                <h1 className="text-base font-semibold text-foreground">Não foi possível entrar</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">{erro}</p>
              </div>
            </div>
            <Button className="mt-5 w-full" onClick={() => window.location.assign("/login")}>
              Voltar à tela de entrada
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
