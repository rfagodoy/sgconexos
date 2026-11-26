/**
 * Quais colunas de `conexos` são ESCRITA SEM VOLTA?
 *
 *   npx tsx --env-file=.env scripts/verificar-campos-sem-volta.ts
 *
 * F4.4 da auditoria: a importação aceita campos da planilha e grava, mas a grade
 * lê o RF007 materializado (`calc_*`) e o recálculo não usa aqueles campos como
 * insumo. O valor entra no banco e não volta para lugar nenhum.
 *
 * A classificação sai do SQL, não de palpite: uma coluna é LIDA se aparece como
 * `c.<coluna>` nas expressões da grade (`columns-sql.ts`) ou do recálculo, e é
 * ESCRITA se aparece no mapa de escrita de `actions.ts` ou no bulk insert da
 * importação.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { query, getPool } from "../src/db/client";

const RAIZ = process.cwd();
const ler = (caminho: string) => readFileSync(join(RAIZ, caminho), "utf8");

const sqlGrade = ler("src/lib/conexos/columns-sql.ts");
const sqlRecalc = ler("src/lib/conexos/recalculo.ts");
const sqlPagina = ler("src/lib/conexos/pagina.ts");
const actions = ler("src/lib/conexos/actions.ts");
const initSql = ler("src/db/init.sql");

// Colunas físicas declaradas em `conexos`.
const bloco = initSql.slice(initSql.indexOf("CREATE TABLE conexos ("));
const corpo = bloco.slice(0, bloco.indexOf("\n);"));
const colunas = [
  ...corpo.matchAll(/^\s{2}(\w+)\s+(?:NVARCHAR|FLOAT|BIT|INT|DATETIMEOFFSET|VARBINARY)/gm),
]
  .map((ocorrencia) => ocorrencia[1])
  .filter((coluna) => !coluna.startsWith("calc_") && coluna !== "id_ordem");

/**
 * Uma coluna é LIDA se aparece:
 *   • como `c.<coluna>` nas expressões da grade ou do recálculo;
 *   • como nome nu no mapa de `pagina.ts` (LEAN_EXPR usa `"custom_fields"`);
 *   • num JOIN de `actions.ts` (`on ts.id = c.tipo_solicitacao_id` — a coluna é
 *     lida para resolver o lookup, mesmo sem aparecer numa expressão).
 *
 * Sem a terceira regra o detector acusa como morto o que é chave de junção, e
 * sem a segunda acusa `custom_fields`, que a grade lê por JSON_VALUE.
 */
const lidoPor = (col: string) => {
  const comAlias = new RegExp(`\\bc\\.${col}\\b`);
  const nu = new RegExp(`"${col}"`);
  const onde: string[] = [];
  if (comAlias.test(sqlGrade)) onde.push("grade");
  if (comAlias.test(sqlRecalc)) onde.push("recálculo");
  if (comAlias.test(sqlPagina) || nu.test(sqlPagina)) onde.push("página");
  if (comAlias.test(actions)) onde.push("join/projeção");
  return onde;
};

/** Escrita: mapa de importação, mapa de edição de célula ou bulk insert. */
const importConexos = ler("src/lib/conexos/import-conexos.ts");
const escritoPor = (col: string) => {
  const onde: string[] = [];
  if (new RegExp(`"${col}"`).test(importConexos)) onde.push("importação");
  if (new RegExp(`\\["\\w+", "${col}"\\]`).test(actions)) onde.push("edição");
  return onde;
};

async function main() {
  console.log(`Colunas físicas em \`conexos\` (fora as calc_*): ${colunas.length}\n`);

  const semVolta: string[] = [];
  const lidas: Array<[string, string[]]> = [];

  for (const col of colunas) {
    const le = lidoPor(col);
    const escreve = escritoPor(col);
    if (le.length === 0 && escreve.length > 0) semVolta.push(col);
    else if (le.length > 0) lidas.push([col, le]);
  }

  console.log(`=== LIDAS de fato (${lidas.length}) ===`);
  for (const [coluna, onde] of lidas) console.log(`  ${coluna.padEnd(42)} ${onde.join(", ")}`);

  console.log(`\n=== ESCRITA SEM VOLTA (${semVolta.length}) ===`);
  console.log("(gravadas pela importação ou pela edição; nada lê de volta)\n");

  // Quantos registros já têm valor — é o que define se ainda dá para decidir
  // sem migração de dados.
  const sel = semVolta
    .map((coluna) => `sum(case when ${coluna} is not null then 1 else 0 end) as [${coluna}]`)
    .join(", ");
  const [preenchidas] = await query<Record<string, number>>(`select ${sel} from conexos`);
  const [{ total }] = await query<{ total: number }>(`select count(*) as total from conexos`);

  let comValor = 0;
  for (const coluna of semVolta) {
    const quantidade = Number(preenchidas[coluna] ?? 0);
    if (quantidade > 0) comValor++;
    console.log(
      `  ${coluna.padEnd(42)} ${String(quantidade).padStart(9)} de ${total.toLocaleString("pt-BR")}`,
    );
  }

  /**
   * Conhecidas e intencionais — não são escrita sem volta de verdade:
   *
   *   criado_em ............... infraestrutura; entra na projeção do registro
   *                             completo e na ordenação. O detector não a vê
   *                             porque a projeção usa o nome nu.
   *   empresa_contratada_id ... gravada pela importação e devolvida por
   *                             `getConexoById`. Saiu da GRADE quando a coluna
   *                             Contratada foi unificada e passou a vir das
   *                             partes do contrato — mas segue sendo o registro
   *                             de qual empresa foi contratada.
   *   dc_aberto ............... espelho antigo de `calc_dc_aberto`; fica vazio.
   */
  const CONHECIDAS = new Set(["criado_em", "empresa_contratada_id", "dc_aberto"]);
  const novas = semVolta.filter(
    (coluna) => !CONHECIDAS.has(coluna) && Number(preenchidas[coluna] ?? 0) > 0,
  );

  console.log(
    comValor === 0
      ? `\n✓ TODAS em zero — dá para decidir o destino sem migração de dados.`
      : `\n${comValor} com valor gravado (${[...CONHECIDAS].length} conhecidas e intencionais).`,
  );

  if (novas.length) {
    console.error(`\n✗ campo NOVO gravando sem ninguém ler: ${novas.join(", ")}`);
    console.error(
      `  Ou alguém passa a ler, ou a importação recusa com pendência\n` +
        `  (ver CAMPOS_RECUSADOS em import-conexos.ts).`,
    );
    await getPool().then((pool) => pool.close());
    process.exit(1);
  }
  console.log("✓ nenhum campo novo escrevendo para o vazio.");

  await getPool().then((pool) => pool.close());
  process.exit(0);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
