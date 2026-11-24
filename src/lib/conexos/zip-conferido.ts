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
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (v.getUint32(i, true) === ASSINATURA_FIM) {
      fim = i;
      break;
    }
  }
  if (fim < 0) return null;
  const total = v.getUint16(fim + 10, true);
  const inicioIndice = v.getUint32(fim + 16, true);
  // zip64 (mais de 65 mil entradas ou mais de 4 GB): uma planilha legítima do
  // sistema nunca chega perto.
  if (total === 0xffff || inicioIndice === 0xffffffff || inicioIndice >= bytes.length) return null;
  const entradas: Entrada[] = [];
  let p = inicioIndice;
  for (let n = 0; n < total; n++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== ASSINATURA_CENTRAL) return null;
    const tamNome = v.getUint16(p + 28, true);
    const e: Entrada = {
      flags: v.getUint16(p + 8, true),
      metodo: v.getUint16(p + 10, true),
      compactado: v.getUint32(p + 20, true),
      aberto: v.getUint32(p + 24, true),
      local: v.getUint32(p + 42, true),
      nome: Buffer.from(bytes.subarray(p + 46, p + 46 + tamNome)).toString("latin1"),
    };
    if (e.compactado === 0xffffffff || e.aberto === 0xffffffff || e.local === 0xffffffff)
      return null;
    entradas.push(e);
    p += 46 + tamNome + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return { entradas, inicioIndice };
}

/** Descompacta `dados` contando a saída; para e devolve `null` acima de `teto`. */
function contarAberto(dados: Uint8Array, teto: number): Promise<number | null> {
  return new Promise((resolve) => {
    const inflar = createInflateRaw();
    let n = 0;
    let acabou = false;
    const terminar = (r: number | null) => {
      if (acabou) return;
      acabou = true;
      resolve(r);
    };
    inflar.on("data", (pedaco: Buffer) => {
      n += pedaco.length;
      if (n > teto) {
        inflar.destroy();
        terminar(null);
      }
    });
    inflar.on("end", () => terminar(n));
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
 * frase para o usuário. Arquivo que nem é zip passa (a leitura adiante recusa,
 * com a mensagem de sempre).
 */
export async function conferirZip(
  nome: string,
  bytes: Uint8Array,
  limite = LIMITE_DESCOMPACTADO_BYTES,
): Promise<{ status: number; mensagem: string } | null> {
  const indice = lerIndice(bytes);
  if (!indice) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const recusa = { status: 400, mensagem: foraDoPadrao(nome) };
  const grande = { status: 413, mensagem: planilhaGrandeDemais(nome) };

  // Na ordem em que o leitor as encontra: pela posição no arquivo.
  const ordem = [...indice.entradas].sort((a, b) => a.local - b.local);
  let esperado = 0;
  let total = 0;
  for (let k = 0; k < ordem.length; k++) {
    const e = ordem[k];
    // Cada entrada começa onde a anterior terminou: nada escondido entre elas.
    if (e.local !== esperado) return recusa;
    if (e.local + 30 > bytes.length || v.getUint32(e.local, true) !== ASSINATURA_LOCAL)
      return recusa;
    const inicioDados =
      e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
    const fimDados = inicioDados + e.compactado;
    if (fimDados > indice.inicioIndice) return recusa;

    let aberto: number | null;
    if (e.metodo === 0) aberto = e.compactado;
    else if (e.metodo === 8)
      aberto = await contarAberto(bytes.subarray(inicioDados, fimDados), limite - total);
    else return recusa;
    if (aberto === null) return grande;
    // O tamanho real tem de ser o declarado: divergência é zip adulterado.
    if (aberto < 0 || aberto !== e.aberto) return recusa;
    total += aberto;
    if (total > limite) return grande;

    // Descritor de dados opcional depois dos dados (bit 3 das flags), com ou
    // sem assinatura.
    let proximo = fimDados;
    if (e.flags & 0x08) {
      proximo +=
        proximo + 4 <= bytes.length && v.getUint32(proximo, true) === ASSINATURA_DESCRITOR
          ? 16
          : 12;
    }
    esperado = proximo;
  }
  // A última entrada termina onde começa o índice.
  return esperado === indice.inicioIndice ? null : recusa;
}
