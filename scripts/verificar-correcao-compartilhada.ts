/**
 * A planilha de correção com Capítulos reexibidos, sem navegador.
 *
 *   npx tsx --env-file=.env scripts/verificar-correcao-compartilhada.ts
 *
 * Na 1.2.3 Capítulos reexibidos era da REEXIBIÇÃO, de todo o elenco, e este
 * script provava a regra do cadastro compartilhado: verde só quando o
 * SharePoint era unânime para a reexibição inteira, amarelo quando não era.
 *
 * Desde a 1.3.0 (migração 036) o campo é de cada CONEXO, e o que este script
 * prova é o contrário — que a correção é por linha. O "SharePoint" plantado
 * continua com duas reexibições:
 *
 *   - numa, TODO o elenco com +1 capítulo;
 *   - noutra, só UM conexo com +1.
 *
 * Nas duas, cada célula que difere vem em VERDE, já trocada, sem aviso de
 * cadastro compartilhado. Importada a planilha, cada conexo corrigido fica com
 * o seu valor e os VIZINHOS da reexibição parcial não mudam. Desfaz a
 * importação e apaga tudo no fim.
 *
 * Use uma base de TESTE (`SQLSERVER_DATABASE=sgconexos_teste`).
 */
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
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

let falhas = 0;
let importId: string | null = null;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

async function limpar() {
  const ids = (
    await query<{ id: string }>(`select id from conferencias where usuario = @p0`, [USUARIO])
  ).map((linha) => linha.id);
  for (const id of ids) {
    await execute(`delete from conferencias_linhas where conferencia_id = @p0`, [id]);
    await execute(`delete from conferencias_motivos where conferencia_id = @p0`, [id]);
    await execute(`delete from conferencias where id = @p0`, [id]);
  }
}

/** Roda o importador da linha de comando, com a mesma base. */
function importador(...args: string[]): string {
  const resultado = spawnSync(
    `npx tsx --env-file=.env scripts/importar-planilha.ts ${args.map((arg) => `"${arg}"`).join(" ")}`,
    { encoding: "utf8", shell: true, env: process.env, timeout: 600_000 },
  );
  return `${resultado.stdout ?? ""}${resultado.stderr ?? ""}`;
}

/**
 * Uma conferência da planilha `original`, como a rota de envio a cria (1.4.36):
 * com a posse deste processo e a planilha guardada no banco.
 */
async function conferir(original: string): Promise<string> {
  const id = `conf-teste-${Date.now().toString(36)}`;
  const { instancia } = await import("../src/lib/instancia");
  const { prazoMs } = await import("../src/lib/trava-com-dono");
  const tomadaEm = Date.now();
  await execute(
    `insert into conferencias
       (id, usuario, usuario_nome, arquivo_nome, arquivo_tamanho, arquivo_hash, alcance, import_id, status,
        dono, vivo_ate)
     values (@p0, @p1, 'E2E', 'sharepoint.xlsx', 0, '', 'BASE', null, 'LENDO',
             @p2, dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset()));
     insert into conferencias_arquivo (conferencia_id, conteudo, nome)
     values (@p0, @p3, 'sharepoint.xlsx')`,
    [id, USUARIO, instancia(), await readFile(original)],
  );
  await executarConferencia(id, tomadaEm);
  return id;
}

