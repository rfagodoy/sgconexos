/**
 * Confere os TRÊS destinos de uma linha na importação, contra o banco:
 *
 *   id em branco ................ inclusão com id da sequence
 *   id preenchido e inexistente . inclusão PRESERVANDO o id informado
 *   id preenchido e existente ... atualização
 *
 *   npx tsx --env-file=.env scripts/verificar-id-informado.ts
 *
 * O terceiro caso era recusado ("ID não existe e não será aplicado") e é o que
 * a carga histórica precisa: o gabarito traz a numeração do sistema legado.
 *
 * Confere também as duas consequências que a mudança arrasta:
 *   • a SEQUENCE é empurrada para além do maior id informado — sem isso a
 *     próxima inclusão automática caminha para cima de um id já ocupado;
 *   • a linha recém-INCLUÍDA não é reprocessada pela fase de atualização, que
 *     gravaria rastro de alteração e sujaria o desfazer.
 *
 * Cria dados com o prefixo ZZTEST- e os remove no fim.
 */
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, query, queryOne, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos } from "../src/lib/conexos/import-conexos";
import { aplicarAtualizacoes } from "../src/lib/conexos/import-atualizacao";
import {
  buildConexosWorkbook,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";

const IMPORT_ID = "ZZTEST-idinf";
const PREFIXO = "ZZTEST-idinf";
const ARQUIVO = join(tmpdir(), "zztest-id-informado.xlsx");

/**
 * Faixa alta e reservada ao teste.
 *
 * ⚠️ NUNCA usar aqui um id que possa existir de verdade. A primeira versão deste
 * script usou 47186 e 187593 — números tirados do gabarito real — e a limpeza do
 * teste apagou da base os conexos que o usuário tinha acabado de importar.
 * Esparsos continuam sendo, que é o que o teste precisa exercitar; só que agora
 * num intervalo onde dado de produção não chega.
 */
const ID_NOVO_A = "990000017";
const ID_NOVO_B = "990004321";
const ID_EXISTENTE = "990009999";
const ID_NAO_NUMERICO = "ABC-123";

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

const COLUNAS: ExportCol[] = [
  ["id", "ID"],
  ["produto", "Obra"],
  ["tipoObra", "Tipo de obra"],
  ["participante", "Participante"],
  ["funcao", "Função"],
  ["origemDespesa", "Origem da Despesa"],
  ["papel", "Papel"],
].map(([id, header]) => ({ id, header, getValue: () => "", type: "text", editable: true }));

/**
 * Monta a planilha pelo MESMO caminho do app (`buildConexosWorkbook`), e não à
 * mão.
 *
 * Não é preciosismo: o leitor em streaming do ExcelJS tem um curto-circuito em
 * `_parseWorksheet` — se o rel da aba casa mas `workbook.xml` ainda não foi
 * lido (ele vem por último no zip), o parser toca em `this.model.sheets` com
 * `this.model` indefinido e quebra. Os arquivos do exportador não disparam
 * isso; um workbook cru monta o rel de um jeito que dispara.
 */
async function montarPlanilha(linhas: string[][]) {
  const wb = await buildConexosWorkbook([], COLUNAS, "modelo");
  const ws = wb.getWorksheet("Conexos")!;
  linhas.forEach((valores, i) => {
    const linhaPlanilha = ws.getRow(3 + i);
    valores.forEach((valor, coluna) => {
      if (valor !== "") linhaPlanilha.getCell(coluna + 1).value = valor;
    });
    linhaPlanilha.commit();
  });
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb)));
}

