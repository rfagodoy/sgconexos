/**
 * A Conferência com o SharePoint de ponta a ponta, contra o banco (1.1.15).
 *
 *   npx tsx --env-file=.env scripts/verificar-conferencia-banco.ts
 *
 * Monta uma planilha NO LAYOUT DO SHAREPOINT (título, SUBTOTAL na linha 4,
 * cabeçalho na 5, coluna A vazia, percentuais em fração) com TODOS os conexos
 * da base, planta divergências conhecidas e roda `executarConferencia`:
 *
 *   - Variação diferente em 5 conexos            → "A Variação está diferente"
 *   - Total/Média diferente em 3                 → "O Total/Média está diferente"
 *   - "Pagamento não compensado" em 2 pagos      → regra conhecida
 *   - 1 ID que não existe                        → "está no SharePoint e não no sistema"
 *   - 1 conexo fora da planilha                  → "está no sistema e não no SharePoint"
 *
 * Confere os motivos, que os efeitos somam a diferença total de cada coluna, as
 * planilhas de saída e que nada foi alterado nos conexos. Apaga a conferência
 * no fim.
 */
import ExcelJS from "exceljs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, query, queryOne } from "../src/db/client";
import type { Motivo, ResumoConferencia } from "../src/lib/conexos/conferencia/tipos";
import { montarPlanilhaSharepoint } from "./lib-sharepoint-teste";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const ID = `conf-teste-${Date.now().toString(36)}`;
const pasta = await mkdtemp(join(tmpdir(), "sgconexos-verif-conf-"));