/** Capítulos reexibidos de cada conexo da reexibição (1.3.0: do conexo). */
const capitulosDa = async (reexibicao: string) =>
  new Map(
    (
      await query<{ id: string; v: string | null }>(
        `select id, cast(capitulos_reexibidos as varchar(40)) as v
           from conexos where reexibicao_id = @p0`,
        [reexibicao],
      )
    ).map((linha) => [linha.id, Number(linha.v)] as const),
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
  ).map((linha) => JSON.parse(linha.dados) as Motivo);
  const doCap = motivos.filter((motivo) => motivo.insumos?.includes("capitulosReexibidos"));
  diga(
    doCap.length > 0,
    "há motivo de Capítulos reexibidos",
    motivos.map((motivo) => motivo.chave).join(", "),
  );
  diga(
    doCap.every(temPlanilhaDeCorrecao),
    "e ele oferece a planilha de correção",
    doCap.map((motivo) => motivo.chave).join(", "),
  );
  diga(
    doCap.every(
      (motivo) =>
        !motivo.comoCorrigir.some((passo) => /cadastro compartilhado|é da reexibição/.test(passo)),
    ),
    "sem aviso de cadastro compartilhado (o campo é do conexo)",
    doCap.flatMap((motivo) => motivo.comoCorrigir).join(" | "),
  );

  console.log("\nPlanilha de correção");
  const destino = join(pasta, "corrigida.xlsx");
  // O layout que a tela manda: o ID e as colunas que não são calculadas.
  const calculadas = new Set<string>(CALC_IDS);
  const layout = Object.keys(CONEXO_COLUMNS)
    .filter((coluna) => coluna === "id" || !calculadas.has(coluna))
    .map((coluna) => ({ id: coluna, rotulo: coluna }));
  await gravarPlanilhaCorrecao(id, undefined, destino, join(pasta, "tmp.xlsx"), layout);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(destino);
  const aba = wb.worksheets[0];
  const ids = (aba.getRow(1).values as unknown[]).map((valor) => String(valor ?? ""));
  const colId = ids.indexOf("id");
  const colCap = ids.indexOf("capitulosReexibidos");
  diga(colCap > 0, "a coluna Capítulos reexibidos está na planilha", ids.join("|"));
  const celulas = new Map<string, ExcelJS.Cell>();
  aba.eachRow((row, numeroLinha) => {
    if (numeroLinha < 3) return;
    const conexo = String(row.getCell(colId).value ?? "");
    if (conexo) celulas.set(conexo, row.getCell(colCap));
  });
  const cor = (celula?: ExcelJS.Cell) =>
    (celula?.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb ?? "";
  const sistemaDe = (conexo: string) =>
    Number(plantado.sistema.find((linha) => String(linha._id) === conexo)?.in_capitulosReexibidos);

  const corrigidos = [...cap.unanime.conexos, cap.parcial.conexo];
  const cels = corrigidos.map((conexo) => celulas.get(conexo));
  diga(
    cels.every((celula) => cor(celula) === VERDE),
    `as ${cels.length} células que diferem vêm em verde — unânime ou não`,
    cels.map(cor).join(","),
  );
  diga(
    corrigidos.every((conexo) => Number(celulas.get(conexo)?.value) === sistemaDe(conexo) + 1),
    "cada uma já com o valor do SharePoint",
    corrigidos.map((conexo) => `${celulas.get(conexo)?.value}×${sistemaDe(conexo)}`).join(" "),
  );

  console.log("\nImportar a planilha de correção");
  const saida = importador(destino);
  importId = /importId: (\S+)/.exec(saida)?.[1] ?? null;
  diga(!!importId && /CONEXOS/.test(saida), "a importação rodou", saida.slice(-800));
  const depoisUnanime = await capitulosDa(cap.unanime.reexibicao);
  diga(
    cap.unanime.conexos.every(
      (conexo) => depoisUnanime.get(conexo) === (antesUnanime.get(conexo) ?? 0) + 1,
    ),
    "cada conexo da reexibição unânime ganhou o capítulo",
    cap.unanime.conexos
      .map((conexo) => `${depoisUnanime.get(conexo)}×${antesUnanime.get(conexo)}`)
      .join(" "),
  );
  const depoisParcial = await capitulosDa(cap.parcial.reexibicao);
  diga(
    depoisParcial.get(cap.parcial.conexo) === (antesParcial.get(cap.parcial.conexo) ?? 0) + 1,
    "o conexo corrigido da reexibição parcial ganhou o capítulo",
    `${depoisParcial.get(cap.parcial.conexo)} × ${antesParcial.get(cap.parcial.conexo)}`,
  );
  const vizinhos = [...antesParcial.keys()].filter((conexo) => conexo !== cap.parcial.conexo);
  diga(
    vizinhos.every((conexo) => depoisParcial.get(conexo) === antesParcial.get(conexo)),
    `os ${vizinhos.length} vizinhos na mesma reexibição ficaram como estavam`,
    vizinhos.map((conexo) => `${depoisParcial.get(conexo)}×${antesParcial.get(conexo)}`).join(" "),
  );
  const segunda = await conferir(arquivo);
  const restantes = new Set(
    (
      await query<{ conexo_id: string }>(
        `select conexo_id from conferencias_linhas where conferencia_id = @p0`,
        [segunda],
      )
    ).map((linha) => linha.conexo_id),
  );
  diga(
    corrigidos.every((conexo) => !restantes.has(conexo)),
    "na conferência seguinte, todos os corrigidos batem",
    corrigidos.filter((conexo) => restantes.has(conexo)).join(","),
  );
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
  .catch((erro) => {
    console.error(erro);
    falhas++;
  })
  .finally(async () => {
    await fim().catch((erro) => {
      console.error(erro);
      falhas++;
    });
    await (await getPool()).close();
    process.exit(falhas ? 1 : 0);
  });