async function limpar() {
  // Os conexos criados pela carga recebem id da SEQUENCE, não o prefixo — o que
  // os identifica é o produto (ou a pessoa) de teste que eles apontam. Apagar só
  // por id deixaria órfãos e o delete das pessoas bateria na chave estrangeira.
  await execute(
    `delete from conexos
      where produto_id like '${PREFIXO}%'
         or pessoa_id in (select id from pessoas where nome like '${PREFIXO}%')
         or empresa_contratada_id in (select id from pessoas where nome like '${PREFIXO}%')
         or id in (@p0, @p1, @p2)`,
    [ID_NOVO_A, ID_NOVO_B, ID_EXISTENTE],
  );
  await execute(`delete from elenco_items where produto_id like '${PREFIXO}%'`);
  await execute(
    `delete from elenco_items where pessoa_id in (select id from pessoas where nome like '${PREFIXO}%')`,
  );
  await execute(`delete from licenciamentos where produto_id like '${PREFIXO}%'`);
  await execute(`delete from reexibicoes where produto_id like '${PREFIXO}%'`);
  // Produto criado PELA carga nasce com id gerado; o que o identifica é o
  // título, que leva o prefixo do teste.
  await execute(`delete from produtos where id like '${PREFIXO}%' or titulo like '${PREFIXO}%'`);
  await execute(`delete from pessoas where nome like '${PREFIXO}%'`);
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_mapa",
    "conexos_import_pendencias",
    "conexos_import_alteracoes",
  ]) {
    await execute(`delete from ${tabela} where import_id = @p0`, [IMPORT_ID]);
  }
  await execute(`delete from conexos_import where id = @p0`, [IMPORT_ID]);
}

async function aplicar() {
  await aplicarLookups(IMPORT_ID);
  await aplicarPessoas(IMPORT_ID);
  await aplicarContratos(IMPORT_ID);
  await aplicarProdutos(IMPORT_ID);
  const conexos = await aplicarConexos(IMPORT_ID);
  const atualizacao = await aplicarAtualizacoes(IMPORT_ID);
  return { conexos, atualizacao };
}

