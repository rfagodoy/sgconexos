/**
 * Peças PURAS da grade em modo planilha (1.1.7): o formato da área de
 * transferência, a conversão do que se cola e a forma "de edição" de um valor.
 *
 * Ficam fora da DataTable para poderem ser testadas sem montar a tela — é aqui
 * que mora a regra de "o que o Excel copia, a grade cola" e vice-versa, e um
 * erro nela grava valor errado em centenas de células de uma vez.
 */
import { decimalDaPlanilha } from "@/lib/conexos/import";
import {
  CASAS_DECIMAIS_MAX,
  casasDoCampo,
  decimalDeNumero,
  decimalDoBanco,
  formatarDecimalBR,
} from "@/lib/decimal";

/** Os tipos de coluna da grade (espelho de `ColumnType`, sem importar a tela). */
export type TipoColuna = "text" | "number" | "money" | "percent" | "date" | "enum";

/** O mínimo de uma coluna que estas funções precisam conhecer. */
export interface ColunaPlanilha {
  /** Id da coluna — decide as casas do número (`casasDoCampo`). */
  id?: string;
  type: TipoColuna;
  editOptions?: { value: string; label: string; texto?: string }[];
  editOptionsRequired?: boolean;
}

export const ehTipoNumerico = (tipo: TipoColuna) =>
  tipo === "money" || tipo === "number" || tipo === "percent";

/** Número da célula como decimal canônico ("1234.5"), venha como `number` ou texto. */
export function decimalDaCelula(valor: unknown): string | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? decimalDeNumero(valor) : null;
  return decimalDoBanco(valor);
}

// ─── ÁREA DE TRANSFERÊNCIA (TSV, o formato do Excel) ────────────────────────

/**
 * Lê o texto colado como o Excel o escreve: colunas por TAB, linhas por quebra
 * de linha, e célula com TAB, quebra ou aspas vindo entre aspas (com `""` para
 * a aspa literal). A última quebra de linha — o Excel sempre põe uma — não vira
 * uma linha vazia a mais.
 */
export function lerTsv(texto: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let celula = "";
  let i = 0;
  let entreAspas = false;
  const normalizado = texto.replace(/\r\n?/g, "\n");
  while (i < normalizado.length) {
    const ch = normalizado[i];
    if (entreAspas) {
      if (ch === '"') {
        if (normalizado[i + 1] === '"') {
          celula += '"';
          i += 2;
          continue;
        }
        entreAspas = false;
        i++;
        continue;
      }
      celula += ch;
      i++;
      continue;
    }
    if (ch === '"' && celula === "") {
      entreAspas = true;
      i++;
      continue;
    }
    if (ch === "\t") {
      linha.push(celula);
      celula = "";
      i++;
      continue;
    }
    if (ch === "\n") {
      linha.push(celula);
      linhas.push(linha);
      linha = [];
      celula = "";
      i++;
      continue;
    }
    celula += ch;
    i++;
  }
  if (celula !== "" || linha.length) {
    linha.push(celula);
    linhas.push(linha);
  }
  return linhas;
}

