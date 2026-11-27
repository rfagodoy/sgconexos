/**
 * Conferência REAL do .xlsx antes de entregá-lo ao leitor (1.4.28) — só servidor.
 *
 * `tamanhoDescompactado` (protocolo-planilha.ts) soma o que o índice do zip
 * (diretório central) DECLARA. O leitor do ExcelJS não usa esse índice: percorre
 * o arquivo do começo, entrada por entrada, e descompacta cada uma até o fim do
 * fluxo, sem olhar o tamanho declarado. Um zip de 5 MB com tamanhos falsos no
 * índice passava pela conferência e se abria em vários GB no disco e na memória
 * (auditoria de 24/11/2026).
 *
 * Aqui cada entrada é DESCOMPACTADA de fato, contando os bytes, e a leitura
 * para assim que o total passa do limite. Também se confere que as entradas
 * que o leitor vai encontrar, em sequência, são exatamente as do índice: sem
 * buracos nem entradas escondidas entre elas. O que não bater é recusado.
 *
 * (1.4.31, teste de invasão de 27/11/2026) Sem índice legível o arquivo é
 * RECUSADO. Até aqui ele passava ("a leitura adiante recusa"), mas o leitor
 * em fluxo não precisa do índice: um zip sem diretório central, só com as
 * entradas locais, era descompactado inteiro. E cada cabeçalho LOCAL tem de
 * dizer o mesmo que o índice (método e tamanho compactado), porque é pelo
 * cabeçalho local que o leitor decide onde a entrada acaba. A segunda barreira
 * é o teto do próprio leitor (`leitor-xlsx.ts`).
 */
import { createInflateRaw } from "node:zlib";
import { LIMITE_DESCOMPACTADO_BYTES, planilhaGrandeDemais } from "./protocolo-planilha";

interface Entrada {
  nome: string;
  metodo: number;
  flags: number;
  compactado: number;
  aberto: number;
  local: number;
}

const ASSINATURA_LOCAL = 0x04034b50;
const ASSINATURA_CENTRAL = 0x02014b50;
const ASSINATURA_FIM = 0x06054b50;
const ASSINATURA_DESCRITOR = 0x08074b50;

const foraDoPadrao = (nome: string) =>
  `"${nome}" não é uma planilha .xlsx no formato esperado (a estrutura interna do arquivo não confere). ` +
  "Abra-o no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).";

/** As entradas do diretório central, ou `null` se ele não for encontrado ou não fizer sentido. */
function lerIndice(bytes: Uint8Array): { entradas: Entrada[]; inicioIndice: number } | null {
  const visao = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (visao.getUint32(i, true) === ASSINATURA_FIM) {
      fim = i;
      break;
    }
  }
  if (fim < 0) return null;
  const total = visao.getUint16(fim + 10, true);
  const inicioIndice = visao.getUint32(fim + 16, true);
  // zip64 (mais de 65 mil entradas ou mais de 4 GB): uma planilha legítima do
  // sistema nunca chega perto.
  if (total === 0xffff || inicioIndice === 0xffffffff || inicioIndice >= bytes.length) return null;
  const entradas: Entrada[] = [];
  let posicao = inicioIndice;
  for (let lidas = 0; lidas < total; lidas++) {
    if (posicao + 46 > bytes.length || visao.getUint32(posicao, true) !== ASSINATURA_CENTRAL)
      return null;
    const tamNome = visao.getUint16(posicao + 28, true);
    const entrada: Entrada = {
      flags: visao.getUint16(posicao + 8, true),
      metodo: visao.getUint16(posicao + 10, true),
      compactado: visao.getUint32(posicao + 20, true),
      aberto: visao.getUint32(posicao + 24, true),
      local: visao.getUint32(posicao + 42, true),
      nome: Buffer.from(bytes.subarray(posicao + 46, posicao + 46 + tamNome)).toString("latin1"),
    };
    if (
      entrada.compactado === 0xffffffff ||
      entrada.aberto === 0xffffffff ||
      entrada.local === 0xffffffff
    )
      return null;
    entradas.push(entrada);
    posicao +=
      46 + tamNome + visao.getUint16(posicao + 30, true) + visao.getUint16(posicao + 32, true);
  }
  return { entradas, inicioIndice };
}

const DESCRITOR = Buffer.from([0x50, 0x4b, 0x07, 0x08]);

/** Onde o leitor em fluxo acha o fim de uma entrada com descritor: a 1ª assinatura. */
function posicaoDoDescritor(bytes: Uint8Array, de: number): number {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(DESCRITOR, de);
}

