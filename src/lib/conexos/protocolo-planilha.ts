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

/**
 * Tamanho máximo de um arquivo enviado (1.4.21): 200 MB. A maior planilha
 * conhecida tem 48 MB. Sem teto, um envio qualquer era lido inteiro para a
 * memória do servidor. O mesmo número está em `start-server.mjs`
 * (`LIMITE_CORPO_BYTES`), que recusa antes de ler; este vale também no
 * servidor de desenvolvimento.
 */
export const LIMITE_ENVIO_BYTES = 200 * 1024 * 1024;

/**
 * Quanto a planilha pode ocupar depois de descompactada: 2 GB (1.4.28; era 4).
 * As planilhas reais abrem em ~7 vezes o tamanho (carga de 167.912 linhas:
 * 51 MB → 372 MB), então o arquivo de 200 MB ainda cabe. Desde a 1.4.28 o
 * tamanho é CONTADO descompactando (`zip-conferido.ts`), não só lido do índice.
 */
export const LIMITE_DESCOMPACTADO_BYTES = 2 * 1024 * 1024 * 1024;

export const arquivoGrandeDemais = (nome: string) =>
  `"${nome}" passa de ${LIMITE_ENVIO_BYTES / 1024 / 1024} MB, o maior arquivo que o sistema recebe. ` +
  "Divida a planilha em arquivos menores.";

export const planilhaGrandeDemais = (nome: string) =>
  `"${nome}" ocupa mais de ${LIMITE_DESCOMPACTADO_BYTES / 1024 ** 3} GB depois de aberta, e não pode ser lida. ` +
  "Divida a planilha em arquivos menores.";

/**
 * Quanto o .xlsx (um zip) declara ocupar descompactado, somando as entradas do
 * diretório central. `null` quando o diretório não é encontrado — arquivo
 * truncado ou que não é zip, caso que a leitura adiante já recusa.
 *
 * Um zip de poucos megabytes pode declarar gigabytes ("bomba de zip"); o
 * leitor descompacta para o disco e para a memória antes de qualquer outra
 * conferência. Uma entrada no formato zip64 (tamanho 0xFFFFFFFF, mais de 4 GB
 * numa entrada só) já conta como acima do limite.
 */
export function tamanhoDescompactado(bytes: Uint8Array): number | null {
  const visao = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Fim do diretório central: assinatura PK\x05\x06 nos últimos 64 KB + 22 bytes.
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (visao.getUint32(i, true) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  if (fim < 0) return null;
  const entradas = visao.getUint16(fim + 10, true);
  let posicao = visao.getUint32(fim + 16, true);
  if (entradas === 0xffff || posicao === 0xffffffff) return Number.POSITIVE_INFINITY;
  let total = 0;
  for (let lidas = 0; lidas < entradas; lidas++) {
    if (posicao + 46 > bytes.length || visao.getUint32(posicao, true) !== 0x02014b50) return null;
    const tamanho = visao.getUint32(posicao + 24, true);
    if (tamanho === 0xffffffff) return Number.POSITIVE_INFINITY;
    total += tamanho;
    posicao +=
      46 +
      visao.getUint16(posicao + 28, true) +
      visao.getUint16(posicao + 30, true) +
      visao.getUint16(posicao + 32, true);
  }
  return total;
}

/**
 * A recusa de um envio pelo tamanho, ou `null` se pode seguir. Igual na
 * importação e na conferência.
 */
export function recusaPorTamanho(
  nome: string,
  bytes: Uint8Array,
): { status: number; mensagem: string } | null {
  if (bytes.length > LIMITE_ENVIO_BYTES)
    return { status: 413, mensagem: arquivoGrandeDemais(nome) };
  const aberto = tamanhoDescompactado(bytes);
  if (aberto != null && aberto > LIMITE_DESCOMPACTADO_BYTES)
    return { status: 413, mensagem: planilhaGrandeDemais(nome) };
  return null;
}

/** A recusa de um arquivo que não é .xlsx, igual na importação e na conferência. */
export const naoEXlsx = (nome: string) =>
  `"${nome}" não é uma planilha .xlsx válida (o arquivo pode estar corrompido ou em outro formato). ` +
  "Abra-o no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).";
