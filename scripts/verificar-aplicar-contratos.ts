/**
 * Confere a etapa de CONTRATOS: casamento por número, merge por ordem das
 * linhas e deduplicação por conteúdo quando o número é "s/n".
 *
 *   npx tsx --env-file=.env scripts/verificar-aplicar-contratos.ts
 *
 * Usa linhas de staging sintéticas, montadas para exercitar cada regra.
 * Desfaz tudo ao final.
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";

const marcoTempo = new Date();
// Sufixo único por execução: sem isso o teste casaria com contratos deixados
// por uma execução anterior e mediria a coisa errada.
const SUF = Date.now().toString(36).slice(-5);

/**
 * Contratos criados/usados por UMA importação, via o mapa linha→contrato.
 * Isolar por `criado_em` não serve: todos os casos rodam dentro do mesmo
 * segundo e as janelas de tempo se sobrepõem, deixando o teste instável.
 */
const doImport = (importId: string) =>
  `c.id in (select valor from conexos_import_mapa where import_id = '${importId}'
              and tipo in ('contratoSaPorLinha','contratoVendaPorLinha'))`;

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function montar(importId: string, linhas: Array<Record<string, string>>) {
  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'teste', 'PRONTA')`,
    [importId],
  );
  let numeroLinha = 2;
  for (const celulas of linhas) {
    numeroLinha++;
    await execute(
      `insert into conexos_import_linhas
         (import_id, linha, produto, participante, funcao, origem_despesa, celulas)
       values (@p0, @p1, @p2, @p3, @p4, @p5, @p6)`,
      [
        importId,
        numeroLinha,
        celulas.produto ?? null,
        celulas.participante ?? null,
        celulas.funcao ?? null,
        // Origem é obrigatória e decide o lado do conexo; padrão de teste: Venda.
        celulas.origemDespesa ?? "Venda",
        JSON.stringify(celulas),
      ],
    );
  }
  await aplicarLookups(importId);
}

// ── Caso 1: merge por ordem — campo que só aparece numa linha POSTERIOR ────
console.log("Caso 1 — backfill: o Índice só chega na 2ª linha do mesmo contrato:");
const id1 = `imp-c1-${Date.now().toString(36)}`;
await montar(id1, [
  // 1ª linha: contrato SA 555-1 sem índice
  {
    produto: "Obra A",
    participante: "Pessoa A",
    numeroContrato: `555-${SUF}`,
    contratoSaPercReexibicao: "5",
  },
  // 2ª linha: MESMO contrato, agora com índice e observações
  {
    produto: "Obra A",
    participante: "Pessoa B",
    numeroContrato: `555-${SUF}`,
    contratoSaIndice: "IPC-A (IBGE)",
    contratoSaObservacoes: "veio depois",
  },
]);
const r1 = await aplicarContratos(id1);
const [c1] = await query<{
  n: number;
  indice: string | null;
  obs: string | null;
  perc: number | null;
}>(
  `select count(*) as n, max(indice_reajuste_id) as indice, max(observacoes) as obs,
          max(percentual_sobre_reexibicao) as perc
     from contratos c where ${doImport(id1)} and c.numero_contrato = @p0`,
  [`555-${SUF}`],
);
diga(r1.criados >= 1, "criou o contrato");
diga(Number(c1.n) === 1, "as duas linhas viraram UM contrato", `${c1.n} contratos`);
diga(!!c1.indice, "o Índice da 2ª linha foi preenchido no contrato", "ficou vazio");
diga(c1.obs === "veio depois", "as Observações da 2ª linha entraram", String(c1.obs));
diga(Number(c1.perc) === 5, "o % da 1ª linha foi preservado", String(c1.perc));

// ── Caso 2: "s/n" — contratos distintos NÃO podem se fundir ────────────────
console.log('\nCaso 2 — dois contratos de venda "s/n" com valores diferentes:');
const id2 = `imp-c2-${Date.now().toString(36)}`;
await montar(id2, [
  {
    produto: "Obra B",
    participante: "Pessoa C",
    contratoVendaInstrumento: "s/n",
    contratoVendaVendaBruta: "1000",
    contratoVendaPercVenda: "10",
  },
  {
    produto: "Obra B",
    participante: "Pessoa D",
    contratoVendaInstrumento: "s/n",
    contratoVendaVendaBruta: "9999",
    contratoVendaPercVenda: "20",
  },
]);
await aplicarContratos(id2);
const [c2] = await query<{ n: number }>(
  `select count(*) as n from contratos c
    where ${doImport(id2)} and c.tipo_contrato = 'VENDA' and c.numero_contrato = 's/n'`,
);
diga(Number(c2.n) === 2, 'os dois "s/n" viraram contratos SEPARADOS', `${c2.n} contrato(s)`);

// ── Caso 3: "s/n" idênticos DEVEM se fundir ────────────────────────────────
console.log('\nCaso 3 — dois "s/n" com o mesmo conteúdo:');
const id3 = `imp-c3-${Date.now().toString(36)}`;
await montar(id3, [
  {
    produto: "Obra C",
    participante: "P1",
    contratoVendaInstrumento: "s/n",
    contratoVendaVendaBruta: "500",
  },
  {
    produto: "Obra C",
    participante: "P2",
    contratoVendaInstrumento: "s/n",
    contratoVendaVendaBruta: "500",
  },
]);
const r3 = await aplicarContratos(id3);
console.log(`  (r3.criados = ${r3.criados})`);
const [c3] = await query<{ n: number }>(
  `select count(*) as n from contratos c
    where ${doImport(id3)} and c.tipo_contrato = 'VENDA' and c.numero_contrato = 's/n'`,
);
diga(Number(c3.n) === 1, "conteúdo igual deduplicou em UM contrato", `${c3.n} contrato(s)`);

// ── Caso 4: contrato JÁ cadastrado é reaproveitado só quando os campos batem ─
//
// Desde a 1.1.6 o número (e a contratada) não bastam: a linha que traz outra
// data de assinatura ganha um contrato próprio, e o cadastrado não é alterado.
// O contrato de teste é criado aqui, sem contratada, para o caso não depender
// do que houver no banco — a versão anterior pegava um contrato qualquer, e com
// a chave número + contratada da 1.1.5 ele deixou de casar.
console.log("\nCaso 4 — número que já existe no cadastro:");
const numExistente = `EXIST-${SUF}`;
const [moeda4] = await query<{ id: string }>(`select top 1 id from moedas order by id`);
await execute(
  `insert into contratos (id, tipo_contrato, numero_contrato, inicio_vigencia, termino_vigencia,
     data_assinatura, moeda_id, criado_em, atualizado_em)
   values (@p0, 'SERVICOS_ARTISTICOS', @p1, '', '', '2020-05-01', @p2, sysdatetimeoffset(), sysdatetimeoffset())`,
  [`c-${numExistente}`, numExistente, moeda4.id],
);
const id4 = `imp-c4-${Date.now().toString(36)}`;
await montar(id4, [
  {
    produto: "Obra D",
    participante: "P3",
    numeroContrato: numExistente,
    dataAssinatura: "2020-05-01",
  },
  { produto: "Obra D", participante: "P3b", numeroContrato: numExistente },
  {
    produto: "Obra D",
    participante: "P3c",
    numeroContrato: numExistente,
    dataAssinatura: "2021-07-01",
  },
]);
const r4 = await aplicarContratos(id4);
const [usos4] = await query<{ existente: number; novo: number }>(
  `select sum(case when m.valor = @p1 then 1 else 0 end) as existente,
          sum(case when m.valor <> @p1 then 1 else 0 end) as novo
     from conexos_import_mapa m where m.import_id = @p0 and m.tipo = 'contratoSaPorLinha'`,
  [id4, `c-${numExistente}`],
);
diga(
  Number(usos4.existente) === 2,
  `mesma data (e a linha sem data) reaproveitaram "${numExistente}"`,
  `${usos4.existente} linha(s)`,
);
diga(
  r4.criados === 1 && Number(usos4.novo) === 1,
  "a linha com OUTRA data ganhou um contrato próprio",
  `${r4.criados} criado(s), ${usos4.novo} linha(s)`,
);
const [ex4] = await query<{ d: string }>(
  `select data_assinatura as d from contratos where id = @p0`,
  [`c-${numExistente}`],
);
diga(ex4.d === "2020-05-01", "o contrato cadastrado não foi alterado", ex4.d);
await execute(`delete from contratos where id = @p0`, [`c-${numExistente}`]);

// ── Caso 5: partes do contrato ─────────────────────────────────────────────
console.log("\nCaso 5 — partes (contratante só na Venda):");
const id5 = `imp-c5-${Date.now().toString(36)}`;
await montar(id5, [
  {
    produto: "Obra E",
    participante: "P4",
    numeroContrato: `777-${SUF}`,
    contratoVendaInstrumento: "INSTR-777",
    contratante: "Cliente Comprador SA",
    contratada: "Produtora Tal Ltda",
  },
]);
await aplicarContratos(id5);
const papeis = await query<{ tipo_contrato: string; papel: string }>(
  `select c.tipo_contrato, p.papel from contrato_partes p
     join contratos c on c.id = p.contrato_id where ${doImport(id5)}`,
);
const saPapeis = papeis
  .filter((parte) => parte.tipo_contrato === "SERVICOS_ARTISTICOS")
  .map((parte) => parte.papel);
const vePapeis = papeis
  .filter((parte) => parte.tipo_contrato === "VENDA")
  .map((parte) => parte.papel);
diga(
  !saPapeis.includes("CONTRATANTE"),
  "o contratante NÃO foi para o contrato SA",
  saPapeis.join(","),
);
diga(
  vePapeis.includes("CONTRATANTE"),
  "o contratante foi para o contrato de Venda",
  vePapeis.join(","),
);
diga(saPapeis.includes("CONTRATADA"), "a contratada foi para o SA", saPapeis.join(","));

// ── Desfaz ─────────────────────────────────────────────────────────────────
await execute(
  `delete from contrato_partes where contrato_id in (select id from contratos where criado_em >= @p0)`,
  [marcoTempo],
);
await execute(`delete from contratos where criado_em >= @p0`, [marcoTempo]);
await execute(`delete from pessoas where criado_em >= @p0`, [marcoTempo]);
for (const tabela of ["funcoes", "tipos_obra", "orcamento", "moedas", "paises", "indices_reajuste"])
  await execute(`delete from ${tabela} where criado_em >= @p0`, [marcoTempo]);
await execute(`delete from conexos_import where criado_em >= @p0`, [marcoTempo]);

const [{ sobra }] = await query<{ sobra: number }>(
  `select count(*) as sobra from contratos where criado_em >= @p0`,
  [marcoTempo],
);
console.log(
  `\nbase restaurada: ${Number(sobra) === 0 ? "sim" : "NÃO (" + sobra + " contratos sobraram)"}`,
);

await (await getPool()).close();
process.exit(ok && Number(sobra) === 0 ? 0 : 1);
