/**
 * Leitura da planilha de carga NO SERVIDOR, em streaming, direto para a área de
 * staging no banco (`conexos_import*`).
 *
 * POR QUE: até aqui a planilha era lida no navegador com o modelo de objetos
 * completo do ExcelJS (`wb.xlsx.load`), que custa 25–29 KB por linha — 200 mil
 * linhas pedem ~5,9 GB e derrubam a aba, cujo teto é ~4 GB. Medido em
 * 2026-08-04:
 *
 *     linhas   modelo de objetos      streaming (aqui)
 *      25.000    10,2s / 0,70 GB       9,7s / 122 MB
 *     100.000    73,9s / 2,43 GB      36,0s / 159 MB
 *     200.000   334,2s / 5,86 GB      71,6s / 183 MB
 *
 * O pico do streaming é praticamente CONSTANTE porque nenhuma linha fica retida:
 * cada uma é convertida, acumulada num lote pequeno e despejada no banco por
 * bulk copy.
 *
 * O que vai para o staging é a linha CRUA (texto por id técnico de coluna). A
 * validação e o casamento contra os cadastros acontecem depois, em SQL, sobre a
 * tabela de staging.
 */
import ExcelJS from "exceljs";
import { bulkInsertRows, execute, type BulkColumn } from "@/db/client";
import { dedupKeyDeCelulas } from "./import-xlsx";

/**
 * Linhas acumuladas antes de cada bulk copy. É o botão que troca memória por
 * tempo: medido em 25k linhas, 5.000 → 32,5s / 217 MB, 20.000 → 25,1s / 257 MB,
 * 50.000 → 15,4s / 272 MB. Cada linha custa ~2,8 KB no lote, então 50k gasta
 * ~140 MB de pico — desprezível perto do teto e menos de um terço do tempo.
 */
const LOTE = Number(process.env.SG_IMPORT_LOTE || 50_000);

/** Colunas de `conexos_import_linhas`, na ordem posicional do bulk copy. */
const COLS_LINHA: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "linha", type: "int", nullable: false },
  { name: "conexo_id", type: "nvarchar" },
  { name: "produto", type: "nvarchar" },
  { name: "participante", type: "nvarchar" },
  { name: "origem_despesa", type: "nvarchar" },
  { name: "funcao", type: "nvarchar" },
  { name: "empresa_contratada", type: "nvarchar" },
  { name: "participante_chave", type: "nvarchar" },
  { name: "empresa_chave", type: "nvarchar" },
  { name: "celulas", type: "nvarcharmax", nullable: false },
];

/**
 * Converte o valor de uma célula para texto. Espelha `cellToString` de
 * `import-xlsx.ts` — o staging precisa guardar exatamente o mesmo texto que a
 * leitura no navegador produzia, senão a interpretação de datas e decimais muda.
 */
function celulaParaTexto(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return String(o.result ?? "");
    if ("richText" in o)
      return ((o.richText as Array<{ text: string }>) ?? []).map((r) => r.text).join("");
    if ("text" in o) return String(o.text ?? "");
    if ("error" in o) return "";
    return "";
  }
  return String(v);
}

/**
 * Os dois grupos de colunas de pessoa. A coluna do NOME é o que amarra o grupo:
 * é por ela que a pessoa é encontrada ou criada, e os sufixos (Cnpj, Cpf,
 * CodigoSap…) só existem pendurados nela.
 */
const GRUPOS_PESSOA = [
  { nome: "participante", rotulo: "Participante" },
  // "Contratada" — a parte do contrato. Já foi "Empresa contratada", uma
  // segunda coluna para a mesma empresa; ver `UNIFICADAS_ANTIGAS`.
  { nome: "contratada", rotulo: "Contratada" },
] as const;

/**
 * Avisa quando a planilha traz documentos de uma pessoa SEM a coluna do nome
 * dela.
 *
 * Esse arquivo é montado à mão com frequência, e o grupo órfão passava batido:
 * "CNPJ (Empresa contratada)" preenchido, coluna "Empresa contratada" ausente,
 * e o CNPJ era descartado sem uma linha de aviso. O usuário só descobria
 * conferindo o cadastro depois — que foi exatamente como isto apareceu.
 */
