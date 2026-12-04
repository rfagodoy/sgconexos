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
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
  // Como a rota de envio (1.4.36): a conferência nasce com a posse deste
  // processo e a planilha fica no banco.
  const { instancia } = await import("../src/lib/instancia");
  const { prazoMs } = await import("../src/lib/trava-com-dono");
  const tomadaEm = Date.now();
  await execute(
    `insert into conferencias (id, usuario, usuario_nome, arquivo_nome, alcance, status, dono, vivo_ate)
     values (@p0, 'verificacao', 'Verificação', 'sharepoint-teste.xlsx', 'BASE', 'LENDO', @p1,
             dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset()));
     insert into conferencias_arquivo (conferencia_id, conteudo, nome)
     values (@p0, @p2, 'sharepoint-teste.xlsx')`,
    [ID, instancia(), await readFile(arquivo)],
  );
  const t0 = Date.now();
  const { executarConferencia } = await import("../src/lib/conexos/conferencia/execucao");
  await executarConferencia(ID, tomadaEm);
  console.log(`  conferência em ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  const conf = await queryOne<{
    status: string;
    mensagem: string | null;
    resumo: string | null;
    arquivo: number;
  }>(
    `select status, mensagem, resumo,
            (select count(*) from conferencias_arquivo where conferencia_id = @p0) as arquivo
       from conferencias where id = @p0`,
    [ID],
  );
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
  ).map((motivo) => ({ ...motivo, m: JSON.parse(motivo.dados) as Motivo }));
  const de = (ch: string) => motivos.find((motivo) => motivo.chave === ch);

  console.log("\nMotivos");
  for (const motivo of motivos)
    console.log(`    ${motivo.chave} · ${motivo.linhas} · ${motivo.m.titulo}`);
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
    for (const exemplo of amostra)
      console.log(`    ${exemplo.conexo_id}: ${exemplo.dados.slice(0, 400)}`);
  }
  diga(resumo.comDiferenca === 10, "10 conexos casados com diferença", String(resumo.comDiferenca));
  diga(!!de("insumo:variacao:diferente")?.m.corrigivel, "Variação oferece a planilha corrigida");
  diga(!!de("insumo:variacao:diferente")?.m.exemplo?.conexoId, "e traz um exemplo real");

  console.log("\nOs efeitos somam a diferença de cada coluna");
  let maiorResto = 0;
  for (const [coluna, total] of Object.entries(resumo.totais ?? {})) {
    const soma = motivos.reduce(
      (acumulado, motivo) =>
        acumulado + (motivo.m.efeito[coluna as keyof typeof motivo.m.efeito] ?? 0),
      0,
    );
    maiorResto = Math.max(maiorResto, Math.abs(soma - (total?.diferenca ?? 0)));
  }
  diga(
    maiorResto < 1e-6,
    "soma dos motivos = diferença total, em todas as colunas",
    String(maiorResto),
  );

  console.log("\nPlanilhas de saída");
  const { gravarPlanilhaAjustes } = await import("../src/lib/conexos/conferencia/planilha");
  const { gravarPlanilhaCorrecao } =
    await import("../src/lib/conexos/conferencia/planilha-correcao");
  const aj = await gravarPlanilhaAjustes(ID, join(pasta, "ajustes.xlsx"));
  diga(
    aj.linhas === motivos.reduce((acumulado, motivo) => acumulado + motivo.linhas, 0),
    "a planilha de ajustes tem todas as linhas",
    String(aj.linhas),
  );
  const lida = new ExcelJS.Workbook();
  await lida.xlsx.readFile(join(pasta, "ajustes.xlsx"));
  diga(
    lida.worksheets[0].name === "Resumo" && lida.worksheets.length === motivos.length + 1,
    "Resumo + uma aba por motivo",
    lida.worksheets.map((aba) => aba.name).join(" | "),
  );
  // A planilha de correção (1.2.2). Conferência da base inteira: o layout é o
  // do modelo de importação, que a tela manda; aqui, um modelo pequeno.
  const modelo = [
    { id: "id", rotulo: "ID" },
    { id: "produto", rotulo: "Obra" },
    { id: "participante", rotulo: "Participante" },
  ];
  const co = await gravarPlanilhaCorrecao(
    ID,
    "insumo:variacao:diferente",
    join(pasta, "corrigida.xlsx"),
    join(pasta, "corrigida-bruta.xlsx"),
    modelo,
  );
  const cw = new ExcelJS.Workbook();
  await cw.xlsx.readFile(join(pasta, "corrigida.xlsx"));
  const s0 = cw.worksheets[0];
  const ids1 = (s0.getRow(1).values as unknown[]).slice(1).map((valor) => String(valor ?? ""));
  diga(
    co.linhas === 5 &&
      s0.name === "Conexos" &&
      ids1.slice(0, 3).every((valor) => valor === "") &&
      ids1.slice(3).join(",") === "id,produto,participante,variacao",
    "a planilha de correção: 3 colunas de apoio, o modelo e a Variação no fim",
    `${co.linhas} linha(s); ${ids1.join(",")}`,
  );
  const cVar = ids1.indexOf("variacao") + 1;
  const id1 = String(s0.getRow(3).getCell(4).value);
  const orig = sistema.find((registro) => String(registro._id) === id1);
  const cel = s0.getRow(3).getCell(cVar);
  diga(
    Math.abs(Number(cel.value) - (Number(orig?.in_variacao ?? 0) + 0.01) * 100) < 1e-9,
    "com a Variação do SharePoint, em % (como a grade)",
    `${cel.value}`,
  );
  diga(
    (cel.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb === "FFC6EFCE" &&
      /Trocado pelo valor do SharePoint/.test(JSON.stringify(cel.note ?? "")),
    "a célula trocada vem em verde, com o valor antigo no comentário",
  );
  diga(
    String(s0.getRow(3).getCell(5).value ?? "") === String(orig?.in_obra ?? ""),
    "as outras colunas trazem o valor atual do sistema",
    `${s0.getRow(3).getCell(5).value} × ${orig?.in_obra}`,
  );
  const todas = await gravarPlanilhaCorrecao(
    ID,
    undefined,
    join(pasta, "todas.xlsx"),
    join(pasta, "todas-bruta.xlsx"),
    modelo,
  );
  const tw = new ExcelJS.Workbook();
  await tw.xlsx.readFile(join(pasta, "todas.xlsx"));
  const abaT = tw.worksheets[0];
  // Os títulos dos grupos: na ordem dos cartões (o de maior efeito primeiro).
  const titulos: string[] = [];
  abaT.eachRow((linha, numeroLinha) => {
    const titulo = String(linha.getCell(1).value ?? "");
    if (numeroLinha > 2 && /^\d+ · /.test(titulo)) titulos.push(titulo);
  });
  diga(
    todas.linhas === 8 &&
      tw.worksheets.map((aba) => aba.name).join("|") === "Conexos|Resumo" &&
      titulos.length === 2 &&
      titulos.some((titulo) => /Variação.*\(5\)/.test(titulo)) &&
      titulos.some((titulo) => /Total\/Média.*\(3\)/.test(titulo)),
    "todas para corrigir: Variação (5) e Total/Média (3), agrupadas, sem a regra do SharePoint",
    `${todas.linhas} linha(s); ${titulos.join(" | ")}`,
  );
  diga(
    abaT.getRow(4).outlineLevel === 1 && !abaT.getRow(3).outlineLevel,
    "os conexos ficam no agrupamento do Excel, o título fora dele",
  );
  const link = tw.worksheets[1].getRow(5).getCell(6).value as { formula?: string } | null;
  diga(
    /HYPERLINK\("#'Conexos'!/.test(link?.formula ?? ""),
    "o Resumo leva à primeira célula de cada divergência",
    JSON.stringify(link),
  );

  // Conferência de uma CARGA: o layout é o da planilha importada, guardado na
  // carga (migração 020), e não o modelo que a tela manda.
  const carga = await queryOne<{ id: string; colunas: string }>(
    `select top 1 id, colunas from conexos_import where colunas is not null order by criado_em desc`,
  );
  if (!carga) console.log("  · (sem carga com layout gravado na base: caso da carga não testado)");
  else {
    await execute(`update conferencias set alcance = 'CARGA', import_id = @p1 where id = @p0`, [
      ID,
      carga.id,
    ]);
    await gravarPlanilhaCorrecao(
      ID,
      "insumo:variacao:diferente",
      join(pasta, "carga.xlsx"),
      join(pasta, "carga-bruta.xlsx"),
      modelo,
    );
    const kw = new ExcelJS.Workbook();
    await kw.xlsx.readFile(join(pasta, "carga.xlsx"));
    const idsCarga = (kw.worksheets[0].getRow(1).values as unknown[])
      .slice(1)
      .map((valor) => String(valor ?? ""))
      .filter(Boolean);
    const daCarga = (JSON.parse(carga.colunas) as { id: string }[])
      .map((coluna) => coluna.id)
      .filter(Boolean);
    diga(
      daCarga.every((coluna, i) => idsCarga[i] === coluna) &&
        idsCarga.slice(daCarga.length).every((coluna) => coluna === "variacao"),
      "conferência de uma carga: o layout é o da planilha importada",
      `${idsCarga.length} coluna(s); carga: ${daCarga.length}`,
    );
    await execute(`update conferencias set alcance = 'BASE', import_id = null where id = @p0`, [
      ID,
    ]);
  }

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
  diga(
    Number(sobra?.n) === 0 && !Number(conf?.arquivo),
    "a área temporária e a planilha guardada foram limpas",
  );
} finally {
  await execute(`delete from conferencias where id = @p0`, [ID]).catch(() => {});
  await rm(pasta, { recursive: true, force: true }).catch(() => {});
  await (await getPool()).close();
}
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
