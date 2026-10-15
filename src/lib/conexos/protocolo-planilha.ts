/**
 * Caminhos das rotas da planilha da carga (1.1.15). Arquivo à parte para o
 * navegador não importar o módulo da rota, que é só do servidor.
 */

/** Envio da planilha para a importação: corpo = o arquivo, cru. */
export const CAMINHO_ENVIO_PLANILHA = "/api/importacao/enviar";

/** Cabeçalho com o nome do arquivo enviado, em `encodeURIComponent`. */
export const CABECALHO_NOME_ARQUIVO = "x-arquivo-nome";

/** Download da planilha guardada de uma carga: `?id=<id da linha da Auditoria>`. */
export const CAMINHO_PLANILHA_AUDITORIA = "/api/auditoria/planilha";
