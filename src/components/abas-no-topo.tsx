import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * As abas da TELA (Consulta · Auditoria · Conferências, as da Administração)
 * moram no cabeçalho escuro desde a 1.2.1, não numa faixa só delas acima da
 * barra de ações: são ~40 px a mais de grade em cada tela.
 *
 * O cabeçalho (`app-header.tsx`) deixa um ponto vazio com este id, e a tela
 * pendura ali o seu `TabsList` por portal. O contexto do `<Tabs>` atravessa o
 * portal (é contexto do React, não do DOM), então as abas seguem controlando
 * o conteúdo da tela normalmente.
 */
export const ID_ABAS_NO_TOPO = "abas-no-topo";

export function AbasNoTopo({ children }: { children: ReactNode }) {
  // O ponto só existe depois que o cabeçalho montou; no servidor, nunca.
  const [alvo, setAlvo] = useState<HTMLElement | null>(null);
  useEffect(() => setAlvo(document.getElementById(ID_ABAS_NO_TOPO)), []);
  return alvo ? createPortal(children, alvo) : null;
}