try {
  const { arquivo, sistema } = await montarPlanilhaSharepoint(join(pasta, "sharepoint.xlsx"));
  console.log(`
${sistema.length.toLocaleString("pt-BR")} conexos na base`);

  const antes = await queryOne<{ n: number; m: Date }>(
    `select count(*) as n, max(atualizado_em) as m from conexos`,
  );
  await execute(
    `insert into conferencias (id, usuario, usuario_nome, arquivo_nome, alcance, status, arquivo_tmp)
     values (@p0, 'verificacao', 'Verificação', 'sharepoint-teste.xlsx', 'BASE', 'LENDO', @p1)`,
    [ID, arquivo],
  );
  const t0 = Date.now();
  const { executarConferencia } = await import("../src/lib/conexos/conferencia/execucao");
  await executarConferencia(ID);
  console.log(`  conferência em ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  const conf = await queryOne<{
    status: string;
    mensagem: string | null;
    resumo: string | null;
    arquivo_tmp: string | null;
  }>(`select status, mensagem, resumo, arquivo_tmp from conferencias where id = @p0`, [ID]);
  diga(
    conf?.status === "PRONTA",
    "a conferência termina",
    `${conf?.status} ${conf?.mensagem ?? ""}`,
  );
  const resumo = JSON.parse(conf?.resumo ?? "{}") as ResumoConferencia;
  const motivos = (
    await query<{ chave: string; linhas: number; dados: string }>(
      `select chave, linhas, dados from conferencias_motivos where conferencia_id = @p0 order by ordem`,
      [ID],
    )
  ).map((m) => ({ ...m, m: JSON.parse(m.dados) as Motivo }));
  const de = (ch: string) => motivos.find((m) => m.chave === ch);

  console.log("\nMotivos");
  for (const m of motivos) console.log(`    ${m.chave} · ${m.linhas} · ${m.m.titulo}`);
  diga(
    resumo.colunas?.length === 19,
    "as 19 calculadas comparadas",
    String(resumo.colunas?.length),
  );
  diga(
    resumo.casadas === sistema.length - 1,
    "todos os conexos casados pelo ID",
    `${resumo.casadas}`,
  );
  diga(
    de("insumo:variacao:diferente")?.linhas === 5,
    "Variação diferente: 5",
    String(de("insumo:variacao:diferente")?.linhas),
  );
  diga(
    de("insumo:totalMediaAplicacaoPeriodo:diferente")?.linhas === 3,
    "Total/Média diferente: 3",
    String(de("insumo:totalMediaAplicacaoPeriodo:diferente")?.linhas),
  );
  diga(
    de("regra:nao_compensado")?.linhas === 2,
    "Pagamento não compensado: 2",
    String(de("regra:nao_compensado")?.linhas),
  );
  diga(de("so_sharepoint")?.linhas === 1, "1 só no SharePoint");
  diga(de("so_sistema")?.linhas === 1, "1 só no sistema");
  diga(!de("nao_explicado"), "nenhuma diferença sem motivo", String(de("nao_explicado")?.linhas));
  if (de("nao_explicado")) {
    const amostra = await query<{ conexo_id: string; dados: string }>(
      `select top 3 conexo_id, dados from conferencias_linhas where conferencia_id = @p0 and motivo = 'nao_explicado'`,
      [ID],
    );
    for (const a of amostra) console.log(`    ${a.conexo_id}: ${a.dados.slice(0, 400)}`);
  }
  diga(resumo.comDiferenca === 10, "10 conexos casados com diferença", String(resumo.comDiferenca));
  diga(!!de("insumo:variacao:diferente")?.m.corrigivel, "Variação oferece a planilha corrigida");
  diga(!!de("insumo:variacao:diferente")?.m.exemplo?.conexoId, "e traz um exemplo real");

  console.log("\nOs efeitos somam a diferença de cada coluna");
  let maiorResto = 0;
  for (const [c, t] of Object.entries(resumo.totais ?? {})) {
    const soma = motivos.reduce((s, m) => s + (m.m.efeito[c as keyof typeof m.m.efeito] ?? 0), 0);
    maiorResto = Math.max(maiorResto, Math.abs(soma - (t?.diferenca ?? 0)));
  }
  diga(
    maiorResto < 1e-6,
    "soma dos motivos = diferença total, em todas as colunas",
    String(maiorResto),
  );

  console.log("\nPlanilhas de saída");
  const { gravarPlanilhaAjustes, gravarPlanilhaCorrigida } =
    await import("../src/lib/conexos/conferencia/planilha");
  const aj = await gravarPlanilhaAjustes(ID, join(pasta, "ajustes.xlsx"));
  diga(
    aj.linhas === motivos.reduce((s, m) => s + m.linhas, 0),
    "a planilha de ajustes tem todas as linhas",
    String(aj.linhas),
  );
  const lida = new ExcelJS.Workbook();
  await lida.xlsx.readFile(join(pasta, "ajustes.xlsx"));
  diga(
    lida.worksheets[0].name === "Resumo" && lida.worksheets.length === motivos.length + 1,
    "Resumo + uma aba por motivo",
    lida.worksheets.map((w) => w.name).join(" | "),
  );
  const co = await gravarPlanilhaCorrigida(
    ID,
    "insumo:variacao:diferente",
    join(pasta, "corrigida.xlsx"),
  );
  const cw = new ExcelJS.Workbook();
  await cw.xlsx.readFile(join(pasta, "corrigida.xlsx"));
  const s0 = cw.worksheets[0];
  diga(
    co.linhas === 5 &&
      s0.getRow(1).getCell(1).value === "id" &&
      s0.getRow(1).getCell(2).value === "variacao",
    "a planilha corrigida está no formato da importação",
  );
  const id1 = String(s0.getRow(3).getCell(1).value);
  const orig = sistema.find((r) => String(r._id) === id1);
  diga(
    Math.abs(
      Number(s0.getRow(3).getCell(2).value) - (Number(orig?.in_variacao ?? 0) + 0.01) * 100,
    ) < 1e-9,
    "com a Variação do SharePoint, em % (como a grade)",
    `${s0.getRow(3).getCell(2).value}`,
  );

  console.log("\nNada foi alterado");
  const depois = await queryOne<{ n: number; m: Date }>(
    `select count(*) as n, max(atualizado_em) as m from conexos`,
  );
  diga(
    Number(depois?.n) === Number(antes?.n) && String(depois?.m) === String(antes?.m),
    "os conexos continuam iguais",
  );
  const sobra = await queryOne<{ n: number }>(
    `select count(*) as n from conferencias_sp where conferencia_id = @p0`,
    [ID],
  );
  diga(Number(sobra?.n) === 0 && !conf?.arquivo_tmp, "a área temporária foi limpa");
} finally {
  await execute(`delete from conferencias where id = @p0`, [ID]).catch(() => {});
  await rm(pasta, { recursive: true, force: true }).catch(() => {});
  await (await getPool()).close();
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
