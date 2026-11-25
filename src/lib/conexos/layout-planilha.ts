/**
 * O assistente de layout da importação (1.1.14): o conteúdo de cada coluna
 * combina com o que ela deveria ter?
 *
 * Nasceu da carga de venda de 148.784 linhas em que o bloco Cliente→Deduções
 * estava UMA coluna à direita. Cada valor passava pela importação sem erro, só
 * que na coluna errada, e a conferência mostrava dezenas de avisos que eram
 * consequência disso sem dizer a causa.
 *
 * Funciona com QUALQUER layout que o sistema gere, porque não olha a posição:
 * olha o id técnico de cada coluna (linha 1 oculta), e é o id que diz o
 * formato esperado (`CONEXO_COLUMNS`). A ordem e o conjunto de colunas mudam
 * com a visão exportada; o id não.
 *
 * Módulo puro: recebe as colunas e uma amostra das linhas, não toca no banco.
 * Quem amostra é `import-preflight.ts`.
 */
import { CONEXO_COLUMNS } from "./columns-sql";

/** O que uma coluna deve conter, do ponto de vista do formato. */
export type Formato =
  | "inteiro"
  | "numero"
  | "data"
  | "cpf"
  | "cnpj"
  | "email"
  | "simnao"
  | "telefone"
  | "cadastro"
  | "texto";

export const NOME_FORMATO: Record<Formato, string> = {
  inteiro: "número inteiro",
  numero: "valor numérico",
  data: "data",
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "e-mail",
  simnao: "Sim ou Não",
  telefone: "telefone",
  cadastro: "nome de cadastro",
  texto: "texto",
};

/**
 * O formato esperado de uma coluna, pelo id técnico. `null` quando não há o
 * que conferir: coluna desconhecida ou texto livre que aceita qualquer coisa
 * (nº de contrato, observações…), que não serve de prova de nada.
 */
export function formatoEsperado(
  campo: string,
  tiposUsuario: Record<string, string> = {},
): Formato | null {
  if (campo === "id") return "inteiro";
  if (/Cpf$/.test(campo)) return "cpf";
  if (/Cnpj$/.test(campo)) return "cnpj";
  if (/Email$/.test(campo)) return "email";
  if (/Telefone(Celular|Fixo)$/.test(campo)) return "telefone";
  if (campo.startsWith("cf:")) {
    const tipo = tiposUsuario[campo.slice(3)];
    if (tipo === "number" || tipo === "money" || tipo === "percent") return "numero";
    if (tipo === "date") return "data";
    if (tipo === "boolean") return "simnao";
    return null;
  }
  const meta = CONEXO_COLUMNS[campo];
  if (!meta) return null;
  switch (meta.type) {
    case "number":
    case "money":
    case "percent":
      return "numero";
    case "date":
      return "data";
    case "enum":
      return "cadastro";
    default:
      // Nomes de pessoa e de obra: precisam ter letra. O resto do texto livre
      // (nº de contrato, instrumento, observações) aceita qualquer coisa.
      return NOMES_DE_CADASTRO.has(campo) ? "cadastro" : null;
  }
}

/** Colunas de texto que são NOME de pessoa, empresa ou obra: precisam ter letra. */
const NOMES_DE_CADASTRO = new Set([
  "participante",
  "contratada",
  "contratante",
  "interveniente",
  "produto",
]);

const SO_DIGITOS = (valor: string) => valor.replace(/[\s.\-/()+]/g, "");
const TEM_LETRA = /\p{L}/u;

/** Os formatos que um valor PODE ser. Um "123" é inteiro, número e texto. */
export function compativel(valor: string, formato: Formato): boolean {
  const limpo = valor.trim();
  switch (formato) {
    case "inteiro":
      return /^\d+$/.test(limpo);
    case "numero":
      return /\d/.test(limpo) && /^-?\s*(R\$)?\s*-?[\d.,\s]+%?$/.test(limpo);
    case "data":
      return (
        /^\d{4}-\d{2}-\d{2}/.test(limpo) ||
        /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(limpo) ||
        // Data guardada como número de série do Excel (1955 a 2119).
        (/^\d{5}$/.test(limpo) && Number(limpo) >= 20000 && Number(limpo) <= 80000)
      );
    case "cpf":
      return /^\d{11}$/.test(SO_DIGITOS(limpo));
    case "cnpj":
      return /^\d{14}$/.test(SO_DIGITOS(limpo));
    case "email":
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo);
    case "simnao":
      return /^(sim|n[aã]o|s|n|x|true|false|verdadeiro|falso|1|0)$/i.test(limpo);
    case "telefone":
      return /^\d{8,13}$/.test(SO_DIGITOS(limpo));
    case "cadastro":
      return TEM_LETRA.test(limpo) && !compativel(limpo, "email");
    case "texto":
      return true;
  }
}