/** Célula para o TSV: entre aspas só quando precisa, como o Excel faz. */
function celulaTsv(texto: string): string {
  return /[\t\n\r"]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function escreverTsv(matriz: string[][]): string {
  return matriz.map((linha) => linha.map(celulaTsv).join("\t")).join("\r\n");
}

/**
 * Valor de uma célula como vai para a área de transferência.
 *
 * Número com vírgula, SEM separador de milhar e com todas as casas: é o que o
 * Excel em português lê como número (o "1.234,5" também leria, mas a planilha
 * de alguém em inglês leria 1.234 como um e pouco). Percentual vai SEM o "%":
 * o Excel transforma "20,5%" em 0,205, e colar de volta no sistema daria 0,205%.
 * Data vai como DD/MM/AAAA.
 */
export function textoParaCopiar(
  type: TipoColuna,
  valor: unknown,
  casas = CASAS_DECIMAIS_MAX,
): string {
  if (valor == null || valor === "—") return "";
  if (ehTipoNumerico(type)) {
    const decimal = decimalDaCelula(valor);
    return decimal === null ? "" : formatarDecimalBR(decimal, 0, casas, false);
  }
  if (type === "date") {
    const partes = String(valor).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : String(valor);
  }
  return String(valor);
}

// ─── CONVERSÃO DO QUE SE COLA ───────────────────────────────────────────────

const semAcento = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** "05/03/2024", "5/3/24" ou "2024-03-05" → "2024-03-05". `null` = não é data. */
export function dataDoTexto(texto: string): string | null {
  const limpo = texto.trim();
  let partes = limpo.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (partes) return validarData(+partes[1], +partes[2], +partes[3]);
  partes = limpo.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (partes) {
    const ano = partes[3].length === 2 ? 2000 + +partes[3] : +partes[3];
    return validarData(ano, +partes[2], +partes[1]);
  }
  return null;
}

function validarData(ano: number, mes: number, dia: number): string | null {
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia)
    return null;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

export type Convertido = { ok: true; valor: string } | { ok: false; motivo: string };

/**
 * Texto colado → o valor que a gravação da célula espera — o MESMO formato que
 * o editor entrega (ver `fecharEdicao` na DataTable): número como decimal com
 * ponto, data AAAA-MM-DD, lista como o `value` da opção.
 *
 * Célula vazia limpa o campo, como apagar no editor — menos em lista
 * obrigatória, que não tem "nenhum".
 */
export function converterColado(col: ColunaPlanilha, texto: string): Convertido {
  const limpo = texto.trim();
  if (col.editOptions) {
    if (!limpo) {
      return col.editOptionsRequired
        ? { ok: false, motivo: "a lista não aceita vazio" }
        : { ok: true, valor: "" };
    }
    const alvo = semAcento(limpo);
    const op =
      col.editOptions.find((opcao) => semAcento(opcao.label) === alvo) ??
      col.editOptions.find((opcao) => semAcento(opcao.value) === alvo);
    return op
      ? { ok: true, valor: op.value }
      : { ok: false, motivo: `"${limpo}" não está na lista` };
  }
  if (!limpo) return { ok: true, valor: "" };
  if (ehTipoNumerico(col.type)) {
    const decimal = decimalDaPlanilha(limpo, casasDoCampo(col.id));
    return decimal === null
      ? { ok: false, motivo: `"${limpo}" não é número` }
      : { ok: true, valor: decimal };
  }
  if (col.type === "date") {
    const data = dataDoTexto(limpo);
    return data === null
      ? { ok: false, motivo: `"${limpo}" não é data` }
      : { ok: true, valor: data };
  }
  return { ok: true, valor: texto.replace(/\r?\n$/, "") };
}

/**
 * Valor ATUAL da célula no formato de gravação — o que o desfazer regrava e
 * aquilo contra o que ele confere se a célula mudou desde a edição.
 *
 * A lista chega da grade pelo RÓTULO (é o que o `accessor` devolve) e grava
 * pelo `value`; por isso a volta passa pelas opções.
 */
/** A opção cuja célula mostra `texto` — pelo `texto` próprio ou pelo rótulo (1.4.31). */
export function opcaoDaCelula<O extends { label: string; texto?: string }>(
  opcoes: readonly O[],
  texto: string,
): O | undefined {
  return opcoes.find((opcao) => (opcao.texto ?? opcao.label) === texto);
}

export function valorDeGravacao(col: ColunaPlanilha, valor: unknown): string {
  if (valor == null || valor === "—") return "";
  if (col.editOptions) {
    const rotulo = String(valor);
    return opcaoDaCelula(col.editOptions, rotulo)?.value ?? "";
  }
  if (ehTipoNumerico(col.type)) return decimalDaCelula(valor) ?? "";
  if (col.type === "date") return typeof valor === "string" ? valor.slice(0, 10) : "";
  return String(valor);
}

/** Dois valores de gravação são o MESMO valor? Número compara pelo número. */
export function mesmoValor(col: ColunaPlanilha, valorA: string, valorB: string): boolean {
  if (valorA === valorB) return true;
  if (ehTipoNumerico(col.type) && !col.editOptions) {
    const da = valorA === "" ? null : decimalDoBanco(valorA);
    const db = valorB === "" ? null : decimalDoBanco(valorB);
    return da === db;
  }
  return false;
}

// ─── DESFAZER ───────────────────────────────────────────────────────────────

/** Uma célula gravada: o que ela tinha e o que passou a ter. */
export interface CelulaAlterada {
  rowId: string;
  colId: string;
  antes: string;
  depois: string;
}

/**
 * Uma ação sobre LINHAS inteiras (1.1.11): incluir (colar como novas linhas) ou
 * excluir conexos. A tabela não sabe gravar linhas — quem desfaz e refaz é a
 * tela, pelo `desfazer.linhas` da DataTable. `dados` é dela (o lote da exclusão,
 * as assinaturas da inclusão), e muda a cada ida e volta.
 */
export interface AcaoDeLinhas {
  tipo: "inclusao" | "exclusao";
  ids: string[];
  dados: unknown;
}

/** Uma AÇÃO do usuário — uma edição, uma colagem, uma exclusão — é UM Ctrl+Z. */
export interface AcaoDesfazivel {
  rotulo: string;
  celulas: CelulaAlterada[];
  linhas?: AcaoDeLinhas;
  /** Para o ícone do histórico (1.1.11). */
  tipo?: TipoDeAcao;
  /** Quando aconteceu (ms) — o "há 2 min" do histórico. */
  quando?: number;
}

export type TipoDeAcao = "edicao" | "colagem" | "inclusao" | "exclusao";

/** O que o histórico do Desfazer mostra de cada ação (1.1.11). */
export interface ResumoDeAcao {
  rotulo: string;
  tipo: TipoDeAcao;
  quando: number;
}

/** As duas pilhas, do mais recente para o mais antigo. */
export interface EstadoDaPilha {
  desfazer: ResumoDeAcao[];
  refazer: ResumoDeAcao[];
}

/**
 * O que a tela pode pedir à pilha do Ctrl+Z da DataTable (1.1.11): registrar
 * uma ação que ela mesma fez (excluir, colar como novas), desfazer/refazer
 * pelo botão da barra, e devolver o foco à grade — o Ctrl+Z só vale com a
 * grade em foco, e depois de um clique na barra ele está no botão.
 */
export interface ControleDesfazer {
  registrar(acao: AcaoDesfazivel): void;
  voltar(sentido: "desfazer" | "refazer"): Promise<boolean>;
  /** Desfaz da mais recente até a de índice `i` (0 = a mais recente), inclusive. */
  desfazerAte(i: number): Promise<void>;
  focar(): void;
  /** A ação é a próxima do Ctrl+Z? (o "Desfazer" de um aviso só vale para ela) */
  eUltima(acao: AcaoDesfazivel): boolean;
}

/** "agora", "há 2 min", "há 1 h" — para o histórico. */
export function haQuanto(quando: number, agora: number = Date.now()): string {
  const segundos = Math.max(0, Math.round((agora - quando) / 1000));
  if (segundos < 45) return "agora";
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `há ${minutos} min`;
  return `há ${Math.round(minutos / 60)} h`;
}

/** Quantas ações o desfazer guarda. Ninguém volta 500 passos; é só um teto de memória. */
export const LIMITE_DESFAZER = 500;