/** Descompacta `dados` contando a saída; para e devolve `null` acima de `teto`. */
function contarAberto(dados: Uint8Array, teto: number): Promise<number | null> {
  return new Promise((resolve) => {
    const inflar = createInflateRaw();
    let bytesAbertos = 0;
    let acabou = false;
    const terminar = (resultado: number | null) => {
      if (acabou) return;
      acabou = true;
      resolve(resultado);
    };
    inflar.on("data", (pedaco: Buffer) => {
      bytesAbertos += pedaco.length;
      if (bytesAbertos > teto) {
        inflar.destroy();
        terminar(null);
      }
    });
    inflar.on("end", () => terminar(bytesAbertos));
    // Fluxo corrompido: o leitor também falharia; a recusa adiante é "fora do padrão".
    inflar.on("error", () => terminar(-1));
    // Em pedaços, para o teto ser conferido enquanto descompacta.
    const PASSO = 64 * 1024;
    let i = 0;
    const escrever = () => {
      while (i < dados.length && !acabou) {
        const pedaco = dados.subarray(i, Math.min(i + PASSO, dados.length));
        i += pedaco.length;
        if (!inflar.write(pedaco)) {
          inflar.once("drain", escrever);
          return;
        }
      }
      if (!acabou) inflar.end();
    };
    escrever();
  });
}

/**
 * `null` quando o .xlsx pode ser lido; senão a recusa, com status HTTP e a
 * frase para o usuário. Quem chama já conferiu a assinatura (`pareceXlsx`);
 * zip sem diretório central legível é recusado (1.4.31).
 */
export async function conferirZip(
  nome: string,
  bytes: Uint8Array,
  limite = LIMITE_DESCOMPACTADO_BYTES,
): Promise<{ status: number; mensagem: string } | null> {
  const recusa = { status: 400, mensagem: foraDoPadrao(nome) };
  // Sem índice não há o que conferir, e o leitor em fluxo abriria o arquivo
  // assim mesmo (1.4.31): recusa.
  const indice = lerIndice(bytes);
  if (!indice || indice.entradas.length === 0) return recusa;
  const visao = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const grande = { status: 413, mensagem: planilhaGrandeDemais(nome) };

  // Na ordem em que o leitor as encontra: pela posição no arquivo.
  const ordem = [...indice.entradas].sort((entradaA, entradaB) => entradaA.local - entradaB.local);
  let esperado = 0;
  let total = 0;
  for (let posicao = 0; posicao < ordem.length; posicao++) {
    const entrada = ordem[posicao];
    // Cada entrada começa onde a anterior terminou: nada escondido entre elas.
    if (entrada.local !== esperado) return recusa;
    if (
      entrada.local + 30 > bytes.length ||
      visao.getUint32(entrada.local, true) !== ASSINATURA_LOCAL
    )
      return recusa;
    // O leitor (unzipper) segue o cabeçalho LOCAL, não o índice (1.4.31): o
    // método tem de ser o mesmo, e o fim da entrada também. Com o bit 3 e
    // tamanho 0 no local, o leitor procura a assinatura do descritor nos bytes
    // crus — ela tem de aparecer exatamente onde o índice diz que os dados
    // acabam, e não antes (o que esconderia outra entrada) nem depois.
    const flagsLocal = visao.getUint16(entrada.local + 6, true);
    const metodoLocal = visao.getUint16(entrada.local + 8, true);
    const compactadoLocal = visao.getUint32(entrada.local + 18, true);
    if (metodoLocal !== entrada.metodo) return recusa;
    const procuraDescritor = (flagsLocal & 0x08) !== 0 && compactadoLocal === 0;
    const inicioDados =
      entrada.local +
      30 +
      visao.getUint16(entrada.local + 26, true) +
      visao.getUint16(entrada.local + 28, true);
    const fimDados = inicioDados + entrada.compactado;
    if (fimDados > indice.inicioIndice) return recusa;
    if (procuraDescritor) {
      if (posicaoDoDescritor(bytes, inicioDados) !== fimDados) return recusa;
    } else if (compactadoLocal !== entrada.compactado) return recusa;

    let aberto: number | null;
    if (entrada.metodo === 0) aberto = entrada.compactado;
    else if (entrada.metodo === 8)
      aberto = await contarAberto(bytes.subarray(inicioDados, fimDados), limite - total);
    else return recusa;
    if (aberto === null) return grande;
    // O tamanho real tem de ser o declarado: divergência é zip adulterado.
    if (aberto < 0 || aberto !== entrada.aberto) return recusa;
    total += aberto;
    if (total > limite) return grande;

    // Descritor de dados opcional depois dos dados (bit 3 das flags), com ou
    // sem assinatura.
    let proximo = fimDados;
    if (entrada.flags & 0x08) {
      proximo +=
        proximo + 4 <= bytes.length && visao.getUint32(proximo, true) === ASSINATURA_DESCRITOR
          ? 16
          : 12;
    }
    esperado = proximo;
  }
  // A última entrada termina onde começa o índice.
  return esperado === indice.inicioIndice ? null : recusa;
}
