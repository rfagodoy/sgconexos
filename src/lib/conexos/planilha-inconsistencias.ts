/**
 * Planilha de inconsistências da importação (1.1.6; gerada no servidor desde a
 * 1.1.13).
 *
 * É a planilha que o usuário ENVIOU — mesmas colunas, mesma ordem, mesmos
 * cabeçalhos, a linha 1 oculta com os ids técnicos —, só com as linhas que a
 * conferência marcou, e com os valores exatamente como vieram. Os acréscimos:
 *
 *   - três colunas no COMEÇO (1.1.12; até a 1.1.11 eram duas, no fim):
 *     "O que está errado nesta linha", "O que fazer" e "Linha na planilha
 *     original". Quando a linha tem mais de um problema, eles vêm numerados, e
 *     o número do problema é o mesmo do que fazer. Cada problema diz o número
 *     do item no Resumo (1.1.13). Não têm id técnico na linha 1, então a
 *     importação as ignora — o arquivo pode ser corrigido e importado de novo;
 *   - a célula em conflito vem em AMARELO, com um comentário que a explica;
 *   - a aba "Resumo", com a mesma lista da tela, numerada.
 *
 * ⚠️ Por que no servidor e em streaming: até a 1.1.12 os dados iam inteiros ao
 * navegador e a pasta era montada lá. Na carga de 148.784 linhas do cliente
 * TODAS vieram marcadas, a resposta passou de 510 MB num texto só (o teto de
 * string do V8 é ~512 MB) e a tela mostrou "Invalid string length"; mesmo com
 * a resposta passando, o ExcelJS em memória estourou 8 GB montando o arquivo.
 * Aqui as linhas saem do staging em lotes e vão direto para o disco: a memória
 * não depende do tamanho da carga.
 */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { query, queryOne } from "@/db/client";
import { ErroHttp } from "@/lib/auth/sessao";
import { verificarAntesDeAplicar } from "./import-preflight";
import { analisarInconsistencias, type LinhaMarcada } from "./import-inconsistencias";
import type { Inconsistencia } from "./import-inconsistencias";
import type { PlanilhaDeInconsistencias } from "./import-actions";
import { CONEXO_COLUMNS } from "./columns-sql";
import { GRAVIDADE_ROTULO } from "./gravidade";

const AZUL = "FF1F4E79";
const BRANCO = "FFFFFFFF";
const AMARELO = "FFFFE9A8";
const VERMELHO = "FFB91C1C";
const VERMELHO_CLARO = "FFFDE8E8";
const VERDE = "FF15803D";
const VERDE_CLARO = "FFE6F4EA";
const CINZA = "FF595959";
const BORDA = { style: "thin" as const, color: { argb: "FFD9D9D9" } };

/** As colunas que a planilha acrescenta no começo, antes das do arquivo. */
const EXTRAS = 3;

/** Linhas do staging lidas por consulta. */
const LOTE = 5_000;

/** Número da planilha (texto do staging, com ponto) de volta a número. */
const NUMERO = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;

type Linha = PlanilhaDeInconsistencias["linhas"][number];
type Coluna = PlanilhaDeInconsistencias["colunas"][number];

/** O que a planilha precisa antes da primeira linha. */
export interface PreparoInconsistencias {
  arquivo: string;
  colunas: Coluna[];
  itens: Inconsistencia[];
  marcadas: Map<number, LinhaMarcada>;
  /** `id` do item → número dele no Resumo (a ordem da tela, a partir de 1). */
  numeroDoItem: Map<string, number>;
}

/**
 * Roda a conferência com as linhas e lê o layout do arquivo enviado
 * (migração 020). Só leitura: não mexe na trava nem no staging.
 */
