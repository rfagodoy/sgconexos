/**
 * O que a tela e o servidor combinam sobre a exportação em segundo plano
 * (1.4.27). Sem código de servidor: este arquivo vai para o navegador.
 */

/** Endereço do download. Fica fora do roteador, como as outras planilhas. */
export const CAMINHO_EXPORTACAO_CONEXOS = "/api/conexos/exportacao";

/**
 * Até este total de linhas a planilha é montada no navegador, como sempre foi:
 * sai na hora. Acima, vai para o servidor, em segundo plano — no navegador a
 * montagem custa cerca de 39 MB de memória por mil linhas.
 */
export const EXPORTAR_NO_NAVEGADOR_ATE = 10_000;

export type SituacaoDaExportacao = "FILA" | "GERANDO" | "PRONTA" | "ERRO" | "CANCELADA";

/** Uma exportação, como a tela a vê. */
export interface ExportacaoDeConexos {
  id: string;
  situacao: SituacaoDaExportacao;
  /** Linhas já gravadas. */
  linhas: number;
  /** Linhas que o filtro tinha quando a geração começou. */
  total: number;
  /** Tamanho do arquivo pronto, em bytes. */
  bytes: number;
  /** Mensagem para a pessoa, quando a situação é ERRO. */
  erro: string;
  /** A pessoa já baixou o arquivo. */
  baixada: boolean;
  /** Pedida em (ISO). */
  pedidaEm: string;
}
