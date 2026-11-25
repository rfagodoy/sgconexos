/**
 * Confere que o JOIN DIFERIDO da grade de Conexos devolve EXATAMENTE as mesmas
 * linhas, na mesma ordem, que o caminho direto — e mede as duas.
 *
 *   npx tsx --env-file=.env scripts/verificar-paginacao.ts
 *
 * O caminho rápido escolhe a página lendo só `conexos` pelo índice
 * `ix_conexos_ordem`, e só depois junta as 20 tabelas e calcula as colunas. É
 * uma reescrita de consulta, então o que precisa ser garantido é EQUIVALÊNCIA:
 * mesma página, mesma ordem, em vários offsets e ordenações.
 */
import { query, getPool } from "../src/db/client";
import { CONEXO_COLUMNS, buildApplies } from "../src/lib/conexos/columns-sql";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};

// Mesmos JOINs de CONEXO_FROM (actions.ts).
const JOINS = `
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join pessoas ec on ec.id = c.empresa_contratada_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join orcamento ocl on ocl.id = lic.orcamento_id
  left join orcamento ocr on ocr.id = rx.orcamento_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join tipos_solicitacao ts on ts.id = c.tipo_solicitacao_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join paises ptr on ptr.id = c.territorio_exibicao_id
  left join moedas msa on msa.id = csa.moeda_id
  left join paises psa on psa.id = csa.pais_origem_id
  left join indices_reajuste isa on isa.id = csa.indice_reajuste_id
  left join moedas mcv on mcv.id = cv.moeda_id
  left join paises pcv on pcv.id = cv.pais_origem_id
  left join indices_reajuste icv on icv.id = cv.indice_reajuste_id`;

const VISIVEIS = [
  "id",
  "produto",
  "participante",
  "funcao",
  "origemDespesa",
  "situacao",
  "papel",
  "numeroContrato",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "dcOriginal",
  "valorLiquidoRepasse",
];
const SEL = VISIVEIS.map((id) => `${CONEXO_COLUMNS[id].expr} as [${id}]`).join(", ");
const APPLIES = buildApplies(VISIVEIS);
const TAM = 50;

const direto = (ordem: string, off: number) =>
  `select ${SEL} from conexos c ${JOINS}${APPLIES} ${ordem} ` +
  `offset ${off} rows fetch next ${TAM} rows only`;

const diferido = (ordem: string, off: number) =>
  `select ${SEL} from (select c.id from conexos c ${ordem} ` +
  `offset ${off} rows fetch next ${TAM} rows only) k join conexos c on c.id = k.id ` +
  `${JOINS}${APPLIES} ${ordem}`;

const medir = async (sql: string) => {
  await query(sql);
  const inicio = Date.now();
  for (let i = 0; i < 3; i++) await query(sql);
  return (Date.now() - inicio) / 3 / 1000;
};

// Ordenações que o caminho rápido aceita: só colunas cruas de `conexos`.
const ORDENS: Array<[string, string]> = [
  ["padrão (id_ordem, id)", "order by c.id_ordem, c.id"],
  ["papel asc", "order by case when c.papel is null then 1 else 0 end, c.papel asc, c.id"],
  [
    "variacao desc",
    "order by case when c.variacao is null then 1 else 0 end, c.variacao desc, c.id",
  ],
];

const [{ n }] = await query<{ n: number }>(`select count(*) as n from conexos`);
const total = Number(n);
console.log(`${total.toLocaleString("pt-BR")} conexos, páginas de ${TAM}\n`);

for (const [nome, ordem] of ORDENS) {
  console.log(`ORDEM: ${nome}`);
  for (const off of [0, 1, 25_000, 100_000, Math.max(total - TAM, 0)]) {
    const linhasDireto = await query<Record<string, unknown>>(direto(ordem, off));
    const linhasDiferido = await query<Record<string, unknown>>(diferido(ordem, off));
    const mesmas = JSON.stringify(linhasDireto) === JSON.stringify(linhasDiferido);
    diga(
      mesmas,
      `offset ${off.toLocaleString("pt-BR")}: ${linhasDireto.length} linha(s) idênticas`,
      `direto=${linhasDireto.map((linha) => linha.id).join(",")} x diferido=${linhasDiferido.map((linha) => linha.id).join(",")}`,
    );
  }
  console.log("");
}

console.log("TEMPOS (ordem padrão)");
for (const off of [0, 25_000, 100_000, Math.max(total - TAM, 0)]) {
  const tempoDireto = await medir(direto(ORDENS[0][1], off));
  const tempoDiferido = await medir(diferido(ORDENS[0][1], off));
  const ganho = tempoDireto / tempoDiferido;
  console.log(
    `  offset ${String(off.toLocaleString("pt-BR")).padStart(9)}   ` +
      `direto ${tempoDireto.toFixed(3)}s   diferido ${tempoDiferido.toFixed(3)}s   ${ganho.toFixed(0)}x`,
  );
}

await (await getPool()).close();
process.exit(ok ? 0 : 1);
