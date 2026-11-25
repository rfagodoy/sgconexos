// O recálculo do desfazer alcança exatamente quem usa o registro alterado (1.4.21).
//
//   npx tsx --env-file=.env scripts/verificar-escopo-desfazer.ts
//
// Para cada entidade do rastro: cria uma carga falsa cujo rastro "restaura" um
// campo para o valor que ele já tem, estraga as colunas calculadas de TODOS os
// conexos e desfaz. Só os conexos que usam o registro devem voltar ao valor certo.
import { query, execute, getPool } from "../src/db/client";
import { desfazerImportacaoCompleta } from "../src/lib/conexos/import-desfazer";
import { recalcularConexos } from "../src/lib/conexos/recalculo";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const cols = (
  await query<{ name: string }>(
    `select name from sys.columns where object_id = object_id('dbo.conexos')
       and (name like 'calc[_]%' or name like '%busca%') order by name`,
  )
).map((coluna) => `[${coluna.name}]`);
const SOMA = `binary_checksum(${cols.join(", ")})`;
const somas = async () =>
  new Map(
    (await query<{ id: string; s: number }>(`select id, ${SOMA} as s from conexos`)).map(
      (linha) => [linha.id, linha.s],
    ),
  );

await recalcularConexos({ tipo: "todos" });
const certo = await somas();

const CASOS: Array<{ entidade: string; tabela: string; pegar: string; usam: string }> = [
  { entidade: "conexo", tabela: "conexos", pegar: "id", usam: "c.id = @p0" },
  { entidade: "produto", tabela: "produtos", pegar: "produto_id", usam: "c.produto_id = @p0" },
  {
    entidade: "contratoSa",
    tabela: "contratos",
    pegar: "contrato_id",
    usam: `(c.contrato_id = @p0 or c.licenciamento_id in (select id from licenciamentos where contrato_id = @p0))`,
  },
  {
    entidade: "contratoVenda",
    tabela: "contratos",
    pegar: "(select l.contrato_id from licenciamentos l where l.id = conexos.licenciamento_id)",
    usam: `(c.contrato_id = @p0 or c.licenciamento_id in (select id from licenciamentos where contrato_id = @p0))`,
  },
  {
    entidade: "licenciamento",
    tabela: "licenciamentos",
    pegar: "licenciamento_id",
    usam: "c.licenciamento_id = @p0",
  },
  {
    entidade: "reexibicao",
    tabela: "reexibicoes",
    pegar: "reexibicao_id",
    usam: "c.reexibicao_id = @p0",
  },
  { entidade: "funcao", tabela: "funcoes", pegar: "funcao_id", usam: "c.funcao_id = @p0" },
  { entidade: "pessoa", tabela: "pessoas", pegar: "pessoa_id", usam: "c.pessoa_id = @p0" },
];

try {
  for (const caso of CASOS) {
    console.log(`\n${caso.entidade}`);
    // O registro menos usado: o escopo tem de ser bem menor que a tabela.
    const [reg] = await query<{ r: string; n: number }>(
      `select top 1 r, count(*) as n from (select ${caso.pegar} as r from conexos) x
        where r is not null group by r order by count(*), r`,
    );
    if (!reg) {
      console.log("  (sem registro deste tipo em uso na base — caso não exercitado)");
      continue;
    }
    const [col] = await query<{ name: string }>(
      `select top 1 name from sys.columns where object_id = object_id(@p0)
         and system_type_id = 231 and max_length <> -1 and name <> 'id' order by column_id`,
      [`dbo.${caso.tabela}`],
    );
    const [atual] = await query<{ v: string | null }>(
      `select [${col.name}] as v from ${caso.tabela} where id = @p0`,
      [reg.r],
    );
    const esperados = new Set(
      (await query<{ id: string }>(`select c.id from conexos c where ${caso.usam}`, [reg.r])).map(
        (conexo) => conexo.id,
      ),
    );

    const importId = `ZZTEST-escopo-${caso.entidade}`;
    await execute(`delete from conexos_import_alteracoes where import_id = @p0`, [importId]);
    await execute(`delete from conexos_import where id = @p0`, [importId]);
    await execute(
      `insert into conexos_import (id, arquivo_nome, total_linhas, status) values (@p0, 'zztest.xlsx', 0, 'APLICADA')`,
      [importId],
    );
    await execute(
      `insert into conexos_import_alteracoes (import_id, linha, entidade, tabela, registro_id, campo, valor_anterior, valor_novo)
       values (@p0, 1, @p1, @p2, @p3, @p4, @p5, @p5)`,
      [importId, caso.entidade, caso.tabela, reg.r, col.name, JSON.stringify(atual.v)],
    );

    // Estraga tudo: é o que revela QUEM o desfazer recalculou.
    await execute(`update conexos set ${cols.map((coluna) => `${coluna} = null`).join(", ")}`);
    const estragado = await somas();

    const resultado = await desfazerImportacaoCompleta(importId);
    const depois = await somas();

    let consertados = 0;
    let esperadosErrados = 0;
    let foraDoEscopo = 0;
    for (const [id, soma] of depois) {
      const ok = soma === certo.get(id);
      if (esperados.has(id)) {
        if (ok) consertados++;
        else esperadosErrados++;
      } else if (ok && certo.get(id) !== estragado.get(id)) foraDoEscopo++;
    }
    diga(
      esperadosErrados === 0 && consertados === esperados.size,
      `os ${esperados.size} conexo(s) que usam o registro foram recalculados (campo ${col.name})`,
      `${esperadosErrados} ficaram errados`,
    );
    diga(foraDoEscopo === 0, "nenhum conexo fora do escopo foi recalculado", String(foraDoEscopo));
    diga(
      Number(resultado.recalculados) === esperados.size,
      `recalculados = ${esperados.size}`,
      String(resultado.recalculados),
    );
    const [resto] = await query<{ imp: number; alt: number }>(
      `select (select count(*) from conexos_import where id = @p0) as imp,
              (select count(*) from conexos_import_alteracoes where import_id = @p0) as alt`,
      [importId],
    );
    diga(resto.imp === 0 && resto.alt === 0, "cabeçalho e rastro apagados", JSON.stringify(resto));
    const [volta] = await query<{ v: string | null }>(
      `select [${col.name}] as v from ${caso.tabela} where id = @p0`,
      [reg.r],
    );
    diga(volta.v === atual.v, "o campo restaurado manteve o valor");
  }
} finally {
  await recalcularConexos({ tipo: "todos" });
  const fim = await somas();
  let dif = 0;
  for (const [id, soma] of fim) if (soma !== certo.get(id)) dif++;
  console.log("");
  diga(
    dif === 0 && fim.size === certo.size,
    "no fim, a base está igual ao início",
    `${dif} diferentes`,
  );
  await getPool().then((pool) => pool.close());
}
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
