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
import { bulkInsertRows, execute, type BulkColumn } from "@/db/client";
import { dedupKeyDeCelulas } from "./import-xlsx";
import { abrirLeitorXlsx } from "./leitor-xlsx";
import { FASE_LEITURA } from "./etapas-importacao";
import { casasDoCampo } from "@/lib/decimal";
import {
  numeroDaPlanilhaParaTexto,
  parseNumberBR,
  temMaisCasasQueOLimite,
  textoTemMaisCasasQueOLimite,
} from "./import";

/**
 * Linhas acumuladas antes de cada bulk copy. É o botão que troca memória por
 * tempo: medido em 25k linhas, 5.000 → 32,5s / 217 MB, 20.000 → 25,1s / 257 MB,
 * 50.000 → 15,4s / 272 MB. Cada linha custa ~2,8 KB no lote, então 50k gasta
 * ~140 MB de pico — desprezível perto do teto e menos de um terço do tempo.
 */
const LOTE = Number(process.env.SG_IMPORT_LOTE || 50_000);

/** De quantas em quantas linhas lidas o andamento da leitura é gravado. */
const LEITURA_AVISO = 5_000;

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
 * `casas` é o que o banco guarda para a coluna (`casasDoCampo`): 16 na Taxa de
 * Conversão, 10 nas demais.
 */
function celulaParaTexto(valor: unknown, casas?: number): string {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "number") return numeroDaPlanilhaParaTexto(valor, casas);
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;
    if ("result" in objeto)
      return typeof objeto.result === "number"
        ? numeroDaPlanilhaParaTexto(objeto.result, casas)
        : String(objeto.result ?? "");
    if ("richText" in objeto)
      return ((objeto.richText as Array<{ text: string }>) ?? [])
        .map((trecho) => trecho.text)
        .join("");
    if ("text" in objeto) return String(objeto.text ?? "");
    if ("error" in objeto) return "";
    return "";
  }
  return String(valor);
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

