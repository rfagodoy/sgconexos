/**
 * Confere a etapa de PRODUTOS: criação da obra, elenco/licenciamentos/
 * reexibições apenas para produtos NOVOS, e deduplicação por conteúdo.
 *
 *   npx tsx --env-file=.env scripts/verificar-aplicar-produtos.ts
 *
 * Cada caso é escopado pelo próprio import_id (nunca por janela de tempo — os
 * casos rodam dentro do mesmo segundo e as janelas se sobrepõem). Desfaz tudo
 * ao final pelo import_id, não por `criado_em`.
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarPessoas, aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarContratos } from "../src/lib/conexos/import-contratos";
import { aplicarProdutos } from "../src/lib/conexos/import-produtos";

const SUF = Date.now().toString(36).slice(-5);
const criados: string[] = [];
let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

async function rodar(sufixo: string, linhas: Array<Record<string, string>>) {
  const importId = `imp-pr${sufixo}-${SUF}`;
  criados.push(importId);
  await execute(
    `insert into conexos_import (id, arquivo_nome, status) values (@p0, 'teste', 'PRONTA')`,
    [importId],
  );
  let numeroLinha = 2;
  for (const celulas of linhas) {
    numeroLinha++;
    await execute(
      `insert into conexos_import_linhas
         (import_id, linha, produto, participante, funcao, empresa_contratada,
          participante_chave, origem_despesa, celulas)
       values (@p0, @p1, @p2, @p3, @p4, null, @p5, @p6, @p7)`,
      [
        importId,
        numeroLinha,
        celulas.produto ?? null,
        celulas.participante ?? null,
        celulas.funcao ?? null,
        celulas.participante ? `nome:${celulas.participante.toLowerCase()}` : null,
        // Origem é obrigatória e decide QUAL entidade a linha registra:
        // licenciamento (Venda) ou reexibição (Reexibição). Padrão: Venda.
        celulas.origemDespesa ?? "Venda",
        JSON.stringify(celulas),
      ],
    );
  }
  await aplicarLookups(importId);
  await aplicarPessoas(importId);
  await aplicarContratos(importId);
  return { importId, r: await aplicarProdutos(importId) };
}

const doImport = (id: string) =>
  `p.id in (select valor from conexos_import_mapa where import_id = '${id}' and tipo = 'produtoNovo')`;

// ── Caso 1: produto novo com elenco, licenciamento e reexibição ────────────
console.log("Caso 1 — obra nova, com elenco/licenciamento/reexibição:");
const base = {
  produto: `Obra Nova ${SUF}`,
  tipoObra: "Novela",
  numeroCapitulos: "120",
  totalPagoElenco: "1000000",
  funcao: "Ator",
  numeroContrato: `SA-${SUF}`,
  contratoVendaInstrumento: `INS-${SUF}`,
  ordem: "88022004",
  origemDespesa: "Venda",
};
const c1 = await rodar("1", [
  { ...base, participante: `Ator Um ${SUF}` },
  { ...base, participante: `Ator Dois ${SUF}` },
]);
diga(c1.r.criados === 1, "criou 1 produto", `${c1.r.criados}`);
diga(c1.r.elenco === 2, "criou 2 itens de elenco (um por linha)", `${c1.r.elenco}`);
diga(
  c1.r.licenciamentos === 1,
  "as 2 linhas deduplicaram em 1 licenciamento",
  `${c1.r.licenciamentos}`,
);
// Linha de VENDA não registra reexibição: a importação espelha o cadastro do
// produto, onde um conexo pertence a um lado só.
diga(c1.r.reexibicoes === 0, "linha de venda NÃO criou reexibição", `${c1.r.reexibicoes}`);
diga(
  c1.r.linhasComProduto === 2,
  "as 2 linhas ficaram com produto resolvido",
  `${c1.r.linhasComProduto}`,
);

// O "Total pago ao elenco" da linha (1.000.000) não vai para a obra desde a
// 1.3.0 — é do conexo, gravado em `import-conexos.ts` (ver o Caso 7).
const [p1] = await query<{ cap: number; tipo: string | null }>(
  `select p.numero_capitulos as cap, p.tipo_obra_id as tipo
     from produtos p where ${doImport(c1.importId)}`,
);
diga(Number(p1.cap) === 120, "número de capítulos veio da 1ª linha", String(p1.cap));
diga(!!p1.tipo, "tipo de obra foi vinculado", "ficou nulo");

const [{ semLinha }] = await query<{ semLinha: number }>(
  `select count(*) as semLinha from conexos_import_linhas
    where import_id = @p0 and (r_elenco_item_id is null or r_licenciamento_id is null
      or r_reexibicao_id is not null)`,
  [c1.importId],
);
diga(
  Number(semLinha) === 0,
  "toda linha de venda ficou com elenco e licenciamento, e SEM reexibição",
  `${semLinha} incompleta(s)`,
);

// ── Caso 2: obra JÁ cadastrada não ganha elenco, mas ganha a reexibição ────
//
// Até a 1.1.5 a linha que caía numa obra já cadastrada entrava SEM
// reexibição, e a grade mostrava vazias a data da reexibição, a ordem e as
// observações. Desde a 1.1.6 a reexibição da linha é registrada. A data usa o
// sufixo da execução para não casar com uma reexibição que já exista.
console.log("\nCaso 2 — obra que já existe no cadastro:");
const [{ tituloExistente }] = await query<{ tituloExistente: string }>(
  `select top 1 titulo as tituloExistente from produtos order by criado_em`,
);
const c2 = await rodar("2", [
  {
    produto: tituloExistente,
    participante: `Ator Tres ${SUF}`,
    funcao: "Ator",
    numeroContrato: `SA2-${SUF}`,
    ordem: `999-${SUF}`,
    origemDespesa: "Reexibição",
    dataReexibicao: "2024-03-01",
  },
]);
diga(
  c2.r.criados === 0,
  `reaproveitou "${tituloExistente}" sem criar`,
  `${c2.r.criados} criado(s)`,
);
diga(c2.r.elenco === 0, "NÃO criou item de elenco", `${c2.r.elenco}`);
diga(
  c2.r.licenciamentos === 0,
  "linha de reexibição não criou licenciamento",
  `${c2.r.licenciamentos}`,
);
diga(c2.r.reexibicoes === 1, "registrou a reexibição da linha (1.1.6)", `${c2.r.reexibicoes}`);
diga(
  c2.r.linhasComProduto === 1,
  "mas a linha ficou apontando para a obra",
  `${c2.r.linhasComProduto}`,
);

// ── Caso 3: sem Tipo de obra → produto nasce sem tipo ──────────────────────
console.log("\nCaso 3 — obra nova SEM tipo de obra:");
const c3 = await rodar("3", [
  { produto: `Obra Sem Tipo ${SUF}`, participante: `Ator Quatro ${SUF}`, numeroCapitulos: "8" },
]);
const [p3] = await query<{ tipo: string | null; cap: number }>(
  `select p.tipo_obra_id as tipo, p.numero_capitulos as cap from produtos p where ${doImport(c3.importId)}`,
);
diga(c3.r.criados === 1, "criou o produto mesmo assim");
diga(p3.tipo === null, "nasceu sem tipo de obra (NULL)", String(p3.tipo));
diga(Number(p3.cap) === 8, "capítulos preservados", String(p3.cap));

// ── Caso 4: reexibições diferentes NÃO deduplicam ─────────────────────────
console.log("\nCaso 4 — duas datas de reexibição diferentes:");
const b4 = {
  produto: `Obra Reex ${SUF}`,
  funcao: "Ator",
  numeroContrato: `SA4-${SUF}`,
  origemDespesa: "Reexibição",
};
const c4 = await rodar("4", [
  { ...b4, participante: `Ator Cinco ${SUF}`, dataReexibicao: "2024-01-10" },
  { ...b4, participante: `Ator Seis ${SUF}`, dataReexibicao: "2024-06-20" },
]);
diga(c4.r.reexibicoes === 2, "viraram 2 reexibições separadas", `${c4.r.reexibicoes}`);

// ── Caso 5: mesmo título com capítulos diferentes vira DUAS obras (1.1.6) ──
console.log("\nCaso 5 — mesmo título, capítulos diferentes:");
const b5 = { produto: `Obra Capitulos ${SUF}`, funcao: "Ator", tipoObra: "Novela" };
const c5 = await rodar("5", [
  { ...b5, participante: `Ator Sete ${SUF}`, numeroCapitulos: "66" },
  { ...b5, participante: `Ator Oito ${SUF}`, numeroCapitulos: "220" },
  { ...b5, participante: `Ator Nove ${SUF}`, numeroCapitulos: "66" },
  { ...b5, participante: `Ator Dez ${SUF}` },
]);
diga(c5.r.criados === 2, "criou 2 obras com o mesmo título", `${c5.r.criados}`);
const l5 = await query<{ linha: number; cap: number }>(
  `select l.linha, p.numero_capitulos as cap
     from conexos_import_linhas l join produtos p on p.id = l.r_produto_id
    where l.import_id = @p0 order by l.linha`,
  [c5.importId],
);
diga(
  l5.map((linha) => Number(linha.cap)).join(",") === "66,220,66,66",
  "cada linha ficou na obra com os SEUS capítulos (a vazia, na primeira)",
  l5.map((linha) => linha.cap).join(","),
);

// ── Caso 6: capítulos FRACIONADOS (migração 024) ───────────────────────────
// Era INT e arredondava: 2,2863 virava 2 e mudava o valor da Reexibição
// Parcial – Obra (diagnóstico de 09/10/2026, "José do Egito – O Filme").
console.log("\nCaso 6 — capítulos fracionados:");
const b6 = { produto: `Obra Fracao ${SUF}`, funcao: "Ator", tipoObra: "Novela" };
const c6 = await rodar("6", [
  { ...b6, participante: `Ator Onze ${SUF}`, numeroCapitulos: "2,28633333333333" },
  { ...b6, participante: `Ator Doze ${SUF}`, numeroCapitulos: "2,7" },
]);
diga(c6.r.criados === 2, "2,2863… e 2,7 viraram 2 obras (não se juntaram)", `${c6.r.criados}`);
const l6 = await query<{ cap: string }>(
  `select convert(varchar(50), p.numero_capitulos) as cap
     from conexos_import_linhas l join produtos p on p.id = l.r_produto_id
    where l.import_id = @p0 order by l.linha`,
  [c6.importId],
);
diga(
  l6.map((linha) => linha.cap).join(",") === "2.2863333333,2.7000000000",
  "gravou com as casas (até 10), sem arredondar para inteiro",
  l6.map((linha) => linha.cap).join(","),
);
// Reimportar a MESMA obra encontra a existente — a leitura do banco e a da
// planilha normalizam o decimal do mesmo jeito.
const c6b = await rodar("6b", [
  { ...b6, participante: `Ator Treze ${SUF}`, numeroCapitulos: "2,28633333333333" },
]);
diga(
  c6b.r.criados === 0,
  "a mesma obra fracionada, reimportada, não é criada de novo",
  `${c6b.r.criados}`,
);

// ── Caso 7: insumos do CONEXO não desdobram cadastro (1.3.0) ──────────────
// Total pago ao elenco era campo da obra e Capítulos reexibidos, da
// reexibição: linhas com valores diferentes viravam obras e reexibições
// diferentes. Desde a migração 036 são do conexo, e o cadastro é um só.
console.log("\nCaso 7 — Total pago e Capítulos reexibidos diferentes por linha:");
const b7 = {
  produto: `Obra Insumos ${SUF}`,
  funcao: "Ator",
  tipoObra: "Novela",
  numeroCapitulos: "40",
  numeroContrato: `SA7-${SUF}`,
  origemDespesa: "Reexibição",
  dataReexibicao: "2024-03-15",
};
const c7 = await rodar("7", [
  {
    ...b7,
    participante: `Ator Quatorze ${SUF}`,
    totalPagoElenco: "1000",
    capitulosReexibidos: "3",
  },
  { ...b7, participante: `Ator Quinze ${SUF}`, totalPagoElenco: "2000", capitulosReexibidos: "7" },
]);
diga(c7.r.criados === 1, "uma obra só, apesar do Total pago diferente", `${c7.r.criados}`);
diga(
  c7.r.reexibicoes === 1,
  "uma reexibição só, apesar dos Capítulos diferentes",
  `${c7.r.reexibicoes}`,
);

// ── Desfaz ────────────────────────────────────────────────────────────────
// Usa APENAS os mapas de "novo": os mapas de resolução (`pessoa`, `funcao`,
// `produto`…) apontam também para registros que JÁ existiam, e apagar por eles
// destruiria cadastro bom. A primeira versão deste script fazia isso e só não
// causou estrago porque uma FK barrou o DELETE.
for (const id of criados) {
  const novos = (tipo: string) =>
    `select valor from conexos_import_mapa where import_id = '${id}' and tipo = '${tipo}'`;
  const chaves = (tipo: string) =>
    `select chave from conexos_import_mapa where import_id = '${id}' and tipo = '${tipo}'`;

  for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"])
    await execute(`delete from ${tabela} where produto_id in (${novos("produtoNovo")})`);
  // Licenciamento/reexibição registrados em obra que JÁ existia (1.1.6) não
  // saem pelo produto — saem pelo próprio mapa.
  await execute(`delete from licenciamentos where id in (${novos("licNovo")})`);
  await execute(`delete from reexibicoes where id in (${novos("reexNovo")})`);
  await execute(`delete from produtos where id in (${novos("produtoNovo")})`);
  await execute(`delete from contrato_partes where contrato_id in (${novos("contratoNovo")})`);
  await execute(`delete from contratos where id in (${novos("contratoNovo")})`);
  await execute(`delete from pessoas where id in (${novos("pessoaNova")})`);
  for (const tabela of [
    "funcoes",
    "tipos_obra",
    "orcamento",
    "moedas",
    "paises",
    "indices_reajuste",
  ])
    await execute(
      `delete from ${tabela} where id in (${chaves("lookupNovo")}
         intersect select chave from conexos_import_mapa
          where import_id = '${id}' and tipo = 'lookupNovo' and valor = '${tabela}')`,
    );
  await execute(`delete from conexos_import where id = @p0`, [id]);
}

const [{ sobra }] = await query<{ sobra: number }>(
  `select count(*) as sobra from produtos where titulo like @p0`,
  [`%${SUF}%`],
);
console.log(
  `\nbase restaurada: ${Number(sobra) === 0 ? "sim" : `NÃO (${sobra} produto(s) sobraram)`}`,
);

await (await getPool()).close();
process.exit(ok && Number(sobra) === 0 ? 0 : 1);
