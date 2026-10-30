/**
 * A faixa no topo de TODAS as telas enquanto há uma importação em andamento
 * (1.4.7): quem está importando, desde quando, e que o sistema está só para
 * consulta. Some sozinha quando a carga termina — o servidor avisa pelo canal
 * de eventos, e `useAcompanharSomenteConsulta` relê.
 *
 * É também quem mantém o estado em dia, por isso fica montada sempre, mesmo
 * sem nada para mostrar.
 */
import { Lock } from "lucide-react";
import { textoFaixaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import { useAcompanharSomenteConsulta, useSomenteConsulta } from "@/hooks/use-somente-consulta";

export function FaixaSomenteConsulta() {
  useAcompanharSomenteConsulta();
  const importacao = useSomenteConsulta();
  if (!importacao) return null;
  return (
    <div
      role="status"
      className="mx-1.5 mb-1.5 flex items-center justify-center gap-1.5 rounded-lg border border-amber-300/70 bg-amber-50/80 px-3 py-1 text-[11.5px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <Lock className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">{textoFaixaSomenteConsulta(importacao)}</span>
    </div>
  );
}