async function main() {
  await limpar();

  // Um conexo que JÁ existe, para exercitar o caminho da atualização. Nasce com
  // um produto próprio para não depender de nada da base.
  await execute(
    `insert into produtos (id, titulo, numero_capitulos, data_inicio_gravacao,
       data_fim_gravacao, data_inicio_exibicao, data_fim_exibicao)
     values (@p0, @p1, 10, '2020-01-01', '2020-02-01', '2020-03-01', '2020-04-01')`,
    [`${PREFIXO}-prod`, `${PREFIXO} Obra Existente`],
  );
  await execute(
    `insert into conexos (id, produto_id, origem, papel) values (@p0, @p1, 'VENDA', @p2)`,
    [ID_EXISTENTE, `${PREFIXO}-prod`, "papel ANTES"],
  );

  await execute(`alter sequence conexos_id_seq restart with 1`);

  await montarPlanilha([
    // id, obra, tipo, participante, função, origem, papel
    ["", `${PREFIXO} Obra Nova`, "Novela", `${PREFIXO} Fulano`, "Roteirista", "Venda", "sem id"],
    [
      ID_NOVO_A,
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Beltrano`,
      "Roteirista",
      "Venda",
      "id novo A",
    ],
    [
      ID_NOVO_B,
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Cicrano`,
      "Roteirista",
      "Reexibição",
      "id novo B",
    ],
    [
      ID_EXISTENTE,
      `${PREFIXO} Obra Existente`,
      "Novela",
      `${PREFIXO} Fulano`,
      "Roteirista",
      "Venda",
      "papel DEPOIS",
    ],
    [
      ID_NAO_NUMERICO,
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Zezinho`,
      "Roteirista",
      "Venda",
      "id inválido",
    ],
    [
      ID_NOVO_A,
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Duplicado`,
      "Roteirista",
      "Venda",
      "id repetido",
    ],
  ]);

  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_ID]);
  const leitura = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_ID);
  if (leitura.erro) throw new Error(`leitura falhou: ${leitura.erro}`);

  const { conexos, atualizacao } = await aplicar();

  // ── 1. Os três destinos ────────────────────────────────────────────────────
  const existe = async (id: string) =>
    Number(
      (await queryOne<{ n: number }>(`select count(*) as n from conexos where id = @p0`, [id]))
        ?.n ?? 0,
    ) > 0;

  diga(await existe(ID_NOVO_A), `ID ${ID_NOVO_A}, inexistente, foi INCLUÍDO com esse id`);
  diga(await existe(ID_NOVO_B), `ID ${ID_NOVO_B}, inexistente, foi INCLUÍDO com esse id`);

  // O produto criado pela carga recebe id gerado, não o prefixo — o que
  // identifica a linha aqui é o papel que ela trouxe.
  const semId = await query<{ id: string }>(`select id from conexos where papel = 'sem id'`);
  diga(
    semId.length === 1 &&
      /^\d+$/.test(semId[0].id) &&
      ![ID_NOVO_A, ID_NOVO_B, ID_EXISTENTE].includes(semId[0].id),
    // Não se exige um id BAIXO: este teste planta o ID_EXISTENTE na tabela, e a
    // importação empurra a sequence para além do maior id já ocupado ANTES de
    // reservar (ver `garantirSequenceAdiante` em import-conexos.ts). O id da
    // linha sem id sai, portanto, acima dos informados — e é isso que evita
    // colisão. O que se exige é que tenha vindo da sequence, e não da planilha.
    "linha sem id recebeu id da sequence",
    JSON.stringify(semId),
  );

  const atualizado = await queryOne<{ papel: string }>(`select papel from conexos where id = @p0`, [
    ID_EXISTENTE,
  ]);
  diga(
    atualizado?.papel === "papel DEPOIS",
    `ID ${ID_EXISTENTE}, existente, foi ATUALIZADO`,
    String(atualizado?.papel),
  );

  // ── 2. Recusas ─────────────────────────────────────────────────────────────
  const pend = await query<{ linha: number; mensagem: string }>(
    `select linha, mensagem from conexos_import_pendencias
      where import_id = @p0 and campo = 'id' order by linha`,
    [IMPORT_ID],
  );
  diga(
    pend.some((pendencia) => pendencia.mensagem.includes("não é numérico")),
    "ID não numérico foi recusado com motivo",
    JSON.stringify(pend),
  );
  diga(
    pend.some((pendencia) => pendencia.mensagem.includes("mais de uma linha")),
    "ID repetido na planilha foi recusado com motivo",
    JSON.stringify(pend),
  );
  diga(!(await existe(ID_NAO_NUMERICO)), "o ID não numérico não entrou no banco");

  // ── 3. Sequence empurrada ──────────────────────────────────────────────────
  const seq = await queryOne<{ atual: number | string }>(
    `select convert(bigint, current_value) as atual from sys.sequences where name = 'conexos_id_seq'`,
  );
  diga(
    Number(seq?.atual ?? 0) > Number(ID_NOVO_B),
    `sequence empurrada para além de ${ID_NOVO_B} (está em ${seq?.atual})`,
  );

  // ── 4. Inclusão com id não vira atualização ────────────────────────────────
  const rastro = await query<{ registro_id: string }>(
    `select distinct registro_id from conexos_import_alteracoes where import_id = @p0`,
    [IMPORT_ID],
  );
  diga(
    !rastro.some(
      (alteracao) => alteracao.registro_id === ID_NOVO_A || alteracao.registro_id === ID_NOVO_B,
    ),
    "conexo recém-incluído NÃO gerou rastro de alteração",
    JSON.stringify(rastro.map((alteracao) => alteracao.registro_id)),
  );
  diga(
    atualizacao.linhas === 1,
    "só a linha do id existente contou como atualização",
    `${atualizacao.linhas} linha(s)`,
  );
  diga(conexos.criados === 3, "três inclusões (1 sem id + 2 com id)", `${conexos.criados}`);
}

try {
  await main();
} finally {
  await limpar();
  try {
    unlinkSync(ARQUIVO);
  } catch {
    /* pode não ter chegado a existir */
  }
  // Devolve a numeração ao lugar CERTO (último ID + 1), e não ao 1: deixá-la
  // no 1 fazia a próxima inclusão da base de teste pegar o número 1, e o
  // `verificar-desfazer-linhas-e2e` seguinte falhava sem defeito nenhum.
  const { alinharSequenceDeConexos } = await import("../src/lib/conexos/sequencia-ids");
  await alinharSequenceDeConexos().catch(() => {});
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
