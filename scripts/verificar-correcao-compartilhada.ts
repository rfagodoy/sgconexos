/**
 * A planilha de correção com Capítulos reexibidos (1.2.3), sem navegador.
 *
 *   npx tsx --env-file=.env scripts/verificar-correcao-compartilhada.ts
 *
 * Capítulos reexibidos é da REEXIBIÇÃO, de todo o elenco: o valor importado vale
 * para todos os conexos dela. O teste planta no "SharePoint" duas reexibições:
 *
 *   - numa, TODO o elenco com +1 capítulo: a célula vem em VERDE, já trocada;
 *   - noutra, só UM conexo com +1: a reexibição tem outros conexos que batem
 *     com o valor de hoje, então vem em AMARELO, com o valor do sistema e o
 *     comentário explicando.
 *
 * Roda a conferência direto (`executarConferencia`), grava a planilha de
 * correção ("todas") e lê as cores de volta. Depois IMPORTA a planilha (o
 * importador da linha de comando), confere a reexibição e confere de novo: a
 * unânime some, a parcial continua. Desfaz a importação e apaga tudo no fim.
 *
 * Use uma base de TESTE (`SQLSERVER_DATABASE=sgconexos_teste`).
 */
import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { execute, getPool, query } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { CALC_IDS } from "../src/lib/conexos/insumos-rf007";
import { executarConferencia } from "../src/lib/conexos/conferencia/execucao";
import { gravarPlanilhaCorrecao } from "../src/lib/conexos/conferencia/planilha-correcao";
import { temPlanilhaDeCorrecao, type Motivo } from "../src/lib/conexos/conferencia/tipos";
import { montarPlanilhaSharepoint } from "./lib-sharepoint-teste";

const USUARIO = "e2e-correcao-compartilhada";
const VERDE = "FFC6EFCE";
const AMARELO = "FFFFE9A8";

let falhas = 0;
let importId: string | null = null;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  const ids = (
    await query<{ id: string }>(`select id from conferencias where usuario = @p0`, [USUARIO])
  ).map((r) => r.id);
  for (const id of ids) {
    await execute(`delete from conferencias_linhas where conferencia_id = @p0`, [id]);
    await execute(`delete from conferencias_motivos where conferencia_id = @p0`, [id]);
    await execute(`delete from conferencias where id = @p0`, [id]);
  }
}

/** Roda o importador da linha de comando, com a mesma base. */
function importador(...args: string[]): string {
  const r = spawnSync(
    `npx tsx --env-file=.env scripts/importar-planilha.ts ${args.map((a) => `"${a}"`).join(" ")}`,
    { encoding: "utf8", shell: true, env: process.env, timeout: 600_000 },
  );
  return `${r.stdout ?? ""}${r.stderr ?? ""}`;
}

/** A conferência apaga o arquivo quando termina: cada uma recebe uma cópia. */
async function conferir(original: string): Promise<string> {
  const id = `conf-teste-${Date.now().toString(36)}`;
  const arquivo = original.replace(/\.xlsx$/, `-${id}.xlsx`);
  await copyFile(original, arquivo);
  await execute(
    `insert into conferencias
       (id, usuario, usuario_nome, arquivo_nome, arquivo_tamanho, arquivo_hash, alcance, import_id, status, arquivo_tmp)
     values (@p0, @p1, 'E2E', 'sharepoint.xlsx', 0, '', 'BASE', null, 'LENDO', @p2)`,
    [id, USUARIO, arquivo],
  );
  await executarConferencia(id);
  return id;
}

const capitulosDa = async (reexibicao: string) =>
  Number(
    (
      await query<{ v: string }>(
        `select cast(capitulos_reexibidos as varchar(40)) as v from reexibicoes where id = @p0`,
        [reexibicao],
      )
    )[0]?.v,
  );

