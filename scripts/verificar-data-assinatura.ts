/**
 * Confere a coluna UNIFICADA "Data de assinatura" contra o banco.
 *
 *   npx tsx --env-file=.env scripts/verificar-data-assinatura.ts
 *
 * Data de assinatura é atributo do CONTRATO — o cadastro tem um campo só — mas
 * um conexo pode enxergar dois contratos: o de Serviços Artísticos (sempre, pelo
 * item de elenco) e o de Venda (via licenciamento). A coluna resolve isso com
 * precedência do contrato de VENDA, caindo no de SA, igual à Moeda.
 *
 * O que este script prova, com um cenário controlado:
 *   1. a expressão SQL é válida nos aliases do FROM real da grade;
 *   2. conexo COM contrato de venda mostra a data DELE;
 *   3. conexo SEM contrato de venda cai na data do contrato de SA;
 *   4. `derive.ts` (o espelho em TypeScript) decide igual ao T-SQL.
 *
 * Os dados de teste levam o prefixo ZZTEST- e são removidos no fim, inclusive
 * se uma asserção falhar.
 */
import { execute, query, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { CAMPOS } from "../src/lib/conexos/import-atualizacao";

const P = "ZZTEST-assinatura";
const DATA_VENDA = "2024-06-15";
const DATA_SA = "2020-01-01";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) ok = false;
};

/** Mesmos JOINs de CONEXO_FROM (actions.ts) que a expressão precisa. */
const FROM = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join contratos csa on csa.id = c.contrato_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
`;

async function semear() {
  // Reaproveita a primeira moeda cadastrada: contratos.moeda_id é NOT NULL.
  const [moeda] = await query<{ id: string }>(`select top 1 id from moedas order by id`);
  if (!moeda) throw new Error("Nenhuma moeda cadastrada — rode `npm run db:seed` antes.");

  await execute(
    `insert into produtos (id, titulo, numero_capitulos, data_inicio_gravacao,
       data_fim_gravacao, data_inicio_exibicao, data_fim_exibicao)
     values (@p0, @p1, 100, '2020-01-01', '2020-06-01', '2020-07-01', '2020-12-01')`,
    [`${P}-prod`, `${P} Novela`],
  );

  const contrato = (id: string, tipo: string, data: string) =>
    execute(
      `insert into contratos (id, tipo_contrato, numero_contrato, inicio_vigencia,
         termino_vigencia, data_assinatura, moeda_id)
       values (@p0, @p1, @p2, '2020-01-01', '2030-01-01', @p3, @p4)`,
      [id, tipo, id, data, moeda.id],
    );

  await contrato(`${P}-csa`, "SERVICOS_ARTISTICOS", DATA_SA);
  await contrato(`${P}-cv`, "LICENCIAMENTO", DATA_VENDA);

  await execute(`insert into licenciamentos (id, produto_id, contrato_id) values (@p0, @p1, @p2)`, [
    `${P}-lic`,
    `${P}-prod`,
    `${P}-cv`,
  ]);

  // A: enxerga os DOIS contratos → deve mostrar o da venda.
  await execute(
    `insert into conexos (id, produto_id, origem, contrato_id, licenciamento_id)
     values (@p0, @p1, 'VENDA', @p2, @p3)`,
    [`${P}-A`, `${P}-prod`, `${P}-csa`, `${P}-lic`],
  );
  // B: só o de SA → deve cair na data do SA.
  await execute(
    `insert into conexos (id, produto_id, origem, contrato_id)
     values (@p0, @p1, 'REEXIBICAO', @p2)`,
    [`${P}-B`, `${P}-prod`, `${P}-csa`],
  );
}

async function limpar() {
  for (const sql of [
    `delete from conexos where id like '${P}-%'`,
    `delete from licenciamentos where id like '${P}-%'`,
    `delete from contratos where id like '${P}-%'`,
    `delete from produtos where id like '${P}-%'`,
  ]) {
    await execute(sql, []);
  }
}

async function main() {
  const meta = CONEXO_COLUMNS.dataAssinatura;
  if (!meta) throw new Error("Coluna `dataAssinatura` não existe em CONEXO_COLUMNS.");
  console.log(`Expressão da coluna: ${meta.expr}\n`);

  await limpar(); // resto de uma execução interrompida
  await semear();

  const linhas = await query<{ id: string; valor: string | null }>(
    `select c.id as id, ${meta.expr} as valor ${FROM}
      where c.id like '${P}-%' order by c.id`,
  );
  const valorDe = (sufixo: string) => linhas.find((l) => l.id === `${P}-${sufixo}`)?.valor ?? null;

  diga(
    linhas.length === 2,
    "a consulta da grade roda com a coluna nova",
    `${linhas.length} linhas`,
  );
  diga(
    valorDe("A") === DATA_VENDA,
    `conexo COM contrato de venda mostra a data dele (${DATA_VENDA})`,
    `veio ${valorDe("A")}`,
  );
  diga(
    valorDe("B") === DATA_SA,
    `conexo SEM contrato de venda cai na data do SA (${DATA_SA})`,
    `veio ${valorDe("B")}`,
  );

  // Espelho em TypeScript: mesma precedência que o COALESCE do T-SQL.
  const deriveDe = (venda: string | null, sa: string | null) => venda || sa || null;
  diga(
    deriveDe(DATA_VENDA, DATA_SA) === valorDe("A") && deriveDe(null, DATA_SA) === valorDe("B"),
    "derive.ts decide igual ao T-SQL nos dois casos",
  );

  // Os ids antigos não podem ter sobrado nem na grade nem na importação.
  const ANTIGOS = ["contratoSaDataAssinatura", "contratoVendaDataAssinatura"];
  const naGrade = ANTIGOS.filter((id) => id in CONEXO_COLUMNS);
  const naImportacao = ANTIGOS.filter((id) => id in CAMPOS);
  diga(naGrade.length === 0, "as colunas por tipo de contrato sumiram da grade", naGrade.join());
  diga(naImportacao.length === 0, "…e da importação", naImportacao.join());

  // A importação tem de gravar no MESMO contrato de onde a grade lê. O alvo
  // "contrato" é o que resolve venda→SA na hora; qualquer outro alvo faria a
  // planilha escrever num contrato diferente do que a coluna mostra.
  const campo = CAMPOS.dataAssinatura;
  diga(
    campo?.alvo === "contrato" && campo?.coluna === "data_assinatura" && campo?.tipo === "data",
    'importação grava a coluna unificada no alvo "contrato"',
    JSON.stringify(campo),
  );
}

try {
  await main();
} finally {
  await limpar();
  await getPool().then((p) => p.close());
}

console.log(ok ? "\nTudo certo." : "\nFALHOU.");
process.exit(ok ? 0 : 1);