export async function prepararInconsistencias(importId: string): Promise<PreparoInconsistencias> {
  const cab = await queryOne<{
    arquivo_nome: string | null;
    colunas: string | null;
    casas_arredondadas: number | null;
    casas_arredondadas_exemplo: string | null;
  }>(
    `select arquivo_nome, colunas, casas_arredondadas, casas_arredondadas_exemplo
       from conexos_import where id = @p0`,
    [importId],
  );
  if (!cab) throw new ErroHttp(404, "Importação não encontrada.");

  const pf = await verificarAntesDeAplicar(importId, { inconsistencias: false });
  const analise = await analisarInconsistencias(importId, pf, {
    comLinhas: true,
    casasArredondadas: Number(cab.casas_arredondadas ?? 0),
    casasExemplo: cab.casas_arredondadas_exemplo,
  });

  let layout: Array<{ id: string; rotulo: string }> = [];
  try {
    layout = cab.colunas ? (JSON.parse(cab.colunas) as typeof layout) : [];
  } catch {
    layout = [];
  }
  // Coluna sem id técnico não tem dado no staging — sai da planilha.
  layout = layout.filter((coluna) => coluna.id);
  // Sem o layout gravado (carga anterior à migração 020), as colunas saem na
  // ordem em que aparecem nas células, com o id técnico como rótulo.
  if (!layout.length) {
    const vistos = new Set<string>();
    const primeira = [...analise.marcadas.keys()]
      .sort((linhaA, linhaB) => linhaA - linhaB)
      .slice(0, LOTE);
    for (const registro of await celulasDasLinhas(importId, primeira))
      for (const campo of Object.keys(JSON.parse(registro.celulas) as object)) vistos.add(campo);
    layout = [...vistos].map((id) => ({ id, rotulo: id }));
  }

  const cols = CONEXO_COLUMNS as Record<string, { type?: string } | undefined>;
  return {
    arquivo: cab.arquivo_nome ?? "planilha.xlsx",
    colunas: layout.map((coluna) => ({ ...coluna, tipo: cols[coluna.id]?.type ?? "text" })),
    itens: analise.itens,
    marcadas: analise.marcadas,
    numeroDoItem: new Map(analise.itens.map((it, i) => [it.id, i + 1])),
  };
}

function celulasDasLinhas(importId: string, linhas: number[]) {
  return query<{ linha: number; celulas: string }>(
    `select linha, celulas from conexos_import_linhas
      where import_id = @p0 and linha in (select cast(value as int) from openjson(@p1))
      order by linha`,
    [importId, JSON.stringify(linhas)],
  );
}

/** As linhas marcadas, na ordem da planilha original, em lotes. */
export async function* lotesDeLinhasMarcadas(
  importId: string,
  preparo: PreparoInconsistencias,
): AsyncGenerator<Linha[]> {
  const marcadas = [...preparo.marcadas.keys()].sort((linhaA, linhaB) => linhaA - linhaB);
  for (let i = 0; i < marcadas.length; i += LOTE) {
    const lote: Linha[] = [];
    for (const registro of await celulasDasLinhas(importId, marcadas.slice(i, i + LOTE))) {
      const marcada = preparo.marcadas.get(registro.linha)!;
      lote.push({
        linha: registro.linha,
        celulas: JSON.parse(registro.celulas) as Record<string, string>,
        destacar: [...marcada.campos],
        problemas: marcada.problemas.map((ocorrencia) => {
          const numero = preparo.numeroDoItem.get(ocorrencia.item);
          return numero ? `${ocorrencia.problema} (item ${numero} do Resumo)` : ocorrencia.problema;
        }),
        fazer: marcada.problemas.map((ocorrencia) => ocorrencia.fazer),
      });
    }
    yield lote;
  }
}

/**
 * Dados da planilha de inconsistências, inteiros em memória — SÓ para os
 * scripts de verificação, que conferem linha a linha em cargas pequenas.
 *
 * A tela não passa por aqui: a planilha é gerada em lotes por
 * `gravarPlanilhaInconsistencias` (rota em `rota-inconsistencias.ts`).
 * Devolver tudo de uma vez foi o que estourou com a carga de 148.784 linhas
 * do cliente ("Invalid string length"). Mora aqui, e não em
 * `import-actions.ts`, porque aquele arquivo também vai para o navegador.
 */
export async function montarDadosInconsistencias(
  importId: string,
): Promise<PlanilhaDeInconsistencias> {
  const preparo = await prepararInconsistencias(importId);
  const linhas: Linha[] = [];
  for await (const lote of lotesDeLinhasMarcadas(importId, preparo)) linhas.push(...lote);
  return { arquivo: preparo.arquivo, colunas: preparo.colunas, linhas, itens: preparo.itens };
}

/**
 * O valor da célula como ele era no arquivo: o staging guarda TEXTO, e a
 * célula numérica ou de data do Excel precisa voltar a ser número ou data —
 * senão a planilha "idêntica" teria números alinhados como texto.
 */
