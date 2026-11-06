/**
 * Troca do participante de um conexo (1.3.0), sem navegador, sobre registros
 * REAIS do banco — e devolve tudo no fim.
 *
 *   npx tsx --env-file=.env scripts/verificar-troca-participante.ts
 *
 * Confere:
 *   1. a troca muda só os conexos pedidos, deixa o conexo pago de fora, não
 *      toca o cadastro de ninguém e não muda nenhum valor do RF007;
 *   2. o histórico registra de quem, para quem, motivo e quem fez, e a regra
 *      de conexos futuros nasce;
 *   3. a regeração devolve a troca ao conexo novo equivalente, e a regra vale
 *      para o conexo novo que não tinha troca (dentro de uma transação que é
 *      desfeita no fim);
 *   4. "Outro" sem descrição é recusado;
 *   5. o Contratado e/ou favorecido (1.4.13) segue as mesmas regras: troca só no
 *      conexo, aceita pessoa jurídica, não toca o contrato nem o participante, e
 *      passa pela importação e pela regeração.
 */
import { execute, getPool, query, withTransaction } from "../src/db/client";
import type { Sessao } from "../src/lib/auth/sessao";
import { CALC_PERSISTIDAS } from "../src/lib/conexos/columns-sql";
import { recalcularConexos } from "../src/lib/conexos/recalculo";
import {
  historicoTroca,
  previaTroca,
  reaplicarTrocas,
  trocarParticipante,
  trocasEmVigor,
} from "../src/lib/conexos/troca-participante";
import { trocarParticipanteSchema } from "../src/lib/conexos/troca-participante-entradas";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const sessao: Sessao = {
  userId: "verificacao",
  login: "verificar-troca",
  nome: "Verificação da troca",
  email: "",
  permissoes: new Set(),
  mustChangePassword: false,
};

// Três conexos de reexibição da MESMA reexibição, com elenco e pessoa.
const cobaias = await query<{
  id: string;
  pessoa_id: string;
  produto_id: string;
  reexibicao_id: string;
  elenco_item_id: string;
  situacao_pagamento_id: string | null;
  atualizado_em: string;
}>(
  // Em aberto: o teste marca um deles como pago; os que já são pagos não servem.
  `with abertos as (
     select c.* from conexos c
       left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
      where c.origem = 'REEXIBICAO' and c.pessoa_id is not null and c.elenco_item_id is not null
        and c.reexibicao_id is not null and upper(isnull(sp.nome, N'')) <> upper(N'Pago')
        and not exists (select 1 from conexos_trocas_participante t where t.conexo_id = c.id))
   select top 3 c.id, c.pessoa_id, c.produto_id, c.reexibicao_id, c.elenco_item_id,
          c.situacao_pagamento_id, convert(varchar(40), c.atualizado_em, 127) as atualizado_em
     from abertos c
    where c.reexibicao_id = (select top 1 reexibicao_id from abertos
                              group by reexibicao_id having count(*) >= 3 order by reexibicao_id)
    order by c.id_ordem`,
);
if (cobaias.length < 3) {
  console.error("Faltam cobaias: uma reexibição com 3 conexos nunca trocados.");
  process.exit(1);
}
const [a, b, pago] = cobaias;
const [nova] = await query<{ id: string; nome: string; atualizado_em: string }>(
  `select top 1 id, nome, convert(varchar(40), atualizado_em, 127) as atualizado_em
     from pessoas where id not in (@p0, @p1, @p2) and tipo_cadastro like 'PF_%' order by id`,
  [a.pessoa_id, b.pessoa_id, pago.pessoa_id],
);
const [situacaoPago] = await query<{ id: string }>(
  `select top 1 id from situacoes_pagamento where upper(nome) = upper(N'Pago')`,
);
const calcSql = Object.values(CALC_PERSISTIDAS)
  .map((m) => `convert(varchar(50), ${m.coluna}) as ${m.coluna}`)
  .join(", ");
