import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import { colunasExportaveis, type ColunaExportavel } from "@/lib/exportar-tabela";

/**
 * "Exportar", nas barras das listas (1.4.13). A tela diz quais são as colunas e
 * como obter as linhas: as que a busca e os filtros encontraram, não só a página
 * aberta. O ExcelJS é carregado só no clique, por ser pesado.
 */
export function BotaoExportar<T>({
  titulo,
  colunas,
  obterLinhas,
}: {
  /** Nome da aba e do arquivo: "Pessoas", "Tipos de obra"… */
  titulo: string;
  colunas: readonly ColunaExportavel<T>[];
  obterLinhas: () => readonly T[] | Promise<readonly T[]>;
}) {
  const [exportando, setExportando] = useState(false);

  const exportar = async () => {
    setExportando(true);
    try {
      const linhas = await obterLinhas();
      if (!linhas.length) {
        toast.info("Nenhum registro para exportar.");
        return;
      }
      const { baixarPlanilhaTabela } = await import("@/lib/exportar-tabela");
      await baixarPlanilhaTabela(titulo, colunasExportaveis(colunas), linhas);
      toast.success(
        linhas.length === 1
          ? "1 registro exportado."
          : `${linhas.length.toLocaleString("pt-BR")} registros exportados.`,
      );
    } catch (erro) {
      console.error("[exportar] falha ao gerar a planilha:", erro);
      toast.error("Não foi possível gerar a planilha.");
    } finally {
      setExportando(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={exportando}
      onClick={() => void exportar()}
      title="Baixar em Excel o que a tela está mostrando: a busca e os filtros valem, todas as páginas"
      data-acao="exportar"
    >
      {exportando ? <Loader2 className="animate-spin" /> : <Download />}
      Exportar
    </Button>
  );
}
