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

/**
 * O arquivo tem cara de .xlsx? Todo .xlsx é um zip, que começa com "PK\x03\x04".
 * Sem esta conferência, um arquivo corrompido (ou um .xls antigo renomeado)
 * chegava à pessoa como "invalid signature: 0x6f4a2500" e ia para
 * Administração › Erros como defeito do sistema.
 */
export function pareceXlsx(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** A recusa de um arquivo que não é .xlsx, igual na importação e na conferência. */
export const naoEXlsx = (nome: string) =>
  `"${nome}" não é uma planilha .xlsx válida (o arquivo pode estar corrompido ou em outro formato). ` +
  "Abra-o no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).";
