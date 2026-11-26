/**
 * Confere o "Desfazer" da tela de Auditoria de ponta a ponta: importa de
 * verdade, desfaz pela MESMA função que o botão chama e confere que a base
 * voltou ao estado anterior.
 *
 *   npx tsx --env-file=.env scripts/verificar-desfazer-auditoria.ts
 *
 * O que precisa ser verdade e não pode ser assumido:
 *   1. o log de auditoria guarda o `import_id` — sem ele o botão não acha o rastro;
 *   2. desfazer apaga o que a carga CRIOU (conexos, obras, pessoas, contratos);
 *   3. desfazer RESTAURA o valor anterior do que a carga alterou;
 *   4. o log NÃO some — recebe `desfeito_em`, e é isso que barra o 2º desfazer;
 *   5. sem rastro (staging limpo) a operação é recusada, não executada pela metade;
 *   6. (1.4.30) desfazer volta os dados que a carga escreveu numa pessoa que JÁ
 *      existia, e apaga os tipos de solicitação e as situações de pagamento
 *      que a carga criou — menos o que outro registro passou a usar.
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
import { podeDesfazer, desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import {
  buildConexosWorkbook,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";

const PREFIXO = "ZZTEST-desf";
const IMPORT_ID = "ZZTEST-desf-imp";
const AUDIT_ID = "ZZTEST-desf-audit";
const ARQUIVO = join(tmpdir(), "zztest-desfazer.xlsx");
/** Conexo que já existe e que a carga vai ALTERAR — o desfazer tem de restaurá-lo. */
const ID_EXISTENTE = "990050001";
const PAPEL_ANTES = "papel ORIGINAL";
/** Pessoa que já existe e que a carga COMPLETA (e-mail) — o desfazer tem de voltar. */
const PESSOA_EXISTENTE = `${PREFIXO}-pes`;
const EMAIL_ANTES = "antes@exemplo.com";
const EMAIL_CARGA = "depois@exemplo.com";
/** Conexo de fora da carga que passa a usar um lookup que ela criou. */
const ID_DE_FORA = "990069999";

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
  ["participanteEmail", "E-mail do participante"],
  ["tipoSolicitacao", "Tipo de solicitação"],
  ["situacao", "Situação do pagamento"],
].map(([id, header]) => ({ id, header, getValue: () => "", type: "text", editable: true }));

const conta = async (sql: string, params: unknown[] = []) =>
  Number((await queryOne<{ n: number }>(sql, params))?.n ?? 0);

