/**
 * Confere as consultas de casamento da importação sobre uma planilha real:
 * lê para o staging, resolve chaves distintas de pessoa e títulos de produto, e
 * compara com o que já existe nos cadastros.
 *
 *   npx tsx --env-file=.env scripts/verificar-resolucao.ts <arquivo.xlsx>
 */
import { execute, query, getPool } from "../src/db/client";
import { lerPlanilhaParaStaging } from "../src/lib/conexos/import-streaming";
import {
  chavesDePessoa,
  titulosDeProduto,
  gravarMapa,
  aplicarMapa,
} from "../src/lib/conexos/import-resolver";

const arquivo = process.argv[2];
if (!arquivo) {
  console.error("uso: npx tsx --env-file=.env scripts/verificar-resolucao.ts <arquivo.xlsx>");
  process.exit(1);
}

const importId = `imp-res-${Date.now().toString(36)}`;
await execute(`insert into conexos_import (id, arquivo_nome, status) values (@p0, @p1, 'LENDO')`, [
  importId,
  arquivo.split(/[\\/]/).pop() ?? "carga.xlsx",
]);

const t0 = Date.now();
const leitura = await lerPlanilhaParaStaging(arquivo, importId);
console.log(
  `leitura: ${leitura.totalLinhas.toLocaleString("pt-BR")} linhas em ${((Date.now() - t0) / 1000).toFixed(1)}s\n`,
);

// ── Pessoas ────────────────────────────────────────────────────────────────
const tp = Date.now();
const pessoas = await chavesDePessoa(importId);
const pessoasExistentes = pessoas.filter((pessoa) => pessoa.existenteId);
const pessoasNovas = pessoas.filter((pessoa) => !pessoa.existenteId);
console.log(
  `pessoas: ${pessoas.length.toLocaleString("pt-BR")} chaves distintas em ${((Date.now() - tp) / 1000).toFixed(1)}s`,
);
console.log(`  já cadastradas ... ${pessoasExistentes.length.toLocaleString("pt-BR")}`);
console.log(`  a criar .......... ${pessoasNovas.length.toLocaleString("pt-BR")}`);
if (pessoasNovas[0])
  console.log(`  ex. nova ......... ${pessoasNovas[0].nome}  (chave: ${pessoasNovas[0].chave})`);
if (pessoasExistentes[0])
  console.log(
    `  ex. existente .... ${pessoasExistentes[0].nome} → ${pessoasExistentes[0].existenteId}`,
  );

// ── Produtos ───────────────────────────────────────────────────────────────
const tpr = Date.now();
const produtos = await titulosDeProduto(importId);
const prodExist = produtos.filter((produto) => produto.existenteId);
console.log(
  `\nprodutos: ${produtos.length.toLocaleString("pt-BR")} títulos distintos em ${((Date.now() - tpr) / 1000).toFixed(1)}s`,
);
console.log(`  já cadastrados ... ${prodExist.length.toLocaleString("pt-BR")}`);
console.log(`  a criar .......... ${(produtos.length - prodExist.length).toLocaleString("pt-BR")}`);

// ── Ida e volta do mapa: grava e aplica às linhas ──────────────────────────
const tm = Date.now();
// Simula ids finais: existentes mantêm o id; novos ganham um id sintético.
await gravarMapa(
  importId,
  "pessoa",
  pessoas.map(
    (pessoa) =>
      [pessoa.chave, pessoa.existenteId ?? `p-novo-${pessoa.chave.slice(0, 20)}`] as [
        string,
        string,
      ],
  ),
);
const atualizadas = await aplicarMapa(importId, "pessoa", "participante_chave", "r_pessoa_id");
console.log(
  `\nmapa: ${pessoas.length.toLocaleString("pt-BR")} pares gravados e aplicados a ` +
    `${atualizadas.toLocaleString("pt-BR")} linhas em ${((Date.now() - tm) / 1000).toFixed(1)}s`,
);

const [{ semPessoa }] = await query<{ semPessoa: number }>(
  `select count(*) as semPessoa from conexos_import_linhas
    where import_id = @p0 and participante_chave is not null and r_pessoa_id is null`,
  [importId],
);
console.log(
  Number(semPessoa) === 0
    ? "  ✓ toda linha com participante ficou com pessoa resolvida"
    : `  ✗ ${semPessoa} linhas com participante ficaram SEM pessoa resolvida`,
);

await execute(`delete from conexos_import where id = @p0`, [importId]);
await (await getPool()).close();
process.exit(Number(semPessoa) === 0 ? 0 : 1);
