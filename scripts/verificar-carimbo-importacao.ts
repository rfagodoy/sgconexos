/**
 * A importação não mexe no carimbo de quem veio SEM MUDANÇA (1.2.2).
 *
 *   npx tsx --env-file=.env scripts/verificar-carimbo-importacao.ts
 *
 * Monta uma carga de atualização com duas linhas sobre conexos REAIS:
 *  1. a obra e o participante com o MESMO nome que já têm: nada muda, o rastro
 *     fica vazio e `atualizado_em` da obra e da pessoa continua o de antes, com
 *     a precisão inteira (é a versão da gravação condicional da grade);
 *  2. a obra de outro conexo com o número de capítulos NOVO: o rastro
 *     registra, e a obra leva o carimbo da carga.
 * Depois desfaz, apaga o staging e devolve o carimbo da obra alterada.
 *
 * Até a 1.4.25 o item 2 mudava o NOME do participante e esperava que o
 * cadastro da pessoa fosse renomeado. Desde a 1.3.0 nome diferente na coluna
 * Participante é troca de pessoa no conexo, e o cadastro não é renomeado: o
 * roteiro cobrava um comportamento que deixou de existir.
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

type Cobaia = { id: string; produto_id: string; titulo: string; pessoa_id: string; nome: string };
const COBAIA = `select top (1) c.id, c.produto_id, pr.titulo, c.pessoa_id, pe.nome
     from conexos c
     join produtos pr on pr.id = c.produto_id
     join pessoas pe on pe.id = c.pessoa_id
    where pr.titulo is not null and pe.nome is not null`;
const [igual] = await query<Cobaia>(`${COBAIA} order by c.id`);
// A 2ª cobaia muda a OBRA dela: tem de ser outra pessoa e outra obra.
const [muda] = igual
  ? await query<Cobaia>(`${COBAIA} and c.pessoa_id <> @p0 and c.produto_id <> @p1 order by c.id`, [
      igual.pessoa_id,
      igual.produto_id,
    ])
  : [];
const cobaias = [igual, muda];
if (!igual || !muda || igual.pessoa_id === muda.pessoa_id) {
  console.error("Base sem dois conexos com pessoas diferentes.", cobaias);
  process.exit(1);
}

const carimbo = async (tabela: string, id: string) =>
  (
    await query<{ c: string }>(
      `select cast(atualizado_em as varchar(40)) as c from ${tabela} where id = @p0`,
      [id],
    )
  )[0]?.c;
const antes = {
  produto: await carimbo("produtos", igual.produto_id),
  pessoaIgual: await carimbo("pessoas", igual.pessoa_id),
  obraMuda: await carimbo("produtos", muda.produto_id),
};
const [{ capitulos: capitulosAntes }] = await query<{ capitulos: number | null }>(
  `select numero_capitulos as capitulos from produtos where id = @p0`,
  [muda.produto_id],
);
const CAPITULOS_NOVOS = Number(capitulosAntes ?? 0) + 7;

const importId = `imp-carimbo-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
   values (@p0, 'teste', 'PRONTA', 'verificacao', 'verificar-carimbo-importacao')`,
  [importId],
);
const linha = (numeroLinha: number, conexoId: string, celulas: Record<string, string>) =>
  execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
     values (@p0, @p1, @p2, null, null, @p3)`,
    [importId, numeroLinha, conexoId, JSON.stringify(celulas)],
  );
await linha(3, igual.id, { id: igual.id, produto: igual.titulo, participante: igual.nome });
await linha(4, muda.id, { id: muda.id, numeroCapitulos: String(CAPITULOS_NOVOS) });

await aplicarLookups(importId);
const resultado = await aplicarAtualizacoes(importId);

console.log("\nLinha igual ao banco");
const rastro = await query<{ registro_id: string; campo: string }>(
  `select registro_id, campo from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
diga(
  !rastro.some(
    (alteracao) =>
      alteracao.registro_id === igual.produto_id || alteracao.registro_id === igual.pessoa_id,
  ),
  "nada da linha igual entra no rastro",
  JSON.stringify(rastro),
);
diga(
  (await carimbo("produtos", igual.produto_id)) === antes.produto,
  "a obra mantém o carimbo, com a precisão inteira",
  `${antes.produto} → ${await carimbo("produtos", igual.produto_id)}`,
);
diga(
  (await carimbo("pessoas", igual.pessoa_id)) === antes.pessoaIgual,
  "a pessoa mantém o carimbo",
  `${antes.pessoaIgual} → ${await carimbo("pessoas", igual.pessoa_id)}`,
);

console.log("\nLinha que muda");
diga(
  rastro.length === 1 &&
    rastro[0].registro_id === muda.produto_id &&
    rastro[0].campo === "numero_capitulos",
  "o rastro tem só o número de capítulos novo",
  JSON.stringify(rastro),
);
diga(
  (await carimbo("produtos", muda.produto_id)) !== antes.obraMuda,
  "a obra alterada leva o carimbo da carga",
);
diga(
  resultado.linhas === 2 && resultado.linhasAlteradas === 1 && resultado.camposAplicados === 1,
  "contagem: 2 linhas lidas, 1 alterada, 1 campo",
  JSON.stringify({
    linhas: resultado.linhas,
    alteradas: resultado.linhasAlteradas,
    campos: resultado.camposAplicados,
  }),
);

// ── Limpeza ─────────────────────────────────────────────────────────────────
await desfazerAtualizacoes(importId);
const [{ capitulos: capitulosDepois }] = await query<{ capitulos: number | null }>(
  `select numero_capitulos as capitulos from produtos where id = @p0`,
  [muda.produto_id],
);
diga(
  capitulosDepois === capitulosAntes,
  "o desfazer devolve o número de capítulos",
  `${capitulosAntes} → ${capitulosDepois}`,
);
for (const tabela of [
  "conexos_import_alteracoes",
  "conexos_import_linhas",
  "conexos_import_pendencias",
  "conexos_import_mapa",
])
  await execute(`delete from ${tabela} where import_id = @p0`, [importId]);
await execute(`delete from conexos_import where id = @p0`, [importId]);
await execute(`update produtos set atualizado_em = cast(@p1 as datetimeoffset) where id = @p0`, [
  muda.produto_id,
  antes.obraMuda,
]);
diga((await carimbo("produtos", muda.produto_id)) === antes.obraMuda, "carimbo devolvido");

console.log(ok ? "\nTudo certo." : "\nHouve falha.");
await (await getPool()).close();
process.exit(ok ? 0 : 1);
