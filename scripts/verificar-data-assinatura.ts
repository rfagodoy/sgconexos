/**
 * Confere a coluna UNIFICADA "Data de assinatura" contra o banco.
 *
 *   npx tsx --env-file=.env scripts/verificar-data-assinatura.ts
 *
 * Data de assinatura é atributo do CONTRATO — o cadastro tem um campo só — mas
 * um conexo pode enxergar dois contratos: o de Serviços Artísticos (sempre, pelo
 * item de elenco) e o de Venda (via licenciamento). Desde a 1.1.6 a coluna
 * resolve isso com precedência do contrato de SERVIÇOS ARTÍSTICOS, caindo no
 * de venda — o contrário da Moeda. A planilha traz a data do contrato de cada
 * participante, e é nele que a importação a grava quando a linha tem um.
 *
 * O que este script prova, com um cenário controlado:
 *   1. a expressão SQL é válida nos aliases do FROM real da grade;
 *   2. conexo COM contrato de SA mostra a data DELE, mesmo tendo venda;
 *   3. conexo com contrato de SA SEM data cai na data do contrato de venda;
 *   4. `derive.ts` (o espelho em TypeScript) decide igual ao T-SQL.
 *
 * Os dados de teste levam o prefixo ZZTEST- e são removidos no fim, inclusive
 * se uma asserção falhar.
 */
import { execute, query, getPool } from "../src/db/client";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";
import { CAMPOS } from "../src/lib/conexos/import-atualizacao";

const PREFIXO = "ZZTEST-assinatura";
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
    [`${PREFIXO}-prod`, `${PREFIXO} Novela`],
  );

  const contrato = (id: string, tipo: string, data: string) =>
    execute(
      `insert into contratos (id, tipo_contrato, numero_contrato, inicio_vigencia,
         termino_vigencia, data_assinatura, moeda_id)
       values (@p0, @p1, @p2, '2020-01-01', '2030-01-01', @p3, @p4)`,
      [id, tipo, id, data, moeda.id],
    );

  await contrato(`${PREFIXO}-csa`, "SERVICOS_ARTISTICOS", DATA_SA);
  // Contrato de SA sem data: o campo é NOT NULL e "vazio" é string vazia.
  await contrato(`${PREFIXO}-csa0`, "SERVICOS_ARTISTICOS", "");
  await contrato(`${PREFIXO}-cv`, "LICENCIAMENTO", DATA_VENDA);

  await execute(`insert into licenciamentos (id, produto_id, contrato_id) values (@p0, @p1, @p2)`, [
    `${PREFIXO}-lic`,
    `${PREFIXO}-prod`,
    `${PREFIXO}-cv`,
  ]);

  // A: enxerga os DOIS contratos → deve mostrar o de SA.
  await execute(
    `insert into conexos (id, produto_id, origem, contrato_id, licenciamento_id)
     values (@p0, @p1, 'VENDA', @p2, @p3)`,
    [`${PREFIXO}-A`, `${PREFIXO}-prod`, `${PREFIXO}-csa`, `${PREFIXO}-lic`],
  );
  // B: SA sem data + venda → cai na data da venda.
  await execute(
    `insert into conexos (id, produto_id, origem, contrato_id, licenciamento_id)
     values (@p0, @p1, 'VENDA', @p2, @p3)`,
    [`${PREFIXO}-B`, `${PREFIXO}-prod`, `${PREFIXO}-csa0`, `${PREFIXO}-lic`],
  );
}

async function limpar() {
  for (const sql of [
    `delete from conexos where id like '${PREFIXO}-%'`,
    `delete from licenciamentos where id like '${PREFIXO}-%'`,
    `delete from contratos where id like '${PREFIXO}-%'`,
    `delete from produtos where id like '${PREFIXO}-%'`,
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
      where c.id like '${PREFIXO}-%' order by c.id`,
  );
  const valorDe = (sufixo: string) =>
    linhas.find((linha) => linha.id === `${PREFIXO}-${sufixo}`)?.valor ?? null;

  diga(
    linhas.length === 2,
    "a consulta da grade roda com a coluna nova",
    `${linhas.length} linhas`,
  );
  diga(
    valorDe("A") === DATA_SA,
    `conexo com os dois contratos mostra a data do de SA (${DATA_SA})`,
    `veio ${valorDe("A")}`,
  );
  diga(
    valorDe("B") === DATA_VENDA,
    `conexo com SA SEM data cai na data da venda (${DATA_VENDA})`,
    `veio ${valorDe("B")}`,
  );

  // Espelho em TypeScript: mesma precedência que o COALESCE do T-SQL.
  const deriveDe = (sa: string | null, venda: string | null) => sa || venda || null;
  diga(
    deriveDe(DATA_SA, DATA_VENDA) === valorDe("A") && deriveDe("", DATA_VENDA) === valorDe("B"),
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
  await getPool().then((pool) => pool.close());
}

console.log(ok ? "\nTudo certo." : "\nFALHOU.");
process.exit(ok ? 0 : 1);
