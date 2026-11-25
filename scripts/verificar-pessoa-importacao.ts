/**
 * Confere como a importação trata os dados de PESSOA (documento, tipo de
 * cadastro) e o que acontece quando a planilha traz esses dados sem a coluna do
 * nome — o caso que fez o "CNPJ (Empresa contratada)" do gabarito ser
 * descartado sem aviso.
 *
 *   npx tsx --env-file=.env scripts/verificar-pessoa-importacao.ts
 *
 * Três garantias:
 *   1. com a coluna do nome presente, o documento chega ao cadastro;
 *   2. o TIPO DE CADASTRO sai do documento quando a planilha não o informa —
 *      antes caía num PJ_BRASILEIRA fixo, e pessoa física com CPF entrava como
 *      jurídica, o que também estraga a chave de deduplicação;
 *   3. grupo de pessoa SEM a coluna do nome vira PENDÊNCIA visível, em vez de
 *      sumir em silêncio.
 *
 * Cria dados com o prefixo ZZTEST- e os remove no fim.
 */
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas } from "../src/lib/conexos/import-apply";
import {
  buildConexosWorkbook,
  comNomeDePessoa,
  escreverWorkbook,
  type ExportCol,
} from "../src/lib/conexos/export-xlsx";

const PREFIXO = "ZZTEST-pes";
const ARQUIVO = join(tmpdir(), "zztest-pessoa.xlsx");

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

const col = (id: string, header: string): ExportCol => ({
  id,
  header,
  getValue: () => "",
  type: "text",
  editable: true,
});

const TODAS: ExportCol[] = [
  col("produto", "Obra"),
  col("participante", "Participante"),
  col("participanteCpf", "CPF (Participante)"),
  col("contratada", "Contratada"),
  col("contratadaCnpj", "CNPJ (Contratada)"),
  col("origemDespesa", "Origem da Despesa"),
];

async function limpar(importId: string) {
  await execute(`delete from pessoas where nome like '${PREFIXO}%'`);
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_mapa",
    "conexos_import_pendencias",
  ]) {
    await execute(`delete from ${tabela} where import_id = @p0`, [importId]);
  }
  await execute(`delete from conexos_import where id = @p0`, [importId]);
}

/** Monta a planilha com as colunas dadas e uma linha preenchida. */
async function planilha(cols: ExportCol[], valores: Record<string, string>) {
  const wb = await buildConexosWorkbook([], cols, "modelo");
  const ws = wb.getWorksheet("Conexos")!;
  const efetivas = cols.some((coluna) => coluna.id === "id")
    ? cols
    : [{ id: "id" } as ExportCol, ...cols];
  const linhaPlanilha = ws.getRow(3);
  for (const [id, valor] of Object.entries(valores)) {
    const i = efetivas.findIndex((coluna) => coluna.id === id);
    if (i >= 0) linhaPlanilha.getCell(i + 1).value = valor;
  }
  linhaPlanilha.commit();
  writeFileSync(ARQUIVO, Buffer.from(await escreverWorkbook(wb)));
}

async function main() {
  // ── 1 e 2: com a coluna do nome, documento e tipo corretos ─────────────────
  const IMP_OK = "ZZTEST-pes-ok";
  await limpar(IMP_OK);
  await planilha(TODAS, {
    produto: `${PREFIXO} Obra`,
    participante: `${PREFIXO} Adriana`,
    participanteCpf: "013.981.917-79",
    contratada: `${PREFIXO} Palindromo Ltda`,
    contratadaCnpj: "06.146.298/0001-29",
    origemDespesa: "Venda",
  });
  await execute(`insert into conexos_import (id) values (@p0)`, [IMP_OK]);
  const r1 = await lerPlanilhaParaStaging(ARQUIVO, IMP_OK);
  if (r1.erro) throw new Error(r1.erro);
  await aplicarPessoas(IMP_OK);

  const pes = await query<{
    nome: string;
    tipo_cadastro: string;
    cnpj: string | null;
    cpf: string | null;
  }>(
    `select nome, tipo_cadastro, cnpj, cpf from pessoas where nome like '${PREFIXO}%' order by nome`,
  );
  const empresa = pes.find((pessoa) => pessoa.nome.includes("Palindromo"));
  const pessoaFisica = pes.find((pessoa) => pessoa.nome.includes("Adriana"));

  diga(
    empresa?.cnpj === "06.146.298/0001-29",
    "CNPJ da empresa chegou ao cadastro",
    JSON.stringify(empresa),
  );
  diga(
    empresa?.tipo_cadastro === "PJ_BRASILEIRA",
    "empresa com CNPJ é PJ_BRASILEIRA",
    String(empresa?.tipo_cadastro),
  );
  diga(
    pessoaFisica?.cpf === "013.981.917-79",
    "CPF do participante chegou ao cadastro",
    JSON.stringify(pessoaFisica),
  );
  diga(
    pessoaFisica?.tipo_cadastro === "PF_BRASILEIRA",
    "participante com CPF é PF_BRASILEIRA (era PJ_BRASILEIRA fixo)",
    String(pessoaFisica?.tipo_cadastro),
  );
  await limpar(IMP_OK);

  // ── 3: sem a coluna do nome, pendência visível ─────────────────────────────
  const IMP_ORFAO = "ZZTEST-pes-orfao";
  await limpar(IMP_ORFAO);
  const semNome = TODAS.filter((coluna) => coluna.id !== "contratada");
  await planilha(semNome, {
    produto: `${PREFIXO} Obra`,
    participante: `${PREFIXO} Adriana`,
    contratadaCnpj: "06.146.298/0001-29",
    origemDespesa: "Venda",
  });
  await execute(`insert into conexos_import (id) values (@p0)`, [IMP_ORFAO]);
  await lerPlanilhaParaStaging(ARQUIVO, IMP_ORFAO);
  const pend = await query<{ campo: string; mensagem: string }>(
    `select campo, mensagem from conexos_import_pendencias where import_id = @p0`,
    [IMP_ORFAO],
  );
  diga(
    pend.some(
      (pendencia) =>
        pendencia.campo === "contratada" && pendencia.mensagem.includes("serão ignorados"),
    ),
    "coluna de pessoa órfã vira pendência em vez de sumir em silêncio",
    JSON.stringify(pend),
  );
  await limpar(IMP_ORFAO);

  // ── 4: o exportador não produz mais esse arquivo ───────────────────────────
  const corrigidas = comNomeDePessoa(semNome, TODAS);
  const iNome = corrigidas.findIndex((coluna) => coluna.id === "contratada");
  const iCnpj = corrigidas.findIndex((coluna) => coluna.id === "contratadaCnpj");
  diga(iNome >= 0, "exportador reinsere a coluna do nome quando só o detalhe está visível");
  diga(iNome < iCnpj, "e a põe ANTES do detalhe", `nome=${iNome} cnpj=${iCnpj}`);
}

try {
  await main();
} finally {
  for (const id of ["ZZTEST-pes-ok", "ZZTEST-pes-orfao"]) await limpar(id);
  try {
    unlinkSync(ARQUIVO);
  } catch {
    /* pode não existir */
  }
  await getPool().then((pool) => pool.close());
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
