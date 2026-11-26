/**
 * Verifica a conferência da importação e a planilha de inconsistências (1.1.6).
 *
 *   SQLSERVER_DATABASE=sgconexos_teste \
 *     npx tsx --env-file=.env scripts/verificar-inconsistencias-importacao.ts <arquivo.xlsx>
 *
 * Só usa o STAGING: lê a planilha, roda a conferência, monta a planilha de
 * inconsistências, e lê ESSA planilha de volta pelo mesmo leitor da importação.
 * Confere que:
 *
 *   1. a conferência devolve itens estruturados (título, consequência, linhas);
 *   2. a planilha gerada traz só linhas marcadas, na ordem original;
 *   3. relida pelo importador, cada linha tem EXATAMENTE as células da linha
 *      original — é o que garante que ela pode ser corrigida e importada de
 *      novo, e que as colunas extras ("Inconsistência") são ignoradas.
 *
 * Não grava cadastro nenhum, e apaga o staging que criou.
 */
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execute, getPool, query } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import { verificarAntesDeAplicar } from "../src/lib/conexos/import-preflight";
import { montarDadosInconsistencias } from "../src/lib/conexos/planilha-inconsistencias";
import { gravarPlanilhaInconsistencias } from "../src/lib/conexos/planilha-inconsistencias";
import { unlink } from "node:fs/promises";

const ARQ = process.argv[2];
if (!ARQ) {
  console.error("uso: … verificar-inconsistencias-importacao.ts <arquivo.xlsx>");
  process.exit(1);
}

let falhas = 0;
const diga = (ok: boolean, texto: string, det = "") => {
  if (!ok) falhas++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${texto}${det ? `  — ${det}` : ""}`);
};

const novoImport = async (nome: string) => {
  const id = `imp-verif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, @p1, 'PRONTA', 'verificacao', 'verificar-inconsistencias')`,
    [id, nome],
  );
  return id;
};
const criados: string[] = [];

try {
  const id = await novoImport(ARQ.split(/[\\/]/).pop()!);
  criados.push(id);
  const leitura = await lerPlanilhaParaStaging(ARQ, id);
  console.log(`\n${leitura.totalLinhas} linhas lidas\n`);

  console.log("Conferência:");
  const t0 = Date.now();
  const pf = await verificarAntesDeAplicar(id);
  console.log(`  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  for (const it of pf.inconsistencias) {
    console.log(`\n  [${it.gravidade}] ${it.titulo}  (${it.linhas} linhas)`);
    console.log(`     → ${it.consequencia}`);
    for (const valor of it.valores ?? [])
      console.log(
        `       · ${valor.valor || "—"} | ${valor.linhas} linha(s) | ${valor.exemplos.join(", ")}${valor.nota ? ` | ${valor.nota}` : ""}`,
      );
  }
  console.log("");
  diga(pf.inconsistencias.length > 0, "a conferência devolve itens");
  diga(
    pf.inconsistencias.every((i) => i.titulo && i.consequencia && i.linhas > 0),
    "todo item tem título, consequência e linhas",
  );
  diga(!!pf.novos, "a conferência conta os cadastros novos", JSON.stringify(pf.novos));

  console.log("\nPlanilha de inconsistências:");
  const dados = await montarDadosInconsistencias(id);
  // A mesma geração da tela (1.1.13: no servidor, em lotes).
  const caminho = join(tmpdir(), `inconsistencias-verif-${Date.now()}.xlsx`);
  const bruto = join(tmpdir(), `inconsistencias-verif-${Date.now()}-bruto.xlsx`);
  await gravarPlanilhaInconsistencias(id, caminho, bruto);
  await unlink(bruto).catch(() => {});
  console.log(`  ${dados.linhas.length} linha(s) → ${caminho}`);
  diga(dados.linhas.length > 0, "a planilha traz linhas");
  diga(
    dados.linhas.every((linha, i) => i === 0 || dados.linhas[i - 1].linha < linha.linha),
    "as linhas vêm na ordem da planilha original",
  );
  diga(
    dados.linhas.every(
      (linha) => linha.problemas.length > 0 && linha.fazer.length === linha.problemas.length,
    ),
    "toda linha diz por que está na planilha",
  );

  // Relê a planilha GERADA pelo leitor da importação e compara com o original.
  const id2 = await novoImport("inconsistencias.xlsx");
  criados.push(id2);
  const releitura = await lerPlanilhaParaStaging(caminho, id2);
  diga(!releitura.erro, "o importador aceita a planilha gerada", releitura.erro ?? "");
  diga(
    releitura.totalLinhas === dados.linhas.length,
    "relida, tem o mesmo número de linhas",
    `${releitura.totalLinhas} × ${dados.linhas.length}`,
  );
  const relidas = await query<{ celulas: string }>(
    `select celulas from conexos_import_linhas where import_id = @p0 order by linha`,
    [id2],
  );
  let diferentes = 0;
  let exemplo = "";
  relidas.forEach((relida, i) => {
    const celulasLidas = dados.linhas[i]?.celulas ?? {};
    const celulasGravadas = JSON.parse(relida.celulas) as Record<string, string>;
    const chaves = new Set([...Object.keys(celulasLidas), ...Object.keys(celulasGravadas)]);
    for (const chave of chaves) {
      if ((celulasLidas[chave] ?? "") !== (celulasGravadas[chave] ?? "")) {
        diferentes++;
        exemplo ||= `linha ${dados.linhas[i]?.linha}, ${chave}: "${celulasLidas[chave] ?? ""}" → "${celulasGravadas[chave] ?? ""}"`;
      }
    }
  });
  diga(diferentes === 0, "cada célula relida é idêntica à original", exemplo);
} finally {
  for (const id of criados) await execute(`delete from conexos_import where id = @p0`, [id]);
  await (await getPool()).close();
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