function valorDaCelula(tipo: string, id: string, texto: string): ExcelJS.CellValue {
  if (tipo === "date") {
    if (/^\d+(\.\d+)?$/.test(texto)) {
      // Número de série do Excel (a leitura em streaming ignora o formato).
      return new Date(Math.floor(Number(texto)) * 86400000 + Date.UTC(1899, 11, 30));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return new Date(`${texto}T00:00:00Z`);
    return texto;
  }
  if (
    (tipo === "number" || tipo === "money" || tipo === "percent" || id === "id") &&
    NUMERO.test(texto)
  ) {
    return Number(texto);
  }
  return texto;
}

/** "1) …\n2) …" quando há mais de um; o texto puro quando há um só. */
function numerados(textos: string[]): string {
  return textos.length === 1
    ? textos[0]
    : textos.map((texto, i) => `${i + 1}) ${texto}`).join("\n");
}

/**
 * Grava a planilha em `destino`. `temporario` recebe o arquivo do ExcelJS
 * antes da reordenação (ver `reordenarZip`); quem chama apaga os dois.
 */
export async function gravarPlanilhaInconsistencias(
  importId: string,
  destino: string,
  temporario: string,
): Promise<{ linhas: number; arquivo: string }> {
  const preparo = await prepararInconsistencias(importId);
  const lotes = lotesDeLinhasMarcadas(importId, preparo);
  const primeiro: Linha[] = (await lotes.next()).value ?? [];

  // Strings em linha, não compartilhadas: a tabela de strings compartilhadas
  // fica INTEIRA em memória até o fim, que é justamente o que se quer evitar.
  // O texto repetido (o "o que fazer" de mil linhas iguais) quem encolhe é o
  // deflate do zip.
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: temporario,
    useStyles: true,
    useSharedStrings: false,
  });
  const ws = wb.addWorksheet("Conexos", { views: [{ state: "frozen", ySplit: 2 }] });
  // A largura sai das primeiras linhas: no streaming, as colunas são gravadas
  // antes da primeira linha.
  ws.columns = [
    { width: 60 },
    { width: 55 },
    { width: 14 },
    ...preparo.colunas.map((coluna) => {
      const maior = Math.max(
        (coluna.rotulo || coluna.id).length,
        ...primeiro.slice(0, 200).map((linha) => (linha.celulas[coluna.id] ?? "").length),
      );
      return { width: Math.min(Math.max(maior + 2, 10), 45) };
    }),
  ];

  // Linha 1: ids técnicos (oculta). As colunas extras ficam sem id: é o que
  // faz a importação ignorá-las.
  const meta = ws.addRow([
    ...Array(EXTRAS).fill(""),
    ...preparo.colunas.map((coluna) => coluna.id),
  ]);
  meta.hidden = true;
  meta.commit();
  const cab = ws.addRow([
    "O que está errado nesta linha",
    "O que fazer",
    "Linha na planilha original",
    ...preparo.colunas.map((coluna) => coluna.rotulo || coluna.id),
  ]);
  cab.height = 20;
  const corDoCabecalho = [VERMELHO, VERDE, CINZA];
  cab.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: BRANCO }, size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: i <= EXTRAS ? corDoCabecalho[i - 1] : AZUL },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });
  cab.commit();

  let total = 0;
  const escrever = (linha: Linha) => {
    const row = ws.addRow([
      numerados(linha.problemas),
      numerados(linha.fazer),
      linha.linha,
      ...preparo.colunas.map((coluna) => {
        const texto = linha.celulas[coluna.id];
        return texto == null || texto === "" ? null : valorDaCelula(coluna.tipo, coluna.id, texto);
      }),
    ]);
    const problema = row.getCell(1);
    problema.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERMELHO_CLARO } };
    problema.alignment = { wrapText: true, vertical: "top" };
    const fazer = row.getCell(2);
    fazer.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_CLARO } };
    fazer.alignment = { wrapText: true, vertical: "top" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "top" };

    const destacar = new Set(linha.destacar);
    preparo.colunas.forEach((coluna, i) => {
      const cell = row.getCell(EXTRAS + i + 1);
      cell.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
      cell.alignment = { vertical: "top" };
      if (coluna.tipo === "date") cell.numFmt = "dd/mm/yyyy";
      else if (coluna.tipo === "money" || coluna.tipo === "number" || coluna.tipo === "percent")
        cell.numFmt = "#,##0.00########";
      if (destacar.has(coluna.id)) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARELO } };
        cell.note = {
          texts: [{ font: { size: 8, name: "Calibri" }, text: numerados(linha.problemas) }],
          margins: { insetmode: "custom", inset: [0.05, 0.05, 0.05, 0.05] },
        };
      }
    });
    row.commit();
    total++;
  };
  for (const linha of primeiro) escrever(linha);
  for await (const lote of lotes) for (const linha of lote) escrever(linha);

  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: total + 2, column: EXTRAS + preparo.colunas.length },
  };
  ws.commit();

  // ── Resumo: a mesma lista da tela, numerada ──────────────────────────────
  const rs = wb.addWorksheet("Resumo", { views: [{ state: "frozen", ySplit: 1 }] });
  rs.columns = [10, 22, 34, 55, 60, 55, 10, 70].map((width) => ({ width }));
  const rcab = rs.addRow([
    "Item",
    "Tipo",
    "Do que se trata",
    "O que está errado",
    "O que acontece se importar assim",
    "O que fazer",
    "Linhas",
    "Valores encontrados",
  ]);
  rcab.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: BRANCO } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
  });
  rcab.commit();
  preparo.itens.forEach((it, i) => {
    const valores = (it.valores ?? [])
      .map((encontrado) => {
        const onde = encontrado.exemplos.length
          ? `linha${encontrado.exemplos.length > 1 ? "s" : ""} ${encontrado.exemplos.join(", ")}${encontrado.linhas > encontrado.exemplos.length ? " …" : ""}`
          : "";
        const partes = [
          encontrado.valor,
          `${encontrado.linhas.toLocaleString("pt-BR")} linha(s)`,
          onde,
          encontrado.nota,
        ].filter(Boolean);
        return partes.join(" · ");
      })
      .join("\n");
    const linhaExcel = rs.addRow([
      i + 1,
      GRAVIDADE_ROTULO[it.gravidade],
      it.assunto,
      it.titulo,
      it.consequencia,
      it.fazer,
      it.linhas,
      valores,
    ]);
    linhaExcel.alignment = { wrapText: true, vertical: "top" };
    linhaExcel.getCell(1).alignment = { horizontal: "center", vertical: "top" };
    linhaExcel.commit();
  });
  rs.commit();
  await wb.commit();

  await reordenarZip(temporario, destino);
  return { linhas: total, arquivo: preparo.arquivo };
}