/** O formato que melhor descreve um valor, para dizer "encontrado: CPF". */
function formatoDoValor(valor: string): Formato {
  for (const formato of ["email", "data", "cnpj", "cpf", "simnao", "numero"] as const)
    if (compativel(valor, formato)) return formato;
  return "texto";
}

export interface ColunaLayout {
  /** Posição na planilha, a partir de 0 (A = 0). */
  indice: number;
  letra: string;
  campo: string;
  rotulo: string;
  esperado: Formato | null;
  /** Formato mais comum entre os valores preenchidos da amostra. */
  encontrado: Formato | null;
  /** Os dois acima por extenso, prontos para a tela (que não importa este módulo). */
  esperadoNome: string | null;
  encontradoNome: string | null;
  preenchidos: number;
  /** Fração dos preenchidos que combina com o esperado (`null` = sem o que medir). */
  aderencia: number | null;
  exemplo: string | null;
  situacao: "certa" | "vazia" | "confira" | "deslocada" | "sem-regra";
}

export interface BlocoDeslocado {
  /** Colunas que receberam o conteúdo errado, da primeira à última. */
  de: string;
  ate: string;
  /** +1 = o conteúdo está uma coluna à DIREITA de onde deveria. */
  deslocamento: number;
  /** Coluna que ficou vazia por causa do deslocamento, se houver. */
  vazia: string | null;
  /** Frase para a tela. */
  texto: string;
}

export interface AnaliseLayout {
  colunas: ColunaLayout[];
  blocos: BlocoDeslocado[];
  /** Colunas fora do bloco com conteúdo que não combina. Não impedem. */
  confira: ColunaLayout[];
  /** Há bloco deslocado: a importação não pode seguir. */
  bloqueia: boolean;
  amostra: number;
}

export function letraDaColuna(i: number): string {
  let letras = "";
  for (let resto = i + 1; resto > 0; resto = Math.floor((resto - 1) / 26))
    letras = String.fromCharCode(65 + ((resto - 1) % 26)) + letras;
  return letras;
}

/** Abaixo disto a coluna não tem amostra suficiente para acusar nada. */
const MINIMO_PREENCHIDOS = 10;
/** Aderência abaixo disto é "não combina". */
const NAO_COMBINA = 0.5;
/** A âncora de um deslocamento: quase nada combina com o próprio lugar... */
const ANCORA_PROPRIA = 0.2;
/** ...e quase tudo combina com o lugar vizinho. */
const ANCORA_VIZINHA = 0.8;

function aderencia(valores: string[], formato: Formato | null): number | null {
  if (!formato || valores.length < MINIMO_PREENCHIDOS) return null;
  let ok = 0;
  for (const valor of valores) if (compativel(valor, formato)) ok++;
  return ok / valores.length;
}

