/**
 * Trava de importação: uma de cada vez, no sistema inteiro.
 *
 * Só o SERVIDOR impede de fato (o INSERT condicional em
 * `enviarPlanilhaImportacao`); isto aqui é conforto, e existe para a pessoa
 * não escolher um arquivo, esperar o envio e só então descobrir que não podia.
 * A recusa do servidor continua tratada no `catch` do envio, na tela, para a corrida de
 * milissegundos que nenhum botão desabilitado cobre.
 *
 * Saiu de `_app.conexos.tsx` na 1.2 (issue #30).
 */
import { useCallback, useEffect, useState } from "react";
import { EVENTO_JANELA_IMPORTACAO } from "@/lib/eventos/protocolo";

export function useTravaImportacao(canImportar: boolean) {
  const [travaImport, setTravaImport] = useState<{
    travada: boolean;
    texto: string;
    porQuem?: string;
    importId?: string;
    status?: string;
    /** Quando a carga começou, para o "Começou às 21:14" do cartão. */
    desde?: string;
    /** A trava é minha — então dá para retomar ou descartar. */
    minha?: boolean;
  } | null>(null);
  const recarregarTrava = useCallback(async () => {
    try {
      const { estadoImportacao } = await import("@/lib/conexos/import-actions");
      const estado = await estadoImportacao();
      setTravaImport({
        travada: estado.travada,
        texto: estado.texto,
        porQuem: estado.porQuem,
        importId: estado.importId,
        status: estado.status,
        desde: estado.desde,
        minha: estado.minha,
      });
    } catch {
      // Sem resposta, não atrapalha: o botão fica habilitado e quem recusa é o
      // servidor. Travar a tela por causa de uma consulta que falhou seria
      // transformar um problema de rede em impedimento de trabalho.
      setTravaImport(null);
    }
  }, []);
  useEffect(() => {
    if (!canImportar) return;
    void recarregarTrava();
  }, [canImportar, recarregarTrava]);
  // Ao vivo: o servidor avisa quando a trava muda de mão, e o botão dos outros
  // reabilita sozinho assim que a carga termina.
  useEffect(() => {
    if (typeof window === "undefined" || !canImportar) return;
    const reler = () => void recarregarTrava();
    window.addEventListener(EVENTO_JANELA_IMPORTACAO, reler);
    return () => window.removeEventListener(EVENTO_JANELA_IMPORTACAO, reler);
  }, [canImportar, recarregarTrava]);
  return { travaImport, recarregarTrava };
}
