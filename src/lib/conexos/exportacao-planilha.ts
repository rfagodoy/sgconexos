/**
 * Gera a planilha de Conexos NO SERVIDOR, direto do banco para um arquivo, com
 * memória constante (1.4.27). SÓ SERVIDOR: carregue com `await import()`.
 *
 * Por que existe: no navegador, montar a planilha custa cerca de 39 MB por mil
 * linhas (medido na 1.4.26). A base de 168 mil conexos com 77 colunas pede uns
 * 6,5 GB e não termina.
 *
 * Como funciona:
 *
 *   1. UMA consulta, em fluxo, com o mesmo filtro, busca e ordenação da grade
 *      (`buildWhere`/`buildOrder`, os mesmos da tela).
 *   2. As primeiras linhas viram uma AMOSTRA, montada pelo mesmo
 *      `buildConexosWorkbook` da exportação do navegador: de lá saem cabeçalho,
 *      notas, estilos, larguras, proteção e a aba "Dicionário", idênticos.
 *   3. As linhas de dados são escritas à mão (`planilha-xml.ts`), com os
 *      estilos da amostra, e compactadas em fluxo para o disco.
 *
 * Diferenças para o arquivo do navegador, as duas sem efeito na reimportação:
 * a largura das colunas é ajustada pela amostra, e não por todas as linhas; e
 * célula vazia sai sem valor, em vez de texto vazio.
 */
import { writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { consultarEmFluxo } from "@/db/client";
import type { ConexoRow } from "./derive";
import type { ColType } from "./columns-sql";
import { ParamBag, type FilterValue } from "./filter-sql";
import { codificarLinha, decodificarLinha, ordemDaLinha } from "./pagina";
import {
  buildConexosWorkbook,
  escreverWorkbook,
  valorNumericoDaCelula,
  type ExportCol,
} from "./export-xlsx";
import { celulaXml, letraDaColuna, partesDaAba } from "./planilha-xml";
import { EscritorZip } from "./zip-em-fluxo";

/** Linhas da amostra que o ExcelJS monta. Ver o cabeçalho do arquivo. */
export const LINHAS_DA_AMOSTRA = 200;
/** O Excel vai até a linha 1.048.576; duas são do cabeçalho. */
export const MAXIMO_DE_LINHAS = 1_048_574;
const ABA_DE_DADOS = "xl/worksheets/sheet1.xml";

/** Coluna pedida pela tela: o que `ExportCol` tem, menos a função de leitura. */
export type ColunaPedida = Omit<ExportCol, "getValue">;

export interface ConsultaDaGrade {
  search: string;
  sort: { id: string; dir: "asc" | "desc" } | null;
  filters: Record<string, unknown>;
  customColTypes: Record<string, string>;
}

/**
 * A leitura de cada coluna, igual à da grade (`accessor` em
 * `_app.conexos.tsx`): coluna de usuário (`cf:nome`) sai de `customFields`;
 * todas as outras têm, na linha, um campo com o mesmo nome do id.
 */
function comLeitura(coluna: ColunaPedida): ExportCol {
  if (coluna.id.startsWith("cf:")) {
    const nome = coluna.id.slice(3);
    return { ...coluna, getValue: (linha) => linha._raw.customFields?.[nome] };
  }
  return {
    ...coluna,
    getValue: (linha) => (linha as unknown as Record<string, unknown>)[coluna.id],
  };
}

/** SQL e parâmetros da consulta da grade, e a contagem do mesmo filtro. */
export async function sqlDaExportacao(colunas: readonly ColunaPedida[], consulta: ConsultaDaGrade) {
  const { resolveCols, selectListFor, fromFor, buildWhere, buildOrder } =
    await import("./conexos-servidor");
  const tipos = consulta.customColTypes as Record<string, ColType>;
  const filtros = consulta.filters as Record<string, FilterValue>;
  const colIds = resolveCols(colunas.map((coluna) => coluna.id));
  const bag = new ParamBag();
  const onde = buildWhere(consulta.search, filtros, bag, tipos);
  const ondeSql = onde ? ` where ${onde}` : "";
  const doFiltro = Object.keys(filtros ?? {});
  const daOrdem = consulta.sort?.id ? [consulta.sort.id] : [];
  return {
    colIds,
    params: bag.params.slice(),
    linhas:
      `select ${selectListFor(colIds)} ${fromFor([...colIds, ...doFiltro, ...daOrdem])}` +
      `${ondeSql} ${buildOrder(consulta.sort, tipos)}`,
    contagem: `select count(*) as n ${fromFor(doFiltro)}${ondeSql}`,
  };
}

export async function gravarPlanilhaConexos(opcoes: {
  destino: string;
  colunas: readonly ColunaPedida[];
  consulta: ConsultaDaGrade;
  sinal?: AbortSignal;
  aoProgredir?: (linhas: number) => void;
}): Promise<{ linhas: number; bytes: number }> {
  const pedidas = opcoes.colunas.map(comLeitura);
  // O mesmo que `buildConexosWorkbook` faz: sem ID a planilha não reimporta.
  const cols: ExportCol[] = pedidas.some((coluna) => coluna.id === "id")
    ? pedidas
    : [{ id: "id", header: "ID", getValue: (linha) => linha.id, editable: false }, ...pedidas];

  const sql = await sqlDaExportacao(cols, opcoes.consulta);
  const ordem = ordemDaLinha(sql.colIds);
  const decodificar = (bruta: Record<string, unknown>): ConexoRow =>
    decodificarLinha(codificarLinha(bruta, ordem), sql.colIds);

  const fluxo = consultarEmFluxo<Record<string, unknown>>(sql.linhas, sql.params, {
    sinal: opcoes.sinal,
  });
  let zip: EscritorZip | null = null;
  try {
    const primeiro = await fluxo.next();
    const primeiras = primeiro.done ? [] : primeiro.value.map(decodificar);
    const amostra = await escreverWorkbook(
      await buildConexosWorkbook(primeiras.slice(0, LINHAS_DA_AMOSTRA), cols, "dados"),
    );
    // Cabe inteira na amostra: o arquivo é exatamente o do navegador.
    if (primeiras.length <= LINHAS_DA_AMOSTRA) {
      const resto = primeiro.done ? primeiro : await fluxo.next();
      if (resto.done) {
        await writeFile(opcoes.destino, Buffer.from(amostra));
        opcoes.aoProgredir?.(primeiras.length);
        return { linhas: primeiras.length, bytes: amostra.byteLength };
      }
      for (const bruta of resto.value) primeiras.push(decodificar(bruta));
    }

    const modelo = await JSZip.loadAsync(amostra);
    const abaXml = await modelo.file(ABA_DE_DADOS)?.async("string");
    if (!abaXml) throw new Error("A amostra da planilha não tem a aba de dados.");
    const partes = partesDaAba(abaXml, cols.length);
    const letras = cols.map((_c, i) => letraDaColuna(i));
    const numericas = cols.map(
      (coluna) => coluna.type === "money" || coluna.type === "number" || coluna.type === "percent",
    );
    const calculadas = cols.map((coluna) => coluna.computed === true);
    const atributos = partes.atributosDaLinha ? " " + partes.atributosDaLinha : "";

    let linhas = 0;
    const xmlDasLinhas = (lote: readonly ConexoRow[]): string => {
      const pedacos: string[] = [];
      for (const linha of lote) {
        linhas++;
        if (linhas > MAXIMO_DE_LINHAS)
          throw new Error(
            `A exportação passa de ${MAXIMO_DE_LINHAS.toLocaleString("pt-BR")} linhas, ` +
              "o máximo de uma planilha do Excel. Aplique um filtro.",
          );
        const numeroDaLinha = linhas + 2;
        pedacos.push(`<row r="${numeroDaLinha}"${atributos}>`);
        for (let i = 0; i < cols.length; i++) {
          const valor = cols[i].getValue(linha);
          pedacos.push(
            celulaXml(
              letras[i] + numeroDaLinha,
              partes.estilos[i],
              valor == null
                ? ""
                : numericas[i]
                  ? valorNumericoDaCelula(valor, calculadas[i])
                  : valor,
            ),
          );
        }
        pedacos.push("</row>");
      }
      return pedacos.join("");
    };

    const abaDeDados = async function* (): AsyncGenerator<string> {
      yield partes.cabeca;
      yield xmlDasLinhas(primeiras);
      opcoes.aoProgredir?.(linhas);
      for (;;) {
        const proximo = await fluxo.next();
        if (proximo.done) break;
        yield xmlDasLinhas(proximo.value.map(decodificar));
        opcoes.aoProgredir?.(linhas);
      }
      yield partes.cauda(linhas + 2);
    };

    zip = await EscritorZip.abrir(opcoes.destino);
    // A ordem das entradas é a da amostra, que já vem com `xl/workbook.xml` na
    // frente das abas — sem isso a planilha não reimporta (ver
    // `reordenarParaLeituraEmStreaming`, em `export-xlsx.ts`).
    for (const nome of Object.keys(modelo.files)) {
      const entrada = modelo.files[nome];
      if (entrada.dir) continue;
      if (nome === ABA_DE_DADOS) await zip.arquivoEmFluxo(nome, abaDeDados());
      else await zip.arquivoPronto(nome, await entrada.async("nodebuffer"));
    }
    const bytes = await zip.fechar();
    zip = null;
    return { linhas, bytes };
  } finally {
    await zip?.abandonar();
    // Cancela a consulta no banco se a geração parou antes do fim.
    await fluxo.return().catch(() => {});
  }
}
