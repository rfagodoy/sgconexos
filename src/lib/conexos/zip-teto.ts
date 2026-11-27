/**
 * Ler UMA entrada de um zip inteira em memória, com teto (revisão da 1.4.31).
 *
 * A Conferência reabre a planilha enviada com JSZip e lê partes dela como
 * texto (`xl/workbook.xml`, `xl/styles.xml`, a aba). `conferirZip` aceita até
 * o teto do arquivo inteiro aberto (2 GB), e uma única entrada desse tamanho
 * estouraria a memória ou o limite de texto do V8 antes de qualquer mensagem.
 * Aqui a leitura para no teto e termina com um erro 413 que diz o que fazer.
 *
 * O teto fica abaixo do maior texto que o V8 aceita (~512 MB): uma aba que o
 * passaria já falhava antes, só que com um erro ilegível.
 */
import type JSZip from "jszip";

export const TETO_ENTRADA_EM_MEMORIA = 400 * 1024 * 1024;

export class EntradaGrandeDemais extends Error {
  readonly statusCode = 413;
  constructor(entrada: string) {
    super(
      `Uma parte da planilha (${entrada}) passa de ${TETO_ENTRADA_EM_MEMORIA / 1024 ** 2} MB ` +
        "depois de aberta, e não pode ser lida. Divida a planilha em arquivos menores.",
    );
    this.name = "EntradaGrandeDemais";
  }
}

/** O texto da entrada, ou erro `EntradaGrandeDemais` se passar de `teto` bytes. */
export function lerTextoComTeto(
  arquivo: JSZip.JSZipObject,
  teto = TETO_ENTRADA_EM_MEMORIA,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    let terminou = false;
    const fluxo = arquivo.nodeStream("nodebuffer") as NodeJS.ReadableStream & {
      destroy?: () => void;
    };
    fluxo.on("data", (pedaco: Buffer) => {
      if (terminou) return;
      total += pedaco.length;
      if (total > teto) {
        terminou = true;
        fluxo.pause();
        fluxo.destroy?.();
        reject(new EntradaGrandeDemais(arquivo.name));
        return;
      }
      pedacos.push(pedaco);
    });
    fluxo.on("error", (erro: Error) => {
      if (terminou) return;
      terminou = true;
      reject(erro);
    });
    fluxo.on("end", () => {
      if (terminou) return;
      terminou = true;
      resolve(Buffer.concat(pedacos).toString("utf8"));
    });
  });
}
