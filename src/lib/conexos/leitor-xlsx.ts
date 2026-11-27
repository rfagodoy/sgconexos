/**
 * Leitor em fluxo do .xlsx enviado, com teto do que se descompacta (1.4.31) —
 * só servidor.
 *
 * Segunda barreira contra a bomba de zip (teste de invasão de 27/11/2026). A
 * primeira é `conferirZip`, que confere o arquivo antes de ele chegar aqui. Mas
 * o leitor do ExcelJS (unzipper) não lê o índice do zip: percorre as entradas
 * locais e descompacta cada uma até o fim, sem teto. Se um dia a conferência
 * deixar passar um arquivo que o leitor entende de outro jeito, é aqui que a
 * descompactação para — em vez de encher o disco e a memória do servidor.
 *
 * Como: o ExcelJS aceita um fluxo no lugar do caminho e o liga ao leitor do
 * zip com `pipe`. Interceptando esse `pipe`, cada entrada que o leitor
 * entrega tem os seus bytes já descompactados contados. Passou do teto: a
 * entrada é encerrada (para nada ficar pendurado esperando por ela), o resto é
 * descartado, o arquivo para de ser lido e o leitor termina com erro. Nada é
 * mudado globalmente — só os leitores abertos por aqui têm o teto.
 */
import { createReadStream } from "node:fs";
import type { Readable, Writable } from "node:stream";
import ExcelJS from "exceljs";
import { LIMITE_DESCOMPACTADO_BYTES } from "./protocolo-planilha";

type OpcoesLeitor = ConstructorParameters<typeof ExcelJS.stream.xlsx.WorkbookReader>[1];

/** O erro com que o leitor termina quando a planilha passa do teto. */
export class PlanilhaGrandeDemaisAoLer extends Error {
  readonly statusCode = 413;
  constructor() {
    super(
      `A planilha ocupa mais de ${LIMITE_DESCOMPACTADO_BYTES / 1024 ** 3} GB depois de aberta, e não pode ser lida. ` +
        "Divida a planilha em arquivos menores.",
    );
    this.name = "PlanilhaGrandeDemaisAoLer";
  }
}

/** Uma entrada do unzipper: um PassThrough com o nome do arquivo em `path`. */
type EntradaZip = Readable & { path?: unknown; push: (pedaco: unknown, cod?: unknown) => boolean };

/**
 * Conta os bytes de cada entrada que o leitor do zip (`destino`) entregar.
 * `aoPassar` é chamado uma vez, quando o total passa de `teto`.
 */
function contarEntradas(destino: Writable, teto: number, aoPassar: () => void): void {
  let total = 0;
  let passou = false;
  const leitor = destino as Writable & { push?: (item: unknown, cod?: unknown) => boolean };
  if (typeof leitor.push !== "function") return;
  const pushDoLeitor = leitor.push.bind(leitor);
  // O unzipper entrega cada entrada com `push(entrada)` (modo objeto) antes de
  // descompactar o primeiro byte dela — dá tempo de instrumentá-la.
  leitor.push = (item: unknown, cod?: unknown) => {
    if (item && typeof item === "object" && typeof (item as EntradaZip).pipe === "function") {
      const entrada = item as EntradaZip;
      const pushDaEntrada = entrada.push.bind(entrada);
      let encerrada = false;
      entrada.push = (pedaco: unknown, codificacao?: unknown) => {
        if (encerrada) return true; // descartado: a entrada já foi encerrada
        if (pedaco != null && !passou) {
          total += (pedaco as { length?: number }).length ?? 0;
          if (total > teto) {
            passou = true;
            encerrada = true;
            // Fim da entrada, para quem a está lendo (o ExcelJS espera por
            // ela) seguir e encontrar o erro, em vez de esperar para sempre.
            pushDaEntrada(null);
            aoPassar();
            return true;
          }
        }
        if (passou && pedaco != null) {
          encerrada = true;
          pushDaEntrada(null);
          return true;
        }
        return pushDaEntrada(pedaco, codificacao);
      };
    }
    return pushDoLeitor(item, cod);
  };
}

/**
 * Abre o .xlsx em `caminho` para leitura em fluxo, com o teto de
 * `LIMITE_DESCOMPACTADO_BYTES` (ou `teto`, nos testes) sobre o total
 * descompactado.
 */
export function abrirLeitorXlsx(
  caminho: string,
  opcoes: OpcoesLeitor,
  teto = LIMITE_DESCOMPACTADO_BYTES,
): ExcelJS.stream.xlsx.WorkbookReader {
  const arquivo = createReadStream(caminho);
  const pipeOriginal = arquivo.pipe.bind(arquivo);
  arquivo.pipe = (<T extends NodeJS.WritableStream>(destino: T, opcoesPipe?: { end?: boolean }) => {
    contarEntradas(destino as unknown as Writable, teto, () => {
      // Para de ler o arquivo (e de gastar CPU descompactando) e faz o leitor
      // terminar com o erro — o `for await` de quem lê o recebe.
      arquivo.unpipe(destino as unknown as Writable);
      arquivo.destroy();
      (destino as unknown as Writable).emit("error", new PlanilhaGrandeDemaisAoLer());
    });
    return pipeOriginal(destino, opcoesPipe);
  }) as typeof arquivo.pipe;
  return new ExcelJS.stream.xlsx.WorkbookReader(arquivo, opcoes);
}
