/**
 * Leitura da planilha do SharePoint, em fluxo (1.1.15). Só do servidor.
 *
 * A planilha real tem 165 mil linhas e ~48 MB: o arquivo nunca é aberto
 * inteiro na memória (o modelo de objetos do ExcelJS custa ~25 KB por linha,
 * ver a importação). O cabeçalho não está na linha 1 — no arquivo do cliente
 * está na 5, com os SUBTOTAIS na 4 —, então ele é PROCURADO: é a linha, entre
 * as primeiras, que mais reconhece colunas.
 *
 * `styles: "cache"`, ao contrário da importação: sem os estilos o ExcelJS não
 * sabe que uma célula é data e entrega o número de série.
 */
import type ExcelJS from "exceljs";
import { abrirLeitorXlsx } from "../leitor-xlsx";
import { COLUNA_DO_CAMPO, pontuarCabecalho, type Campo } from "./colunas";
import { lerValor, valorDaCelula } from "./valores";

/** Até onde se procura o cabeçalho. */
const LINHAS_DE_PROCURA = 20;
/** Abaixo disto a linha não é cabeçalho: é título, total ou dado. */
const MINIMO_RECONHECIDAS = 5;

function abrir(caminho: string) {
  // Com teto do que se descompacta (1.4.31): ver `leitor-xlsx.ts`.
  return abrirLeitorXlsx(caminho, {
    entries: "emit",
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "cache",
    worksheets: "emit",
  });
}

/** Os valores de uma linha do ExcelJS, 0-based (A = 0). */
function valoresDaLinha(row: ExcelJS.Row): unknown[] {
  const valores = row.values as unknown[];
  return Array.isArray(valores) ? valores.slice(1) : [];
}

const textoDoCabecalho = (celula: unknown) => {
  const valor = valorDaCelula(celula);
  return valor === null || valor === undefined ? "" : String(valor).trim();
};

export interface CabecalhoSp {
  /** Número da linha do cabeçalho na planilha (1-based). */
  linha: number;
  cabecalho: string[];
  /** Até 3 valores de cada coluna, das primeiras linhas de dados — para a tela de escolha. */
  exemplos: string[][];
}

/** Acha a linha do cabeçalho. `null` quando nenhuma das primeiras é. */
export async function lerCabecalhoSp(caminho: string): Promise<CabecalhoSp | null> {
  let melhor: { linha: number; cabecalho: string[]; pontos: number } | null = null;
  const exemplos: string[][] = [];
  let lidasDepois = 0;
  for await (const ws of abrir(caminho)) {
    for await (const row of ws) {
      if (melhor && row.number > melhor.linha) {
        valoresDaLinha(row).forEach((celula, i) => {
          const texto = textoDoCabecalho(celula);
          if (!texto) return;
          const lista = (exemplos[i] ??= []);
          if (lista.length < 3) lista.push(texto.slice(0, 60));
        });
        if (++lidasDepois >= 6) break;
        continue;
      }
      if (row.number > LINHAS_DE_PROCURA) break;
      const cab = valoresDaLinha(row).map(textoDoCabecalho);
      const pontos = pontuarCabecalho(cab);
      if (pontos >= MINIMO_RECONHECIDAS && (!melhor || pontos > melhor.pontos))
        melhor = { linha: row.number, cabecalho: cab, pontos };
    }
    break; // só a primeira aba
  }
  if (!melhor) return null;
  return {
    linha: melhor.linha,
    cabecalho: melhor.cabecalho,
    exemplos: melhor.cabecalho.map((_, i) => exemplos[i] ?? []),
  };
}

export interface LinhaSp {
  id: string;
  valores: Partial<Record<Campo, number | string | null>>;
}

/** O ID de conexo de uma célula: inteiro, sem casa decimal. */
function idDaCelula(celula: unknown): string | null {
  const valor = valorDaCelula(celula);
  if (typeof valor === "number") return Number.isInteger(valor) && valor > 0 ? String(valor) : null;
  if (typeof valor === "string") {
    const texto = valor.trim();
    return /^\d+$/.test(texto) && Number(texto) > 0 ? String(Number(texto)) : null;
  }
  return null;
}

/**
 * Lê as linhas de dados (as que têm ID numérico — o SUBTOTAL e linhas soltas
 * ficam de fora) e entrega em lotes. `filtro` decide se a linha entra no
 * recorte, já com os valores lidos.
 */
export async function lerLinhasSp(
  caminho: string,
  linhaCabecalho: number,
  indices: Partial<Record<Campo, number>>,
  filtro: (l: LinhaSp) => boolean,
  aoLote: (linhas: LinhaSp[], lidas: number) => Promise<void>,
  tamanhoLote = 5_000,
): Promise<{ lidas: number; noRecorte: number }> {
  const campos = Object.entries(indices) as [Campo, number][];
  const iId = indices.id;
  if (iId === undefined) throw new Error("A planilha não tem a coluna do ID.");
  let lote: LinhaSp[] = [];
  let lidas = 0;
  let noRecorte = 0;
  for await (const ws of abrir(caminho)) {
    for await (const row of ws) {
      if (row.number <= linhaCabecalho) continue;
      const vals = valoresDaLinha(row);
      const id = idDaCelula(vals[iId]);
      if (!id) continue;
      lidas++;
      const valores: LinhaSp["valores"] = {};
      for (const [campo, i] of campos) {
        if (campo === "id") continue;
        const col = COLUNA_DO_CAMPO.get(campo);
        if (col) valores[campo] = lerValor(col.tipo, vals[i]);
      }
      const linha = { id, valores };
      if (!filtro(linha)) continue;
      noRecorte++;
      lote.push(linha);
      if (lote.length >= tamanhoLote) {
        await aoLote(lote, lidas);
        lote = [];
      }
    }
    break;
  }
  if (lote.length) await aoLote(lote, lidas);
  return { lidas, noRecorte };
}
