/**
 * Auditoria — mede o que a tela de Conexos baixa POR FORA da grade paginada.
 *
 *   npx tsx --env-file=.env scripts/medir-consultas.ts
 *
 * `listConexosPage` e companhia são server functions e exigem o contexto do
 * TanStack Start — não rodam em script solto. Aqui as consultas são as MESMAS
 * (colunas copiadas de produtos/pessoas/contratos actions.ts), medidas direto no
 * banco: é o custo do servidor, sem rede nem serialização do framework.
 *
 * Ver F7.1 da auditoria: a grade é paginada no servidor, mas `_app.conexos.tsx`
 * ainda chama useProdutos()/usePessoas()/useContratos(), que carregam tudo.
 */
import { query, getPool } from "../src/db/client";

const PRODUTO_COLS = `id, tipo_obra_id AS tipoObraId, titulo, numero_capitulos AS numeroCapitulos,
       data_inicio_gravacao AS dataInicioGravacao, data_fim_gravacao AS dataFimGravacao,
       data_inicio_exibicao AS dataInicioExibicao, data_fim_exibicao AS dataFimExibicao,
       total_pago_elenco AS totalPagoElenco, status`;
const ELENCO_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, pessoa_id AS pessoaId,
       funcao_id AS funcaoId, papel, fotos`;
const LIC_COLS = `id, produto_id AS produtoId, contrato_id AS contratoId, orcamento_id AS orcamentoId,
       ordem, data_base AS [dataBase], observacoes`;
const REEX_COLS = `id, produto_id AS produtoId, data, orcamento_id AS orcamentoId, ordem,
       data_base AS [dataBase], capitulos_reexibidos AS capitulosReexibidos, canal, horario, observacoes`;

const mb = (o: unknown) => (Buffer.byteLength(JSON.stringify(o)) / 1024 / 1024).toFixed(1) + " MB";

async function medir(rotulo: string, sql: string) {
  const t0 = performance.now();
  const r = await query<unknown>(sql);
  const ms = performance.now() - t0;
  console.log(
    `  ${rotulo.padEnd(34)} ${(ms / 1000).toFixed(2).padStart(6)}s   ${String(r.length).padStart(9)} linhas   ${mb(r).padStart(9)}`,
  );
  return { ms, bytes: Buffer.byteLength(JSON.stringify(r)) };
}

async function main() {
  const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
  console.log(`\nBase: ${n.toLocaleString("pt-BR")} conexos\n`);

  console.log("=== listProdutos() — 4 consultas, nenhuma com WHERE ===");
  let bytes = 0;
  let ms = 0;
  for (const [rot, sql] of [
    ["produtos", `SELECT ${PRODUTO_COLS} FROM produtos ORDER BY titulo`],
    ["elenco_items", `SELECT ${ELENCO_COLS} FROM elenco_items`],
    ["licenciamentos", `SELECT ${LIC_COLS} FROM licenciamentos`],
    ["reexibicoes", `SELECT ${REEX_COLS} FROM reexibicoes`],
  ] as const) {
    const r = await medir(rot, sql);
    bytes += r.bytes;
    ms += r.ms;
  }
  console.log(
    `  ${"TOTAL listProdutos()".padEnd(34)} ${(ms / 1000).toFixed(2).padStart(6)}s   ${" ".repeat(9)}          ${(bytes / 1024 / 1024).toFixed(1)} MB`,
  );

  console.log("\n=== os outros dois stores da mesma tela ===");
  await medir(
    "listPessoas()",
    `SELECT id, tipo_cadastro, nome, numero_identificacao FROM pessoas ORDER BY nome`,
  );
  await medir("listContratos()", `SELECT id, tipo_contrato, numero_contrato FROM contratos`);

  console.log("\n=== referência: agregados sobre a base inteira ===");
  await medir("SUM(calc_total_venda)", `select sum(calc_total_venda) as s from conexos`);
  await medir("COUNT(*)", `select count(*) as n from conexos`);
  await medir(
    "5 somas de uma vez",
    `select sum(calc_total_reex) a, sum(calc_total_venda) b, sum(calc_dc_original) c,
            sum(calc_dc_aberto) d, sum(calc_venda_elenco) e from conexos`,
  );

  await getPool().then((p) => p.close());
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
