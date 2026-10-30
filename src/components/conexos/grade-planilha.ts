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
  editOptions?: { value: string; label: string }[];
  editOptionsRequired?: boolean;
}

export const ehTipoNumerico = (t: TipoColuna) => t === "money" || t === "number" || t === "percent";

/** Número da célula como decimal canônico ("1234.5"), venha como `number` ou texto. */
export function decimalDaCelula(v: unknown): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? decimalDeNumero(v) : null;
  return decimalDoBanco(v);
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
  const t = texto.replace(/\r\n?/g, "\n");
  while (i < t.length) {
    const ch = t[i];
    if (entreAspas) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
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
function celulaTsv(s: string): string {
  return /[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function escreverTsv(matriz: string[][]): string {
  return matriz.map((l) => l.map(celulaTsv).join("\t")).join("\r\n");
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
export function textoParaCopiar(type: TipoColuna, v: unknown, casas = CASAS_DECIMAIS_MAX): string {
  if (v == null || v === "—") return "";
  if (ehTipoNumerico(type)) {
    const d = decimalDaCelula(v);
    return d === null ? "" : formatarDecimalBR(d, 0, casas, false);
  }
  if (type === "date") {
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
  }
  return String(v);
}

// ─── CONVERSÃO DO QUE SE COLA ───────────────────────────────────────────────

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** "05/03/2024", "5/3/24" ou "2024-03-05" → "2024-03-05". `null` = não é data. */
export function dataDoTexto(s: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return validarData(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (m) {
    const ano = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return validarData(ano, +m[2], +m[1]);
  }
  return null;
}

function validarData(ano: number, mes: number, dia: number): string | null {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia)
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
  const s = texto.trim();
  if (col.editOptions) {
    if (!s) {
      return col.editOptionsRequired
        ? { ok: false, motivo: "a lista não aceita vazio" }
        : { ok: true, valor: "" };
    }
    const alvo = semAcento(s);
    const op =
      col.editOptions.find((o) => semAcento(o.label) === alvo) ??
      col.editOptions.find((o) => semAcento(o.value) === alvo);
    return op ? { ok: true, valor: op.value } : { ok: false, motivo: `"${s}" não está na lista` };
  }
  if (!s) return { ok: true, valor: "" };
  if (ehTipoNumerico(col.type)) {
    const d = decimalDaPlanilha(s, casasDoCampo(col.id));
    return d === null ? { ok: false, motivo: `"${s}" não é número` } : { ok: true, valor: d };
  }
  if (col.type === "date") {
    const d = dataDoTexto(s);
    return d === null ? { ok: false, motivo: `"${s}" não é data` } : { ok: true, valor: d };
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
export function valorDeGravacao(col: ColunaPlanilha, v: unknown): string {
  if (v == null || v === "—") return "";
  if (col.editOptions) {
    const s = String(v);
    return col.editOptions.find((o) => o.label === s)?.value ?? "";
  }
  if (ehTipoNumerico(col.type)) return decimalDaCelula(v) ?? "";
  if (col.type === "date") return typeof v === "string" ? v.slice(0, 10) : "";
  return String(v);
}

/** Dois valores de gravação são o MESMO valor? Número compara pelo número. */
export function mesmoValor(col: ColunaPlanilha, a: string, b: string): boolean {
  if (a === b) return true;
  if (ehTipoNumerico(col.type) && !col.editOptions) {
    const da = a === "" ? null : decimalDoBanco(a);
    const db = b === "" ? null : decimalDoBanco(b);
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
  const s = Math.max(0, Math.round((agora - quando) / 1000));
  if (s < 45) return "agora";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  return `há ${Math.round(m / 60)} h`;
}

/** Quantas ações o desfazer guarda. Ninguém volta 500 passos; é só um teto de memória. */
export const LIMITE_DESFAZER = 500;
