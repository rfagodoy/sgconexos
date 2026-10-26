/**
 * Caminhos das rotas da Conferência com o SharePoint (1.1.15). Arquivo à parte
 * para o navegador não importar o módulo da rota, que é só do servidor.
 */

/** Envio da planilha do SharePoint: corpo = o arquivo, cru. */
export const CAMINHO_ENVIO_CONFERENCIA = "/api/conferencia/enviar";

/** Cabeçalhos do envio. */
export const CAB_NOME = "x-arquivo-nome";
export const CAB_IMPORT = "x-import-id";

/**
 * Download: `?id=<conferência>[&motivo=<chave>][&modo=correcao]`. A de
 * correção (1.2.2) vai por POST, com `{ colunas: [{ id, rotulo }] }` no corpo:
 * o layout do modelo de importação, usado quando a conferência não é de uma
 * carga. `modo=corrigida` (1.1.15) cai na mesma.
 *
 * `?geracao=<id>` (1.4.0): a CARGA CORRIGIDA já gerada, guardada no banco.
 */
export const CAMINHO_PLANILHA_CONFERENCIA = "/api/conferencia/planilha";

/** Uma coluna do layout da planilha de correção: id técnico e título. */
export interface ColunaDoModelo {
  id: string;
  rotulo: string;
}
