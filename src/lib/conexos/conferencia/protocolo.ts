/**
 * Caminhos das rotas da Conferência com o SharePoint (1.1.15). Arquivo à parte
 * para o navegador não importar o módulo da rota, que é só do servidor.
 */

/** Envio da planilha do SharePoint: corpo = o arquivo, cru. */
export const CAMINHO_ENVIO_CONFERENCIA = "/api/conferencia/enviar";

/** Cabeçalhos do envio. */
export const CAB_NOME = "x-arquivo-nome";
export const CAB_IMPORT = "x-import-id";

/** Download: `?id=<conferência>[&motivo=<chave>][&modo=corrigida]`. */
export const CAMINHO_PLANILHA_CONFERENCIA = "/api/conferencia/planilha";
