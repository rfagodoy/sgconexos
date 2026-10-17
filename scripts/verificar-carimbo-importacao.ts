/**
 * A importação não mexe no carimbo de quem veio SEM MUDANÇA (1.2.2).
 *
 *   npx tsx --env-file=.env scripts/verificar-carimbo-importacao.ts
 *
 * Monta uma carga de atualização com duas linhas sobre conexos REAIS:
 *  1. a obra e o participante com o MESMO nome que já têm: nada muda, o rastro
 *     fica vazio e `atualizado_em` da obra e da pessoa continua o de antes, com
 *     a precisão inteira (é a versão da gravação condicional da grade);
 *  2. o participante de outro conexo com nome NOVO: o rastro registra, e a
 *     pessoa leva o carimbo da carga.
 * Depois desfaz, apaga o staging e devolve o carimbo da pessoa alterada.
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
// A 2ª cobaia renomeia a pessoa dela: tem de ser outra pessoa e outra obra.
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
  pessoaMuda: await carimbo("pessoas", muda.pessoa_id),
};

const importId = `imp-carimbo-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
   values (@p0, 'teste', 'PRONTA', 'verificacao', 'verificar-carimbo-importacao')`,
  [importId],
);
const linha = (n: number, conexoId: string, celulas: Record<string, string>) =>
  execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
     values (@p0, @p1, @p2, null, null, @p3)`,
    [importId, n, conexoId, JSON.stringify(celulas)],
  );
await linha(3, igual.id, { id: igual.id, produto: igual.titulo, participante: igual.nome });
const NOVO = `${muda.nome} (E2E carimbo)`;
await linha(4, muda.id, { id: muda.id, participante: NOVO });

await aplicarLookups(importId);
const r = await aplicarAtualizacoes(importId);

console.log("\nLinha igual ao banco");
const rastro = await query<{ registro_id: string; campo: string }>(
  `select registro_id, campo from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
diga(
  !rastro.some((a) => a.registro_id === igual.produto_id || a.registro_id === igual.pessoa_id),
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
  rastro.length === 1 && rastro[0].registro_id === muda.pessoa_id && rastro[0].campo === "nome",
  "o rastro tem só o nome novo",
  JSON.stringify(rastro),
);
diga(
  (await carimbo("pessoas", muda.pessoa_id)) !== antes.pessoaMuda,
  "a pessoa alterada leva o carimbo da carga",
);
diga(
  r.linhas === 2 && r.linhasAlteradas === 1 && r.camposAplicados === 1,
  "contagem: 2 linhas lidas, 1 alterada, 1 campo",
  JSON.stringify({ linhas: r.linhas, alteradas: r.linhasAlteradas, campos: r.camposAplicados }),
);

// ── Limpeza ─────────────────────────────────────────────────────────────────
await desfazerAtualizacoes(importId);
const [{ nome }] = await query<{ nome: string }>(`select nome from pessoas where id = @p0`, [
  muda.pessoa_id,
]);
diga(nome === muda.nome, "o desfazer devolve o nome", nome);
for (const t of [
  "conexos_import_alteracoes",
  "conexos_import_linhas",
  "conexos_import_pendencias",
  "conexos_import_mapa",
])
  await execute(`delete from ${t} where import_id = @p0`, [importId]);
await execute(`delete from conexos_import where id = @p0`, [importId]);
await execute(`update pessoas set atualizado_em = cast(@p1 as datetimeoffset) where id = @p0`, [
  muda.pessoa_id,
  antes.pessoaMuda,
]);
diga((await carimbo("pessoas", muda.pessoa_id)) === antes.pessoaMuda, "carimbo devolvido");

console.log(ok ? "\nTudo certo." : "\nHouve falha.");
await (await getPool()).close();
process.exit(ok ? 0 : 1);
