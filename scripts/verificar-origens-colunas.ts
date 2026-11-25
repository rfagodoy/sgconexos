/**
 * Toda coluna da grade explica de onde vem?
 *
 *   npx tsx scripts/verificar-origens-colunas.ts
 *
 * `field-sources.ts` descreve, em português, a origem de cada coluna de Conexos.
 * O texto é bom e foi escrito para virar ajuda na tela — mas ficou anos SEM
 * NINGUÉM CONSUMIR, e por isso silenciosamente defasado: documentava ids que a
 * unificação de colunas tinha eliminado, e não documentava colunas novas.
 *
 * Agora que a grade mostra esse texto (ícone de informação no cabeçalho), a
 * defasagem vira erro visível — e este script a impede de voltar.
 *
 * A referência é `CONEXO_COLUMNS` (columns-sql.ts), não a lista montada na tela:
 * várias colunas são GERADAS (os campos de cadastro da Contratada saem de
 * `partePessoaCols`), e um extrator que leia o TSX por regex não as enxerga.
 * Foi esse engano que quase me fez apagar documentação boa.
 */
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { CONEXO_FIELD_SOURCES } from "../src/lib/conexos/field-sources";

/**
 * Colunas que não precisam de origem documentada.
 *
 * `id` é o próprio identificador; as `calc_*` do RF007 já têm explicação própria
 * (ícone de calculadora, com fórmula e condições) e repetir seria ruído.
 */
const DISPENSADAS = new Set(["id"]);

const CALCULADAS = new Set([
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "percCalculado",
  "valorPagarVendaElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "valorPagarReexibicaoParcial",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcEmAberto",
  "dcPagos",
  "tipoParticipacao",
]);

const colunas = Object.keys(CONEXO_COLUMNS);
const documentadas = Object.keys(CONEXO_FIELD_SOURCES);

const semOrigem = colunas.filter(
  (coluna) =>
    !DISPENSADAS.has(coluna) && !CALCULADAS.has(coluna) && !(coluna in CONEXO_FIELD_SOURCES),
);
const orfas = documentadas.filter((documentada) => !(documentada in CONEXO_COLUMNS));

console.log(`colunas em CONEXO_COLUMNS: ${colunas.length}`);
console.log(`ids documentados:          ${documentadas.length}\n`);

let ok = true;

if (semOrigem.length) {
  ok = false;
  console.error(`✗ ${semOrigem.length} coluna(s) SEM origem documentada:\n`);
  semOrigem.forEach((coluna) => console.error(`    ${coluna}`));
  console.error(`\n  Acrescente em src/lib/conexos/field-sources.ts.`);
} else {
  console.log("✓ toda coluna da grade tem origem documentada");
}

if (orfas.length) {
  ok = false;
  console.error(`\n✗ ${orfas.length} id(s) documentado(s) que NÃO são coluna:\n`);
  orfas.forEach((coluna) => console.error(`    ${coluna}`));
  console.error(`\n  Remova de field-sources.ts — a tela nunca mostrará esse texto.`);
} else {
  console.log("✓ todo id documentado corresponde a uma coluna");
}

process.exit(ok ? 0 : 1);