/** O número por trás da célula, quando ela é numérica (valor ou fórmula). */
function numeroDaCelula(valor: unknown): number | null {
  if (typeof valor === "number") return valor;
  if (valor && typeof valor === "object" && "result" in valor) {
    const resultado = (valor as { result?: unknown }).result;
    return typeof resultado === "number" ? resultado : null;
  }
  return null;
}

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
  for (const grupo of GRUPOS_PESSOA) {
    if (presentes.has(grupo.nome)) continue;
    const orfas = campos.filter(
      (campo) => campo && campo !== grupo.nome && campo.startsWith(grupo.nome),
    );
    if (!orfas.length) continue;
    await execute(
      `insert into conexos_import_pendencias (import_id, linha, coluna, campo, mensagem)
       values (@p0, 2, null, @p1, @p2)`,
      [
        importId,
        grupo.nome,
        `A planilha tem ${orfas.length} coluna(s) de "${grupo.rotulo}" ` +
          `(${orfas.join(", ")}) mas NÃO tem a coluna "${grupo.rotulo}" com o nome. ` +
          `Sem o nome não há a quem vincular esses dados, e eles serão ignorados. ` +
          `Inclua a coluna "${grupo.rotulo}" na planilha.`,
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
  // Com teto do que se descompacta (1.4.31): ver `leitor-xlsx.ts`.
  const reader = abrirLeitorXlsx(caminho, {
    entries: "emit",
    sharedStrings: "cache",
    hyperlinks: "ignore",
    styles: "ignore",
    worksheets: "emit",
  });

  let campos: string[] = [];
  /** Os rótulos visíveis (a outra das duas linhas) — para os avisos. */
  let rotulos: string[] = [];
  /** Guardada até a linha 2, quando se decide qual das duas tem os ids. */
  let primeiraLinha: string[] = [];
  let idxDe: Map<string, number> = new Map();
  let totalLinhas = 0;
  let lote: unknown[][] = [];
  // Células com mais casas do que o sistema guarda. Viram aviso na conferência
  // (ver `import-preflight.ts`), com a primeira como exemplo.
  let arredondadas = 0;
  let exemploArredondada: string | null = null;

  const despejar = async () => {
    if (!lote.length) return;
    await bulkInsertRows("conexos_import_linhas", COLS_LINHA, lote);
    lote = [];
  };

  for await (const ws of reader) {
    for await (const row of ws) {
      const valores = row.values as unknown[]; // array 1-based
      const numeroDaLinha = row.number;

      // ── LINHAS 1 E 2: uma tem os rótulos, a outra os ids técnicos ─────────
      //
      // Qual é qual depende da versão que gerou o arquivo. Até a 1.1.0 os ids
      // vinham na linha 2; a partir da 1.1.1 vêm na 1, para ficarem FORA do
      // intervalo do filtro do Excel (ver `export-xlsx.ts`). O importador não
      // escolhe: ele PROCURA, e aceita as duas.
      //
      // Isso não é gentileza — é o que impede que toda planilha já exportada e
      // guardada pelo cliente passasse a ser recusada com "coluna id não
      // encontrada" no dia da atualização.
      //
      // O critério é a própria âncora que o importador sempre exigiu: a linha
      // de metadados é a que contém uma célula `id`. Um rótulo visível nunca é
      // exatamente "id" — na planilha ele sai como "ID", e a comparação abaixo
      // é sensível a maiúsculas de propósito, porque `celulas` é indexado pelos
      // ids técnicos, que são minúsculos.
      if (numeroDaLinha === 1) {
        primeiraLinha = [];
        for (let i = 1; i < valores.length; i++)
          primeiraLinha[i - 1] = celulaParaTexto(valores[i]).trim();
        continue;
      }

      if (numeroDaLinha === 2) {
        const segundaLinha: string[] = [];
        for (let i = 1; i < valores.length; i++)
          segundaLinha[i - 1] = celulaParaTexto(valores[i]).trim();

        campos = primeiraLinha.includes("id") ? primeiraLinha : segundaLinha;
        rotulos = campos === primeiraLinha ? segundaLinha : primeiraLinha;
        idxDe = new Map(campos.map((campo, i) => [campo, i] as const));
        await avisarPessoaSemNome(importId, campos);
        if (!idxDe.has("id")) {
          return {
            totalLinhas: 0,
            campos,
            erro:
              'Coluna "id" não encontrada nas duas primeiras linhas. ' +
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
        const casas = casasDoCampo(campo);
        const texto = celulaParaTexto(valores[i], casas).trim();
        if (!texto) continue;
        const numero = numeroDaCelula(valores[i]);
        if (
          numero !== null
            ? temMaisCasasQueOLimite(numero, casas)
            : textoTemMaisCasasQueOLimite(texto, casas)
        ) {
          arredondadas++;
          exemploArredondada ??=
            numero !== null
              ? `linha ${numeroDaLinha}, coluna "${rotulos[i - 1] || campo}": ` +
                `${String(numero).replace(".", ",")} vira ${texto}`
              : `linha ${numeroDaLinha}, coluna "${rotulos[i - 1] || campo}": ${texto} vira ` +
                String(parseNumberBR(texto, casas)).replace(".", ",");
        }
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
        numeroDaLinha,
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
      // Quantas linhas já foram lidas, para o cartão de importação (1.1.15):
      // a leitura de uma planilha grande leva minutos, e até aqui a tela só
      // dizia "enviando". Uma gravação a cada 5 mil linhas não pesa.
      if (totalLinhas % LEITURA_AVISO === 0)
        await execute(`update conexos_import set andamento = @p1 where id = @p0`, [
          importId,
          JSON.stringify({ fase: FASE_LEITURA, feitas: totalLinhas }),
        ]);
    }
    break; // só a primeira aba
  }

  await despejar();

  if (!campos.length) {
    return { totalLinhas: 0, campos: [], erro: "Arquivo sem dados ou fora do formato esperado." };
  }

  // O layout do arquivo, para a planilha de inconsistências sair igual a ele
  // (migração 020). Coluna sem id técnico é guardada também: ela é ignorada na
  // leitura, mas faz parte da planilha que o usuário conhece.
  const colunas = campos.map((id, i) => ({ id, rotulo: rotulos[i] ?? "" }));
  await execute(
    `update conexos_import
        set total_linhas = @p1, casas_arredondadas = @p2, casas_arredondadas_exemplo = @p3,
            colunas = @p4
      where id = @p0`,
    [
      importId,
      totalLinhas,
      arredondadas,
      exemploArredondada?.slice(0, 400) ?? null,
      JSON.stringify(colunas),
    ],
  );

  return { totalLinhas, campos };
}
