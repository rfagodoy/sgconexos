/**
 * Prova que campo calculado vindo da planilha vira PENDÊNCIA, e não é gravado.
 *
 *   npx tsx --env-file=.env scripts/verificar-campos-recusados.ts
 *
 * F4.4 da auditoria: a importação aceitava campos financeiros que nada no
 * sistema lê — a grade mostra o RF007 materializado (`calc_*`). O número entrava
 * no banco e sumia. Agora é recusado com aviso (`CAMPOS_RECUSADOS`, em
 * `import-conexos.ts`): uma pendência por campo, dizendo em quantas linhas o
 * valor foi ignorado.
 *
 * Monta uma planilha pequena de INCLUSÃO (sem ID — a de atualização nunca
 * escreveu esses campos), com dois campos calculados preenchidos, roda a carga
 * inteira (leitura → staging → etapas), confere e DESFAZ pela função de
 * produção.
 *
 * Até a 1.4.25 este roteiro partia do Gabarito do cliente, lido de uma pasta
 * do OneDrive de quem o escreveu, e pedia dois comandos à mão (importar e
 * depois `--conferir <id>`). Também cobrava que Ordem e Observações não fossem
 * gravadas no conexo, o que deixou de valer na 1.4.13, quando os dois campos
 * passaram para o conexo.
 */
import ExcelJS from "exceljs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";
import { aplicarConexos, CAMPOS_RECUSADOS } from "../src/lib/conexos/import-conexos";
import { desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import { escreverWorkbook } from "../src/lib/conexos/export-xlsx";

const SUFIXO = Date.now().toString(36);
const importId = `imp-recusados-${SUFIXO}`;
let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

/** Campo da planilha → coluna de `conexos` onde ele era gravado antes. */
const ALVOS: Array<[campo: string, rotulo: string, coluna: string]> = [
  ["totalPagarReexibicao", "Total a Pagar - Reexibição", "total_pagar_reexibicao"],
  ["totalPagarVenda", "Total a Pagar - Venda", "total_pagar_venda"],
];

const COLS: [string, string][] = [
  ["id", "ID"],
  ["tipoObra", "Tipo de obra"],
  ["produto", "Obra"],
  ["participante", "Participante"],
  ["funcao", "Forma de Participação"],
  ["origemDespesa", "Origem da Despesa"],
  ["situacao", "Situação"],
  ["dataReexibicao", "Data da Reexibição"],
  ...ALVOS.map(([campo, rotulo]): [string, string] => [campo, rotulo]),
];
const OBRA = `Recusados E2E ${SUFIXO}`;
const LINHAS: Record<string, string>[] = ["A", "B"].map((letra) => ({
  tipoObra: "Novela",
  produto: OBRA,
  participante: `Ator Recusados ${letra} ${SUFIXO}`,
  funcao: "Ator",
  origemDespesa: "Reexibição",
  situacao: "Em aberto",
  dataReexibicao: "07/03/2025",
  totalPagarReexibicao: "12.345,67",
  totalPagarVenda: "12.345,67",
}));

async function planilha(): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Conexos");
  ws.addRow(COLS.map(([id]) => id));
  ws.addRow(COLS.map(([, rotulo]) => rotulo));
  for (const linha of LINHAS) ws.addRow(COLS.map(([id]) => linha[id] ?? null));
  const arquivo = join(tmpdir(), `carga-campos-recusados-${SUFIXO}.xlsx`);
  await writeFile(arquivo, Buffer.from(await escreverWorkbook(wb)));
  return arquivo;
}

const contar = async (tabela: string) =>
  Number((await query<{ n: number }>(`select count(*) as n from ${tabela}`))[0].n);
const TABELAS = ["conexos", "pessoas", "produtos", "contratos"];

async function main() {
  for (const [campo] of ALVOS)
    if (!(campo in CAMPOS_RECUSADOS))
      throw new Error(`"${campo}" não está mais em CAMPOS_RECUSADOS: atualize este roteiro.`);

  const antes: Record<string, number> = {};
  for (const tabela of TABELAS) antes[tabela] = await contar(tabela);

  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'campos-recusados.xlsx', 'LENDO')`,
    [importId],
  );
  const leitura = await lerPlanilhaParaStaging(await planilha(), importId);
  if (leitura.erro) throw new Error(`leitura: ${leitura.erro}`);
  await aplicarLookups(importId);
  await aplicarPessoas(importId);
  await aplicarContratos(importId);
  await aplicarProdutos(importId);
  const rx = await aplicarConexos(importId);
  diga(rx.criados === LINHAS.length, "um conexo por linha", `${rx.criados}`);

  console.log("\nO campo calculado vira pendência");
  const pend = await query<{ campo: string; mensagem: string }>(
    `select campo, mensagem from conexos_import_pendencias where import_id = @p0`,
    [importId],
  );
  for (const [campo] of ALVOS) {
    const doCampo = pend.filter((pendencia) => pendencia.campo === campo);
    diga(doCampo.length === 1, `uma pendência para "${campo}"`, JSON.stringify(doCampo));
    diga(
      !!doCampo[0]?.mensagem.includes(CAMPOS_RECUSADOS[campo]) &&
        doCampo[0].mensagem.includes(`ignorado em ${LINHAS.length} linha(s)`),
      "que diz o motivo e em quantas linhas o valor foi ignorado",
      doCampo[0]?.mensagem,
    );
  }

  console.log("\nE o valor não é gravado");
  for (const [, , coluna] of ALVOS) {
    const [contagem] = await query<{ n: number }>(
      `select count(*) as n from conexos
        where id in (select valor from conexos_import_mapa
                      where import_id = @p0 and tipo = 'conexoNovo')
          and ${coluna} is not null`,
      [importId],
    );
    diga(
      Number(contagem.n) === 0,
      `conexos.${coluna} ficou vazio`,
      `${contagem.n} conexo(s) com valor`,
    );
  }

  console.log("\nDesfazer da carga");
  await desfazerImportacaoCompleta(importId);
  for (const tabela of TABELAS) {
    const quantidade = await contar(tabela);
    diga(quantidade === antes[tabela], `${tabela}: voltou a ${antes[tabela]}`, `${quantidade}`);
  }
}

try {
  await main();
} catch (erro) {
  diga(
    false,
    "o teste quebrou",
    erro instanceof Error ? (erro.stack ?? erro.message) : String(erro),
  );
  // O que a carga chegou a criar sai pela função de produção; se nem o mapa
  // existir, sobra só o cabeçalho.
  await desfazerImportacaoCompleta(importId).catch(() => {});
  await execute(`delete from conexos_import where id = @p0`, [importId]).catch(() => {});
} finally {
  await (await getPool()).close();
}
console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} falha(s).`);
process.exit(falhas === 0 ? 0 : 1);