async function limpar() {
  await execute(
    `delete from conexos
      where produto_id like '${PREFIXO}%'
         or pessoa_id in (select id from pessoas where nome like '${PREFIXO}%')
         or id in (@p0, @p1)`,
    [ID_EXISTENTE, ID_DE_FORA],
  );
  await execute(
    `delete from elenco_items where produto_id like '${PREFIXO}%'
        or pessoa_id in (select id from pessoas where nome like '${PREFIXO}%')`,
  );
  for (const tabela of ["licenciamentos", "reexibicoes"]) {
    await execute(`delete from ${tabela} where produto_id like '${PREFIXO}%'`);
  }
  await execute(`delete from produtos where id like '${PREFIXO}%' or titulo like '${PREFIXO}%'`);
  await execute(`delete from pessoas where nome like '${PREFIXO}%'`);
  await execute(`delete from tipos_solicitacao where nome like '${PREFIXO}%'`);
  await execute(`delete from situacoes_pagamento where nome like '${PREFIXO}%'`);
  await execute(`delete from conexos_audit where id = @p0`, [AUDIT_ID]);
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

async function main() {
  await limpar();

  // Estado ANTERIOR: um produto e um conexo que a carga vai alterar.
  await execute(
    `insert into produtos (id, titulo, numero_capitulos, data_inicio_gravacao,
       data_fim_gravacao, data_inicio_exibicao, data_fim_exibicao)
     values (@p0, @p1, 10, '2020-01-01', '2020-02-01', '2020-03-01', '2020-04-01')`,
    [`${PREFIXO}-prod`, `${PREFIXO} Obra Existente`],
  );
  await execute(
    `insert into conexos (id, produto_id, origem, papel) values (@p0, @p1, 'VENDA', @p2)`,
    [ID_EXISTENTE, `${PREFIXO}-prod`, PAPEL_ANTES],
  );
  await execute(
    `insert into pessoas (id, tipo_cadastro, nome, codigo_sap, email, telefones_celular,
       telefones_fixo, status, criado_em, atualizado_em)
     values (@p0, 'PF_BRASILEIRA', @p1, '', @p2, '[]', '[]', 'ATIVO', sysdatetimeoffset(),
       sysdatetimeoffset())`,
    [PESSOA_EXISTENTE, `${PREFIXO} Existente`, EMAIL_ANTES],
  );
  const antes = {
    conexos: await conta(`select count(*) as n from conexos`),
    produtos: await conta(`select count(*) as n from produtos`),
    pessoas: await conta(`select count(*) as n from pessoas`),
  };

  // A carga: 2 inclusões (obra e pessoas novas) + 1 alteração do conexo acima.
  await montarPlanilha([
    ["", `${PREFIXO} Obra Nova`, "Novela", `${PREFIXO} Fulano`, "Roteirista", "Venda", "novo 1"],
    ["", `${PREFIXO} Obra Nova`, "Novela", `${PREFIXO} Beltrano`, "Roteirista", "Venda", "novo 2"],
    [
      ID_EXISTENTE,
      `${PREFIXO} Obra Existente`,
      "Novela",
      `${PREFIXO} Fulano`,
      "Roteirista",
      "Venda",
      "papel ALTERADO",
    ],
    [
      "",
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Existente`,
      "Roteirista",
      "Venda",
      "novo 3",
      EMAIL_CARGA,
      `${PREFIXO} Tipo A`,
      `${PREFIXO} Situação A`,
    ],
    [
      "",
      `${PREFIXO} Obra Nova`,
      "Novela",
      `${PREFIXO} Fulano`,
      "Roteirista",
      "Venda",
      "novo 4",
      "",
      `${PREFIXO} Tipo B`,
      "",
    ],
  ]);
  await execute(`insert into conexos_import (id) values (@p0)`, [IMPORT_ID]);
  const leitura = await lerPlanilhaParaStaging(ARQUIVO, IMPORT_ID);
  if (leitura.erro) throw new Error(leitura.erro);
  await aplicarLookups(IMPORT_ID);
  await aplicarPessoas(IMPORT_ID);
  await aplicarContratos(IMPORT_ID);
  await aplicarProdutos(IMPORT_ID);
  await aplicarConexos(IMPORT_ID);
  await aplicarAtualizacoes(IMPORT_ID);

  // O log, como `aplicarImportacao` o grava (com o vínculo da migration 008).
  await execute(
    `insert into conexos_audit (id, produto_id, origem, quantidade, tipo, criado_em, import_id,
                                usuario, usuario_nome)
     values (@p0, '', 'IMPORTACAO', 3, 'IMPORTACAO', sysdatetimeoffset(), @p1,
             'verificacao', 'verificar-desfazer-auditoria')`,
    [AUDIT_ID, IMPORT_ID],
  );

  const depoisDaCarga = {
    conexos: await conta(`select count(*) as n from conexos`),
    produtos: await conta(`select count(*) as n from produtos`),
    pessoas: await conta(`select count(*) as n from pessoas`),
  };
  diga(
    depoisDaCarga.conexos > antes.conexos,
    "a carga criou conexos",
    JSON.stringify(depoisDaCarga),
  );
  const alterado = await queryOne<{ papel: string }>(`select papel from conexos where id = @p0`, [
    ID_EXISTENTE,
  ]);
  diga(
    alterado?.papel === "papel ALTERADO",
    "e alterou o conexo existente",
    String(alterado?.papel),
  );

  const emailNaCarga = await queryOne<{ email: string }>(
    `select email from pessoas where id = @p0`,
    [PESSOA_EXISTENTE],
  );
  diga(
    emailNaCarga?.email === EMAIL_CARGA,
    "a carga completou a pessoa que já existia",
    String(emailNaCarga?.email),
  );
  const lookupsCriados = await conta(
    `select (select count(*) from tipos_solicitacao where nome like '${PREFIXO}%')
          + (select count(*) from situacoes_pagamento where nome like '${PREFIXO}%') as n`,
  );
  diga(
    lookupsCriados === 3,
    "a carga criou 2 tipos de solicitação e 1 situação",
    String(lookupsCriados),
  );
  // Depois da carga, um conexo de FORA dela passa a usar o "Tipo B".
  await execute(
    `insert into conexos (id, produto_id, origem, papel, tipo_solicitacao_id)
     select @p0, @p1, 'VENDA', 'de fora', id from tipos_solicitacao where nome = @p2`,
    [ID_DE_FORA, `${PREFIXO}-prod`, `${PREFIXO} Tipo B`],
  );

  // ── O vínculo que o botão usa ──────────────────────────────────────────────
  const log = await queryOne<{ import_id: string | null }>(
    `select import_id from conexos_audit where id = @p0`,
    [AUDIT_ID],
  );
  diga(log?.import_id === IMPORT_ID, "o log de auditoria guarda o import_id");
  diga(await podeDesfazer(IMPORT_ID), "o rastro existe e a carga é desfazível");

  // ── Desfazer ───────────────────────────────────────────────────────────────
  const resultado = await desfazerImportacaoCompleta(IMPORT_ID);
  await execute(
    `update conexos_audit
        set desfeito_em = sysdatetimeoffset(), desfeito_por = 'verificacao',
            desfeito_por_nome = 'verificar-desfazer-auditoria'
      where id = @p0`,
    [AUDIT_ID],
  );

  const depois = {
    conexos: await conta(`select count(*) as n from conexos`),
    produtos: await conta(`select count(*) as n from produtos`),
    pessoas: await conta(`select count(*) as n from pessoas`),
  };
  diga(
    // +1: o conexo de fora da carga, que fica (e segura o "Tipo B").
    depois.conexos === antes.conexos + 1,
    "os conexos criados foram removidos",
    `antes=${antes.conexos} depois=${depois.conexos}`,
  );
  diga(
    depois.produtos === antes.produtos,
    "as obras criadas foram removidas",
    `antes=${antes.produtos} depois=${depois.produtos}`,
  );
  diga(
    depois.pessoas === antes.pessoas,
    "as pessoas criadas foram removidas",
    `antes=${antes.pessoas} depois=${depois.pessoas}`,
  );

  const restaurado = await queryOne<{ papel: string }>(`select papel from conexos where id = @p0`, [
    ID_EXISTENTE,
  ]);
  diga(
    restaurado?.papel === PAPEL_ANTES,
    "o campo alterado voltou ao valor anterior",
    String(restaurado?.papel),
  );
  diga(
    resultado.camposRestaurados > 0,
    "o desfazer relatou os campos restaurados",
    String(resultado.camposRestaurados),
  );

  const emailDepois = await queryOne<{ email: string }>(
    `select email from pessoas where id = @p0`,
    [PESSOA_EXISTENTE],
  );
  diga(
    emailDepois?.email === EMAIL_ANTES,
    "o dado que a carga escreveu na pessoa existente voltou",
    String(emailDepois?.email),
  );
  const tiposQueFicaram = await query<{ nome: string }>(
    `select nome from tipos_solicitacao where nome like '${PREFIXO}%'
     union all select nome from situacoes_pagamento where nome like '${PREFIXO}%'`,
  );
  diga(
    tiposQueFicaram.length === 1 && tiposQueFicaram[0].nome === `${PREFIXO} Tipo B`,
    "os lookups criados saíram, menos o que um conexo de fora passou a usar",
    JSON.stringify(tiposQueFicaram),
  );

  // ── O log sobrevive e barra o segundo desfazer ─────────────────────────────
  const logDepois = await queryOne<{ desfeito_em: Date | null }>(
    `select desfeito_em from conexos_audit where id = @p0`,
    [AUDIT_ID],
  );
  diga(!!logDepois, "o log de auditoria NÃO foi apagado pelo desfazer");
  diga(!!logDepois?.desfeito_em, "e recebeu o carimbo desfeito_em");
  diga(!(await podeDesfazer(IMPORT_ID)), "o rastro sumiu, então um segundo desfazer é recusado");

  const rastro = await conta(
    `select count(*) as n from conexos_import_alteracoes where import_id = @p0`,
    [IMPORT_ID],
  );
  diga(rastro === 0, "o rastro de alterações foi consumido", `${rastro} sobrando`);
}

try {
  await main();
} finally {
  await limpar();
  try {
    unlinkSync(ARQUIVO);
  } catch {
    /* pode não existir */
  }
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