export function analisarLayout(
  colunasPlanilha: { id: string; rotulo: string }[],
  amostra: Record<string, string>[],
  tiposUsuario: Record<string, string> = {},
): AnaliseLayout {
  const valoresDe = colunasPlanilha.map((coluna) =>
    coluna.id
      ? amostra
          .map((linha) => linha[coluna.id])
          .filter((valor): valor is string => !!valor && valor.trim() !== "")
      : [],
  );
  const esperados = colunasPlanilha.map((coluna) =>
    coluna.id ? formatoEsperado(coluna.id, tiposUsuario) : null,
  );
  // Para a leitura DESLOCADA, texto livre conta: "isto caberia na coluna de
  // instrumento?" — sim, cabe qualquer coisa. Sozinho isso não prova nada, e é
  // por isso que um bloco só se confirma com prova forte (ver abaixo).
  const aceitaNaVizinha = colunasPlanilha.map(
    (coluna, i): Formato | null =>
      esperados[i] ?? (coluna.id && CONEXO_COLUMNS[coluna.id] ? "texto" : null),
  );

  const colunas: ColunaLayout[] = colunasPlanilha.map((coluna, i) => {
    const vals = valoresDe[i];
    const contagem = new Map<Formato, number>();
    for (const valor of vals) {
      const formato = formatoDoValor(valor);
      contagem.set(formato, (contagem.get(formato) ?? 0) + 1);
    }
    const encontrado =
      [...contagem.entries()].sort((contagemA, contagemB) => contagemB[1] - contagemA[1])[0]?.[0] ??
      null;
    const ader = aderencia(vals, esperados[i]);
    const exemplo =
      (esperados[i] ? vals.find((valor) => !compativel(valor, esperados[i]!)) : undefined) ??
      vals[0] ??
      null;
    return {
      indice: i,
      letra: letraDaColuna(i),
      campo: coluna.id,
      rotulo: coluna.rotulo || coluna.id,
      esperado: esperados[i],
      encontrado,
      esperadoNome: esperados[i] ? NOME_FORMATO[esperados[i]!] : null,
      encontradoNome: encontrado ? NOME_FORMATO[encontrado] : null,
      preenchidos: vals.length,
      aderencia: ader,
      exemplo: exemplo ? exemplo.slice(0, 60) : null,
      situacao: !esperados[i]
        ? "sem-regra"
        : vals.length === 0
          ? "vazia"
          : ader !== null && ader < NAO_COMBINA
            ? "confira"
            : "certa",
    };
  });

  // ── Deslocamento ─────────────────────────────────────────────────────────
  // Âncora: coluna em que quase nada combina com o próprio lugar e quase tudo
  // combina com o lugar de uma vizinha (`deslocamento` colunas antes). A partir dela, o
  // bloco se estende enquanto a leitura deslocada é tão boa quanto a normal, e
  // para na coluna que ficou vazia ou onde o deslocamento deixa de explicar.
  const blocos: BlocoDeslocado[] = [];
  const noBloco = new Set<number>();
  for (const deslocamento of [1, -1, 2, -2]) {
    const cabeAqui = (j: number) => aderencia(valoresDe[j], aceitaNaVizinha[j - deslocamento]);
    for (let i = 0; i < colunas.length; i++) {
      if (noBloco.has(i) || i - deslocamento < 0 || i - deslocamento >= colunas.length) continue;
      const propria = colunas[i].aderencia;
      const vizinha = cabeAqui(i);
      if (propria === null || vizinha === null) continue;
      if (!(propria <= ANCORA_PROPRIA && vizinha >= ANCORA_VIZINHA)) continue;

      const explica = (j: number) => {
        if (j < 0 || j >= colunas.length) return false;
        if (j - deslocamento < 0 || j - deslocamento >= colunas.length || noBloco.has(j))
          return false;
        if (valoresDe[j].length === 0) return false;
        const propriaJ = colunas[j].aderencia;
        const vizinhaJ = cabeAqui(j);
        // Sem regra dos dois lados (texto livre): não prova, mas também não
        // desmente — o bloco atravessa.
        if (propriaJ === null && vizinhaJ === null) return true;
        if (vizinhaJ === null) return false;
        return vizinhaJ >= (propriaJ ?? 0) && vizinhaJ >= NAO_COMBINA;
      };
      let ini = i;
      let fim = i;
      while (explica(ini - 1)) ini--;
      while (explica(fim + 1)) fim++;
      // A coluna que deveria ter recebido o primeiro valor do bloco ficou vazia?
      const vazia = deslocamento > 0 ? ini - deslocamento : fim - deslocamento;
      const vaziaCol =
        vazia >= 0 && vazia < colunas.length && valoresDe[vazia].length === 0
          ? colunas[vazia]
          : null;

      // Prova forte: a vizinha tem formato que DISTINGUE (valor, data, CPF…),
      // ou o deslocamento deixou uma coluna vazia para trás. Só "texto em
      // coluna de valor, ao lado de uma de texto livre" pode ser um "N/A"
      // digitado de propósito — fica como "Confira", não bloqueia.
      const distingue =
        esperados[i - deslocamento] !== null && esperados[i - deslocamento] !== "texto";
      if (!distingue && !vaziaCol) continue;
      // E o conteúdo tem de ter SAÍDO de onde era: a coluna de origem também
      // está no bloco, ou ficou vazia. Se ela continua certa, é CÓPIA (o CNPJ
      // com o CPF do cliente), não deslocamento — vira "Confira".
      const origem = i - deslocamento;
      const saiu = (origem >= ini && origem <= fim) || vaziaCol?.indice === origem;
      if (!saiu) continue;

      for (let j = ini; j <= fim; j++) {
        noBloco.add(j);
        colunas[j].situacao = "deslocada";
      }
      if (vaziaCol) vaziaCol.situacao = "deslocada";
      const de = colunas[ini];
      const ate = colunas[fim];
      const lado = deslocamento > 0 ? "à direita" : "à esquerda";
      const quanto =
        Math.abs(deslocamento) === 1 ? "uma coluna" : `${Math.abs(deslocamento)} colunas`;
      const quantas = fim - ini + 1;
      blocos.push({
        de: de.letra,
        ate: ate.letra,
        deslocamento: deslocamento,
        vazia: vaziaCol?.letra ?? null,
        texto:
          `${quantas === 1 ? "A coluna" : `As ${quantas} colunas`} ${de.letra}${quantas > 1 ? ` a ${ate.letra}` : ""} ` +
          `parece${quantas === 1 ? "" : "m"} estar ${quanto} ${lado}: o conteúdo de "${colunas[ini - deslocamento].rotulo}" ` +
          `está em "${de.rotulo}"` +
          (vaziaCol ? `, e "${vaziaCol.rotulo}" (${vaziaCol.letra}) ficou vazia` : "") +
          `. Por exemplo, "${colunas[i].rotulo}" (${colunas[i].letra}) deveria ter ` +
          `${NOME_FORMATO[colunas[i].esperado!]} e traz valores como "${colunas[i].exemplo}".`,
      });
    }
  }

  const confira = colunas.filter((coluna) => coluna.situacao === "confira");
  return { colunas, blocos, confira, bloqueia: blocos.length > 0, amostra: amostra.length };
}