async function main() {
  await limpar();
  const pasta = await mkdtemp(join(tmpdir(), "sgconexos-compart-"));
  const arquivo = join(pasta, "sharepoint.xlsx");
  const plantado = await montarPlanilhaSharepoint(arquivo, { capitulos: true });
  const cap = plantado.capitulos!;
  console.log(
    `\nReexibição unânime ${cap.unanime.reexibicao} (${cap.unanime.conexos.length} conexos); ` +
      `parcial ${cap.parcial.reexibicao} (1 de ${cap.parcial.total})`,
  );

  const antesUnanime = await capitulosDa(cap.unanime.reexibicao);
  const antesParcial = await capitulosDa(cap.parcial.reexibicao);
  const id = await conferir(arquivo);
  const status = await query<{ status: string; mensagem: string | null }>(
    `select status, mensagem from conferencias where id = @p0`,
    [id],
  );
  diga(status[0]?.status === "PRONTA", "a conferência terminou", JSON.stringify(status[0]));

  console.log("\nMotivos");
  const motivos = (
    await query<{ dados: string }>(
      `select dados from conferencias_motivos where conferencia_id = @p0 order by ordem`,
      [id],
    )
  ).map((r) => JSON.parse(r.dados) as Motivo);
  const doCap = motivos.filter((m) => m.insumos?.includes("capitulosReexibidos"));
  diga(
    doCap.length > 0,
    "há motivo de Capítulos reexibidos",
    motivos.map((m) => m.chave).join(", "),
  );
  diga(
    doCap.every(temPlanilhaDeCorrecao),
    "e ele oferece a planilha de correção",
    doCap.map((m) => m.chave).join(", "),
  );
  diga(
    doCap.every((m) => m.comoCorrigir.some((p) => /é da reexibição/.test(p))),
    "o como corrigir avisa que vale para a reexibição inteira",
  );

  console.log("\nPlanilha de correção");
  const destino = join(pasta, "corrigida.xlsx");
  // O layout que a tela manda: o ID e as colunas que não são calculadas.
  const calculadas = new Set<string>(CALC_IDS);
  const layout = Object.keys(CONEXO_COLUMNS)
    .filter((c) => c === "id" || !calculadas.has(c))
    .map((c) => ({ id: c, rotulo: c }));
  await gravarPlanilhaCorrecao(id, undefined, destino, join(pasta, "tmp.xlsx"), layout);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(destino);
  const aba = wb.worksheets[0];
  const ids = (aba.getRow(1).values as unknown[]).map((v) => String(v ?? ""));
  const colId = ids.indexOf("id");
  const colCap = ids.indexOf("capitulosReexibidos");
  diga(colCap > 0, "a coluna Capítulos reexibidos está na planilha", ids.join("|"));
  const celulas = new Map<string, ExcelJS.Cell>();
  aba.eachRow((row, n) => {
    if (n < 3) return;
    const conexo = String(row.getCell(colId).value ?? "");
    if (conexo) celulas.set(conexo, row.getCell(colCap));
  });
  const cor = (c?: ExcelJS.Cell) =>
    (c?.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb ?? "";
  const nota = (c?: ExcelJS.Cell) => {
    const n = c?.note;
    return typeof n === "string" ? n : (n?.texts ?? []).map((t) => t.text).join("");
  };

  const unanimes = cap.unanime.conexos.map((c) => celulas.get(c));
  diga(
    unanimes.every((c) => cor(c) === VERDE),
    `reexibição unânime: as ${unanimes.length} células em verde`,
    unanimes.map(cor).join(","),
  );
  diga(
    unanimes.every((c) => /Vale para os \d+ conexos desta reexibição/.test(nota(c))),
    "com o comentário de que vale para a reexibição inteira",
    nota(unanimes[0]),
  );
  const sis = plantado.sistema.find((r) => String(r._id) === cap.unanime.conexos[0]);
  diga(
    Number(unanimes[0]?.value) === Number(sis?.in_capitulosReexibidos) + 1,
    "já com o valor do SharePoint",
    `${unanimes[0]?.value} × ${sis?.in_capitulosReexibidos}`,
  );

  const parcial = celulas.get(cap.parcial.conexo);
  diga(cor(parcial) === AMARELO, "reexibição parcial: a célula em amarelo", cor(parcial));
  const sisP = plantado.sistema.find((r) => String(r._id) === cap.parcial.conexo);
  diga(
    Number(parcial?.value) === Number(sisP?.in_capitulosReexibidos),
    "com o valor do sistema, para a pessoa decidir",
    `${parcial?.value} × ${sisP?.in_capitulosReexibidos}`,
  );
  diga(
    new RegExp(`tem ${cap.parcial.total} conexos e 1 está nesta lista`).test(nota(parcial)),
    "e o comentário diz quantos conexos a reexibição tem",
    nota(parcial),
  );

  console.log("\nImportar a planilha de correção");
  const saida = importador(destino);
  importId = /importId: (\S+)/.exec(saida)?.[1] ?? null;
  diga(!!importId && /CONEXOS/.test(saida), "a importação rodou", saida.slice(-800));
  diga(
    (await capitulosDa(cap.unanime.reexibicao)) === antesUnanime + 1,
    "a reexibição unânime ganhou o capítulo",
    `${await capitulosDa(cap.unanime.reexibicao)} × ${antesUnanime}`,
  );
  diga(
    (await capitulosDa(cap.parcial.reexibicao)) === antesParcial,
    "a parcial (amarela) ficou como estava",
    `${await capitulosDa(cap.parcial.reexibicao)} × ${antesParcial}`,
  );
  const segunda = await conferir(arquivo);
  const restantes = new Set(
    (
      await query<{ conexo_id: string }>(
        `select conexo_id from conferencias_linhas where conferencia_id = @p0`,
        [segunda],
      )
    ).map((r) => r.conexo_id),
  );
  diga(
    cap.unanime.conexos.every((c) => !restantes.has(c)),
    "na conferência seguinte, o elenco da reexibição unânime bate",
    cap.unanime.conexos.filter((c) => restantes.has(c)).join(","),
  );
  diga(restantes.has(cap.parcial.conexo), "e o conexo da parcial continua diferente");
}

async function fim() {
  if (importId) {
    const saida = importador("--desfazer", importId);
    diga(/Desfeito/.test(saida), "a importação foi desfeita", saida.slice(-400));
  }
  await limpar();
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
}

main()
  .catch((e) => {
    console.error(e);
    falhas++;
  })
  .finally(async () => {
    await fim().catch((e) => {
      console.error(e);
      falhas++;
    });
    await (await getPool()).close();
    process.exit(falhas ? 1 : 0);
  });