const lerCalc = async (id: string) =>
  JSON.stringify((await query(`select ${calcSql} from conexos where id = @p0`, [id]))[0]);
const pessoaDe = async (id: string) =>
  (await query<{ p: string }>(`select pessoa_id as p from conexos where id = @p0`, [id]))[0]?.p;

console.log(`Conexos ${a.id}, ${b.id} e ${pago.id} (pago) → ${nova.nome}`);
const calcAntes = await lerCalc(a.id);
const ids = [a.id, b.id, pago.id];

try {
  if (situacaoPago)
    await execute(`update conexos set situacao_pagamento_id = @p1 where id = @p0`, [
      pago.id,
      situacaoPago.id,
    ]);

  console.log("\n1. A troca");
  const r = await trocarParticipante(
    {
      conexoIds: ids,
      alvo: "PARTICIPANTE",
      pessoaId: nova.id,
      motivo: "CESSAO",
      incluirPagos: false,
      conexosFuturos: true,
    },
    sessao,
  );
  diga(r.trocados === 2, "trocou os 2 conexos em aberto", JSON.stringify(r));
  diga(r.pagosFora === (situacaoPago ? 1 : 0), "o pago ficou de fora", String(r.pagosFora));
  diga((await pessoaDe(a.id)) === nova.id, "o conexo A agora é da pessoa nova");
  diga((await pessoaDe(pago.id)) === pago.pessoa_id, "o pago continua com quem era");
  diga((await lerCalc(a.id)) === calcAntes, "nenhum valor do RF007 mudou");
  const [pessoaDepois] = await query<{ atualizado_em: string }>(
    `select convert(varchar(40), atualizado_em, 127) as atualizado_em from pessoas where id = @p0`,
    [nova.id],
  );
  diga(pessoaDepois.atualizado_em === nova.atualizado_em, "o cadastro da pessoa não foi tocado");

  console.log("\n2. O histórico");
  const h = await historicoTroca(a.id);
  diga(h?.trocas.length === 1, "uma troca no histórico do conexo", String(h?.trocas.length));
  diga(h?.trocas[0]?.motivo === "Cessão de direitos", "com o motivo", h?.trocas[0]?.motivo);
  diga(h?.trocas[0]?.para === nova.nome, "para a pessoa nova", h?.trocas[0]?.para);
  diga(h?.trocas[0]?.quem === sessao.nome, "e quem fez", h?.trocas[0]?.quem);
  diga(!!h?.original && h.original !== nova.nome, "o original é a pessoa do elenco", h?.original);
  diga(
    (h?.regras.length ?? 0) === 1,
    "a regra de conexos futuros nasceu",
    String(h?.regras.length),
  );

  console.log("\n2b. Importação num conexo JÁ trocado");
  const importId = `imp-troca-${Date.now().toString(36)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'teste.xlsx', 'PRONTA', @p1, @p2)`,
    [importId, sessao.login, sessao.nome],
  );
  // A planilha traz o participante de ANTES da troca (já resolvido).
  await execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, celulas, r_pessoa_id)
     values (@p0, 3, @p1, @p2, @p3)`,
    [
      importId,
      a.id,
      JSON.stringify({ id: a.id, participante: "Participante antigo" }),
      a.pessoa_id,
    ],
  );
  const { aplicarAtualizacoes } = await import("../src/lib/conexos/import-atualizacao");
  await aplicarAtualizacoes(importId);
  diga((await pessoaDe(a.id)) === nova.id, "o conexo mantém a pessoa da troca registrada");
  const avisos = await query<{ mensagem: string }>(
    `select mensagem from conexos_import_pendencias where import_id = @p0 and campo = 'participante'`,
    [importId],
  );
  diga(
    avisos.length === 1 && /Participante mantido/.test(avisos[0].mensagem),
    "e a linha vira um aviso",
    JSON.stringify(avisos),
  );
  for (const t of [
    "conexos_import_pendencias",
    "conexos_import_alteracoes",
    "conexos_import_linhas",
  ])
    await execute(`delete from ${t} where import_id = @p0`, [importId]);
  await execute(`delete from conexos_import where id = @p0`, [importId]);

  console.log("\n3. A regeração (numa transação desfeita no fim)");
  await withTransaction(async (tx) => {
    const antigas = await trocasEmVigor(tx, a.produto_id, "REEXIBICAO", a.reexibicao_id);
    diga(antigas.size >= 2, "as trocas em vigor são lidas antes de apagar", String(antigas.size));
    // O conexo novo de A, como a regeração cria: mesma linha de elenco e
    // reexibição, com a pessoa do ELENCO.
    const [elenco] = await tx.query<{ pessoa_id: string }>(
      `select pessoa_id from elenco_items where id = @p0`,
      [a.elenco_item_id],
    );
    const novoId = `9${Date.now()}`;
    await tx.execute(
      `insert into conexos (id, produto_id, origem, criado_em, elenco_item_id, pessoa_id, reexibicao_id)
       values (@p0, @p1, 'REEXIBICAO', sysdatetimeoffset(), @p2, @p3, @p4)`,
      [novoId, a.produto_id, a.elenco_item_id, elenco.pessoa_id, a.reexibicao_id],
    );
    // E um conexo novo SEM troca anterior (outra linha de elenco inexistente),
    // com a pessoa original: é a regra que o troca.
    const novoSemTroca = `8${Date.now()}`;
    await tx.execute(
      `insert into conexos (id, produto_id, origem, criado_em, pessoa_id)
       values (@p0, @p1, 'REEXIBICAO', sysdatetimeoffset(), @p2)`,
      [novoSemTroca, a.produto_id, a.pessoa_id],
    );
    const trocados = await reaplicarTrocas(
      tx,
      a.produto_id,
      [
        {
          id: novoId,
          elencoItemId: a.elenco_item_id,
          origem: "REEXIBICAO",
          reexibicaoId: a.reexibicao_id,
          pessoaId: elenco.pessoa_id,
        },
        {
          id: novoSemTroca,
          elencoItemId: null,
          origem: "REEXIBICAO",
          reexibicaoId: null,
          pessoaId: a.pessoa_id,
        },
      ],
      antigas,
      { login: sessao.login, nome: sessao.nome },
    );
    const [p1] = await tx.query<{ p: string }>(
      `select pessoa_id as p from conexos where id = @p0`,
      [novoId],
    );
    const [p2] = await tx.query<{ p: string }>(
      `select pessoa_id as p from conexos where id = @p0`,
      [novoSemTroca],
    );
    diga(p1.p === nova.id, "o conexo novo equivalente recebeu a troca de volta", p1.p);
    diga(p2.p === nova.id, "a regra valeu para o conexo novo sem troca", p2.p);
    diga(trocados.length === 2, "os dois foram registrados no histórico", String(trocados.length));
    throw new Error("__desfaz__");
  }).catch((e) => {
    if (!(e instanceof Error) || e.message !== "__desfaz__") throw e;
  });

  console.log("\n4. Validação");
  const sem = trocarParticipanteSchema.safeParse({
    conexoIds: [a.id],
    pessoaId: nova.id,
    motivo: "OUTRO",
    incluirPagos: false,
    conexosFuturos: false,
  });
  diga(!sem.success, '"Outro" sem descrição é recusado');

  console.log("\n5. O Contratado e/ou favorecido");
  const [pj] = await query<{ id: string }>(
    `select top (1) id from pessoas where tipo_cadastro like 'PJ_%' and id <> @p0 order by id`,
    [nova.id],
  );
  const [dadosA] = await query<{ contrato_id: string | null; licenciamento_id: string | null }>(
    `select contrato_id, licenciamento_id from conexos where id = @p0`,
    [a.id],
  );
  const partes = () =>
    query(
      `select cp.id, cp.pessoa_id from contrato_partes cp where cp.contrato_id = @p0 order by cp.id`,
      [dadosA.contrato_id ?? ""],
    );
  const favorecidoDe = async (id: string) =>
    (
      await query<{ f: string | null }>(
        `select favorecido_pessoa_id as f from conexos where id = @p0`,
        [id],
      )
    )[0]?.f ?? null;
  const partesAntes = JSON.stringify(await partes());
  const participanteAntes = await pessoaDe(a.id);
  const [contratadoAntes] = await previaTroca([a.id], "CONTRATADO");
  const rc = await trocarParticipante(
    {
      conexoIds: [a.id, pago.id],
      alvo: "CONTRATADO",
      pessoaId: pj.id,
      motivo: "CESSAO",
      incluirPagos: false,
      conexosFuturos: true,
    },
    sessao,
  );
  diga(
    rc.trocados === 1 && rc.pagosFora === 1,
    "troca o aberto e deixa o pago de fora",
    JSON.stringify(rc),
  );
  diga((await favorecidoDe(a.id)) === pj.id, "aceita pessoa jurídica");
  diga((await favorecidoDe(b.id)) === null, "o outro conexo não muda");
  diga((await pessoaDe(a.id)) === participanteAntes, "o participante não muda");
  diga(JSON.stringify(await partes()) === partesAntes, "o contrato não muda");
  const hc = await historicoTroca(a.id, "CONTRATADO");
  diga(
    hc?.trocas.length === 1,
    "o histórico do contratado registra a troca",
    JSON.stringify(hc?.trocas),
  );
  const hp = await historicoTroca(a.id, "PARTICIPANTE");
  diga(hp?.trocas.length === h?.trocas.length, "e não se mistura com o do participante");
  diga(
    (await previaTroca([a.id], "CONTRATADO"))[0]?.pessoaId === pj.id,
    "a prévia lê o favorecido",
  );

  console.log("\n5b. Contratado pela importação");
  const impC = `imp-trc-${Date.now().toString(36)}`;
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'teste.xlsx', 'PRONTA', @p1, @p2)`,
    [impC, sessao.login, sessao.nome],
  );
  for (const [linha, id] of [
    [3, a.id],
    [4, b.id],
  ] as const)
    await execute(
      `insert into conexos_import_linhas (import_id, linha, conexo_id, celulas, r_empresa_id)
       values (@p0, @p1, @p2, @p3, @p4)`,
      [impC, linha, id, JSON.stringify({ id, contratada: "Outra empresa" }), nova.id],
    );
  const { aplicarAtualizacoes: aplicar } = await import("../src/lib/conexos/import-atualizacao");
  await aplicar(impC);
  diga((await favorecidoDe(a.id)) === pj.id, "conexo já trocado mantém a troca registrada");
  const avisosC = await query<{ mensagem: string }>(
    `select mensagem from conexos_import_pendencias where import_id = @p0 and campo = 'contratada'`,
    [impC],
  );
  diga(
    /Contratado mantido/.test(avisosC[0]?.mensagem ?? ""),
    "e vira um aviso",
    JSON.stringify(avisosC),
  );
  diga((await favorecidoDe(b.id)) === nova.id, "conexo nunca trocado troca só naquela linha");
  const trocaImp = await query<{ alvo: string; motivo: string }>(
    `select alvo, motivo from conexos_trocas_participante where import_id = @p0`,
    [impC],
  );
  diga(
    trocaImp.length === 1 &&
      trocaImp[0].alvo === "CONTRATADO" &&
      trocaImp[0].motivo === "IMPORTACAO",
    "com motivo Importação no histórico",
    JSON.stringify(trocaImp),
  );
  diga(JSON.stringify(await partes()) === partesAntes, "o contrato continua sem mudar");
  for (const t of [
    "conexos_import_pendencias",
    "conexos_import_alteracoes",
    "conexos_import_linhas",
  ])
    await execute(`delete from ${t} where import_id = @p0`, [impC]);
  await execute(`delete from conexos_import where id = @p0`, [impC]);

  console.log("\n5c. Contratado na regeração (numa transação desfeita no fim)");
  await withTransaction(async (tx) => {
    const antigas = await trocasEmVigor(
      tx,
      a.produto_id,
      "REEXIBICAO",
      a.reexibicao_id,
      "CONTRATADO",
    );
    const novoId = `7${Date.now()}`;
    await tx.execute(
      `insert into conexos (id, produto_id, origem, criado_em, elenco_item_id, pessoa_id, reexibicao_id, contrato_id, licenciamento_id)
       values (@p0, @p1, 'REEXIBICAO', sysdatetimeoffset(), @p2, @p3, @p4, @p5, @p6)`,
      [
        novoId,
        a.produto_id,
        a.elenco_item_id,
        a.pessoa_id,
        a.reexibicao_id,
        dadosA.contrato_id,
        dadosA.licenciamento_id,
      ],
    );
    // Conexo novo, do mesmo contrato, sem troca anterior: quem o troca é a regra.
    const novoSemTroca = `6${Date.now()}`;
    await tx.execute(
      `insert into conexos (id, produto_id, origem, criado_em, pessoa_id, contrato_id, licenciamento_id)
       values (@p0, @p1, 'REEXIBICAO', sysdatetimeoffset(), @p2, @p3, @p4)`,
      [novoSemTroca, a.produto_id, a.pessoa_id, dadosA.contrato_id, dadosA.licenciamento_id],
    );
    await reaplicarTrocas(
      tx,
      a.produto_id,
      [
        {
          id: novoId,
          elencoItemId: a.elenco_item_id,
          origem: "REEXIBICAO",
          reexibicaoId: a.reexibicao_id,
        },
        { id: novoSemTroca, elencoItemId: null, origem: "REEXIBICAO", reexibicaoId: null },
      ],
      antigas,
      { login: sessao.login, nome: sessao.nome },
      "CONTRATADO",
    );
    const lerFav = async (id: string) =>
      (
        await tx.query<{ f: string | null }>(
          `select favorecido_pessoa_id as f from conexos where id = @p0`,
          [id],
        )
      )[0]?.f;
    diga((await lerFav(novoId)) === pj.id, "o conexo novo equivalente recebeu a troca de volta");
    if (contratadoAntes?.pessoaId) {
      diga((await lerFav(novoSemTroca)) === pj.id, "a regra valeu para o conexo novo sem troca");
    } else {
      console.log("  · cobaia sem contratada no contrato: a regra não tem de quem trocar");
    }
    throw new Error("__desfaz__");
  }).catch((e) => {
    if (!(e instanceof Error) || e.message !== "__desfaz__") throw e;
  });
} catch (e) {
  diga(false, "o teste quebrou", e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  // Devolve tudo como estava.
  for (const c of cobaias)
    await execute(
      `update conexos set pessoa_id = @p1, situacao_pagamento_id = @p2, favorecido_pessoa_id = null,
              atualizado_em = convert(datetimeoffset(3), @p3, 127)
        where id = @p0`,
      [c.id, c.pessoa_id, c.situacao_pagamento_id, c.atualizado_em],
    );
  await execute(
    `delete from conexos_trocas_participante where conexo_id in (select value from openjson(@p0))`,
    [JSON.stringify(ids)],
  );
  await execute(
    `delete from regras_troca_participante where produto_id = @p0 and criado_por = @p1`,
    [a.produto_id, sessao.login],
  );
  await execute(`delete from conexos_audit where usuario = @p0`, [sessao.login]);
  await recalcularConexos({ tipo: "conexos", ids });
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
  await (await getPool()).close();
}
process.exit(falhas ? 1 : 0);
