/**
 * Há uma importação em andamento? Então a tela fica só para consulta (1.4.7).
 *
 * Um estado só para a aba inteira, fora do React: a faixa do topo e o
 * `usePermissions` de cada tela leem o mesmo valor, e a consulta ao servidor
 * acontece uma vez, não uma por componente. Quem o mantém em dia é
 * `useAcompanharSomenteConsulta`, montado uma vez no layout.
 *
 * É ESPELHO: quem recusa a gravação é o `exigirPermissao`, no servidor. Por
 * isso, quando a consulta falha, a tela segue editável — transformar um
 * problema de rede em impedimento de trabalho não protege nada que o servidor
 * já não proteja.
 */
import { useEffect, useSyncExternalStore } from "react";
import { EVENTO_JANELA_IMPORTACAO } from "@/lib/eventos/protocolo";
import type { ImportacaoEmAndamento } from "@/lib/auth/somente-consulta-regra";

/**
 * Rede de segurança do canal de eventos, como o `REVALIDAR_MS` de `auth.tsx`.
 * Aqui ela tem mais um papel: a trava da revisão VENCE sozinha (15 min sem a
 * tela renovar), e vencer não gera aviso nenhum.
 */
const RELER_MS = 30_000;

let atual: ImportacaoEmAndamento | null = null;
const ouvintes = new Set<() => void>();

function definir(novo: ImportacaoEmAndamento | null) {
  if (atual?.porQuem === novo?.porQuem && atual?.desde === novo?.desde) return;
  atual = novo;
  for (const ouvinte of ouvintes) ouvinte();
}

async function reler() {
  try {
    const { estadoImportacao } = await import("@/lib/conexos/import-actions");
    const estado = await estadoImportacao();
    definir(
      estado.travada
        ? {
            porQuem: estado.porQuem ?? "outro usuário",
            desde: estado.desde ?? new Date().toISOString(),
          }
        : null,
    );
  } catch {
    definir(null);
  }
}

function inscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

/** A importação que deixa o sistema só para consulta, ou `null`. */
export function useSomenteConsulta(): ImportacaoEmAndamento | null {
  return useSyncExternalStore(
    inscrever,
    () => atual,
    () => null,
  );
}

/** Mantém o estado em dia. Montar UMA vez, no layout das telas logadas. */
export function useAcompanharSomenteConsulta() {
  useEffect(() => {
    void reler();
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void reler();
    };
    const intervalo = setInterval(() => void reler(), RELER_MS);
    window.addEventListener(EVENTO_JANELA_IMPORTACAO, reler);
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(intervalo);
      window.removeEventListener(EVENTO_JANELA_IMPORTACAO, reler);
      document.removeEventListener("visibilitychange", aoVoltar);
      definir(null);
    };
  }, []);
}