async function avisarPessoaSemNome(importId: string, campos: string[]) {
  const presentes = new Set(campos.filter(Boolean));
  for (const g of GRUPOS_PESSOA) {
    if (presentes.has(g.nome)) continue;
    const orfas = campos.filter((c) => c && c !== g.nome && c.startsWith(g.nome));
    if (!orfas.length) continue;
    await execute(
      `insert into conexos_import_pendencias (import_id, linha, coluna, campo, mensagem)
       values (@p0, 2, null, @p1, @p2)`,
      [
        importId,
        g.nome,
        `A planilha tem ${orfas.length} coluna(s) de "${g.rotulo}" ` +
          `(${orfas.join(", ")}) mas NÃO tem a coluna "${g.rotulo}" com o nome. ` +
          `Sem o nome não há a quem vincular esses dados, e eles serão ignorados. ` +
          `Inclua a coluna "${g.rotulo}" na planilha.`,
      ],
    );
  }
}

export interface ResultadoLeitura {
  totalLinhas: number;
  /** Ids técnicos encontrados na linha 2 (metadados do exportador). */
  campos: string[];
  /** Erro estrutural que impede seguir (arquivo fora do formato). */
  erro?: string;
}

/**
 * Lê a planilha em `caminho` e grava as linhas de dados em
 * `conexos_import_linhas` sob `importId`. Não valida regra de negócio — só
 * estrutura do arquivo. Devolve o total de linhas de dados encontradas.
 */
export async function lerPlanilhaParaStaging(
  caminho: string,
  importId: string,
): Promise<ResultadoLeitura> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(caminho, {
    entries: "emit",
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "ignore",
    worksheets: "emit",
  });

  let campos: string[] = [];
  let idxDe: Map<string, number> = new Map();
  let totalLinhas = 0;
  let lote: unknown[][] = [];

  const despejar = async () => {
    if (!lote.length) return;
    await bulkInsertRows("conexos_import_linhas", COLS_LINHA, lote);
    lote = [];
  };

  for await (const ws of reader) {
    for await (const row of ws) {
      const valores = row.values as unknown[]; // array 1-based
      const n = row.number;

      // Linha 1 = rótulos visíveis. Ignorada: o que importa são os ids técnicos.
      if (n === 1) continue;

      // Linha 2 = ids técnicos emitidos pelo exportador.
      if (n === 2) {
        campos = [];
        for (let i = 1; i < valores.length; i++) campos[i - 1] = celulaParaTexto(valores[i]).trim();
        idxDe = new Map(campos.map((f, i) => [f, i] as const));
        await avisarPessoaSemNome(importId, campos);
        if (!idxDe.has("id")) {
          return {
            totalLinhas: 0,
            campos,
            erro:
              'Coluna "id" não encontrada na linha de metadados. ' +
              'Use "Exportar XLS" para gerar o arquivo de importação.',
          };
        }
        continue;
      }

      // Linhas 3+ = dados.
      const celulas: Record<string, string> = {};
      let vazia = true;
      for (let i = 1; i < valores.length; i++) {
        const campo = campos[i - 1];
        if (!campo) continue; // coluna sem id técnico → ignorada
        const texto = celulaParaTexto(valores[i]).trim();
        if (!texto) continue;
        celulas[campo] = texto;
        vazia = false;
      }
      if (vazia) continue;

      totalLinhas++;

      const participante = celulas.participante ?? "";
      // As colunas físicas do staging seguem chamando `empresa_*` — renomeá-las
      // exigiria migração sem ganho nenhum. O que mudou é a COLUNA DA PLANILHA
      // que as alimenta: era "Empresa contratada", agora é "Contratada".
      const empresa = celulas.contratada ?? "";
      lote.push([
        importId,
        n,
        celulas.id || null,
        celulas.produto || null,
        participante || null,
        // A coluna "Origem" é a origemDespesa; `origemLabel` é o id legado.
        celulas.origemDespesa || celulas.origemLabel || null,
        celulas.funcao || null,
        empresa || null,
        participante ? dedupKeyDeCelulas(celulas, "participante", participante) : null,
        empresa ? dedupKeyDeCelulas(celulas, "contratada", empresa) : null,
        JSON.stringify(celulas),
      ]);

      if (lote.length >= LOTE) await despejar();
    }
    break; // só a primeira aba
  }

  await despejar();

  if (!campos.length) {
    return { totalLinhas: 0, campos: [], erro: "Arquivo sem dados ou fora do formato esperado." };
  }

  await execute(`update conexos_import set total_linhas = @p1 where id = @p0`, [
    importId,
    totalLinhas,
  ]);

  return { totalLinhas, campos };
}