/** Entradas que precisam vir ANTES das abas no zip — ver `export-xlsx.ts`. */
const CABECA_DO_ZIP = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/workbook.xml",
  "xl/_rels/workbook.xml.rels",
  "xl/styles.xml",
];

/**
 * Regrava o zip com `xl/workbook.xml` na frente das abas.
 *
 * O `WorkbookWriter` grava o workbook.xml por ÚLTIMO, como o ExcelJS em
 * memória, e o leitor em streaming da importação morre com isso ("Cannot read
 * properties of undefined (reading 'sheets')") — a planilha não poderia ser
 * corrigida e importada de novo. É a mesma reordenação de
 * `reordenarParaLeituraEmStreaming`, só que entrada por entrada em fluxo: a
 * aba de uma carga grande descomprimida não caberia num buffer.
 */
export async function reordenarZip(
  origem: string,
  destino: string,
  /**
   * Ajuste de texto em entradas do zip, pelo nome (1.2.2: a planilha de
   * correção da Conferência acerta a rolagem do cabeçalho congelado, que o
   * ExcelJS não grava). A entrada ajustada é lida inteira em memória; as
   * demais seguem em fluxo.
   */
  ajustar: Record<string, (xml: string) => string> = {},
): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(origem));
  const saida = new JSZip();
  const nomes = [
    ...CABECA_DO_ZIP.filter((entrada) => zip.file(entrada)),
    ...Object.keys(zip.files).filter(
      (entrada) => !zip.files[entrada].dir && !CABECA_DO_ZIP.includes(entrada),
    ),
  ];
  for (const nome of nomes)
    saida.file(
      nome,
      ajustar[nome]
        ? ajustar[nome](await zip.file(nome)!.async("string"))
        : zip.file(nome)!.nodeStream("nodebuffer"),
    );
  await pipeline(
    saida.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "DEFLATE" }),
    createWriteStream(destino),
  );
}
