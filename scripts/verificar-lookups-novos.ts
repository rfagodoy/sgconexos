/**
 * Exercita os caminhos de CRIAÇÃO e de RECUSA da etapa de lookups, com linhas
 * de staging sintéticas (a carga sintética usa só lookups já cadastrados).
 *
 *   npx tsx --env-file=.env scripts/verificar-lookups-novos.ts
 *
 * Desfaz tudo ao final.
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarLookups } from "../src/lib/conexos/import-apply";

const TABELAS = ["funcoes", "tipos_obra", "orcamento", "moedas", "paises", "indices_reajuste"];
const contar = async () => {
  const contagens: Record<string, number> = {};
  for (const tabela of TABELAS) {
    const [{ n }] = await query<{ n: number }>(`select count(*) as n from ${tabela}`);
    contagens[tabela] = Number(n);
  }
  return contagens;
};

async function montarStaging(importId: string, linhas: Array<Record<string, string>>) {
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
        // Origem é obrigatória: decide se a linha registra licenciamento ou
        // reexibição (ver aplicarProdutos). Padrão de teste: Venda.
        celulas.origemDespesa ?? "Venda",
        JSON.stringify(celulas),
      ],
    );
  }
}

// Arredondado para baixo, ao segundo: `criado_em` é gravado sem os
// milissegundos, e um cadastro criado no mesmo segundo do marco ficava ANTES
// dele. A limpeza do fim não o achava, e ele sobrava na base para fazer a
// próxima rodada falhar ("criou 0 funções", porque já existia).
const marcoTempo = new Date(Math.floor(Date.now() / 1000) * 1000 - 1000);

// Restos de uma rodada interrompida: com eles na base, os lookups "novos"
// casam com os existentes e nada é criado.
const NOMES_DE_TESTE: Record<string, string[]> = {
  funcoes: ["Contrarregra-Chefe", "Sonoplasta-Mor"],
  tipos_obra: ["Documentário Especial", "Minissérie XY"],
  orcamento: ["Orçamento Teste 9000"],
  moedas: ["Dólar Canadense"],
  paises: ["Nárnia"],
  indices_reajuste: ["IGP-Teste"],
};
for (const [tabela, nomes] of Object.entries(NOMES_DE_TESTE))
  for (const nome of nomes) await execute(`delete from ${tabela} where nome = @p0`, [nome]);
await execute(`delete from conexos_import where arquivo_nome = 'teste' and id like 'imp-t%'`);
const antes = await contar();
let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

// ── Caso 1: lookups NOVOS, com "Considerar função" informado ───────────────
console.log("Caso 1 — lookups novos, com Considerar função:");
const id1 = `imp-t1-${Date.now().toString(36)}`;
await montarStaging(id1, [
  {
    produto: "Obra Inédita ZZ",
    participante: "Fulano de Teste",
    funcao: "Contrarregra-Chefe",
    considerarFuncao: "Direção/criação",
    tipoObra: "Documentário Especial",
    orcamento: "Orçamento Teste 9000",
    moeda: "Dólar Canadense",
    contratoVendaPais: "Nárnia",
    // Índice vem pelo contrato de SERVIÇOS ARTÍSTICOS: contrato de Venda não
    // tem índice de reajuste, e a coluna correspondente não é mais reconhecida.
    contratoSaIndice: "IGP-Teste",
    territorioExibicao: "Brasil",
  },
]);
const r1 = await aplicarLookups(id1);
const dep1 = await contar();
diga(r1.funcoesSemConsiderar.length === 0, "não recusou");
diga(
  (dep1.funcoes ?? 0) - antes.funcoes === 1,
  "criou 1 função",
  `${dep1.funcoes - antes.funcoes}`,
);
diga(dep1.tipos_obra - antes.tipos_obra === 1, "criou 1 tipo de obra");
diga(dep1.orcamento - antes.orcamento === 1, "criou 1 orçamento");
diga(dep1.moedas - antes.moedas === 1, "criou 1 moeda");
diga(dep1.paises - antes.paises === 1, "criou 1 país (do contrato)");
diga(dep1.indices_reajuste - antes.indices_reajuste === 1, "criou 1 índice");

const [{ terr }] = await query<{ terr: number }>(
  `select count(*) as terr from conexos_import_mapa where import_id = @p0 and tipo = 'territorio'`,
  [id1],
);
diga(Number(terr) === 1, "território casou com país existente (Brasil), sem criar");

const [{ consid }] = await query<{ consid: string | null }>(
  `select top 1 JSON_VALUE(extra, '$.considerar') as consid from funcoes where criado_em >= @p0`,
  [marcoTempo],
);
diga(consid === "DIRECAO_CRIACAO", "função nasceu classificada", String(consid));

// ── Caso 2: função NOVA sem "Considerar função" → recusa ───────────────────
console.log("\nCaso 2 — função nova SEM Considerar função:");
const antes2 = await contar();
const id2 = `imp-t2-${Date.now().toString(36)}`;
await montarStaging(id2, [
  {
    produto: "Outra Obra",
    participante: "Beltrano",
    funcao: "Sonoplasta-Mor",
    tipoObra: "Minissérie XY",
  },
]);
const r2 = await aplicarLookups(id2);
const dep2 = await contar();
diga(
  r2.funcoesSemConsiderar.includes("Sonoplasta-Mor"),
  "recusou apontando a função",
  JSON.stringify(r2.funcoesSemConsiderar),
);
diga(dep2.funcoes === antes2.funcoes, "não criou a função", `${dep2.funcoes} x ${antes2.funcoes}`);
diga(
  dep2.tipos_obra === antes2.tipos_obra,
  "não criou NADA (recusa é tudo-ou-nada)",
  `tipos_obra ${dep2.tipos_obra} x ${antes2.tipos_obra}`,
);

// ── Desfaz ─────────────────────────────────────────────────────────────────
for (const tabela of TABELAS)
  await execute(`delete from ${tabela} where criado_em >= @p0`, [marcoTempo]);
await execute(`delete from conexos_import where id in (@p0, @p1)`, [id1, id2]);
const final = await contar();
const voltou = TABELAS.every((tabela) => final[tabela] === antes[tabela]);
console.log(`\nbase restaurada: ${voltou ? "sim" : "NÃO"}`);

await (await getPool()).close();
process.exit(ok && voltou ? 0 : 1);
