/**
 * Apaga todos os dados de todas as tabelas (SQL Server).
 * Execute com: npm run db:reset
 */
import { execute, getPool } from "./client";

// Ordem respeitando FKs: dependentes primeiro.
const TABLES_IN_ORDER = [
  "conexos_audit",
  "conexos",
  "reexibicoes",
  "licenciamentos",
  "elenco_items",
  "contrato_partes",
  "contratos",
  "produtos",
  "pessoas",
  "tipos_solicitacao",
  "situacoes_pagamento",
  "origem_despesa",
  "tipos_obra",
  "funcoes",
  "paises",
  "moedas",
  "indices_reajuste",
  "orcamento",
];

async function main() {
  // Trava contra apagar o banco errado. `db:reset` faz DELETE em todas as
  // tabelas e NÃO tem volta — um .env apontando para produção + este comando =
  // perda total. Exige que o operador digite o nome do banco como confirmação:
  //   npm run db:reset -- <nome-do-banco>
  const alvo = process.env.SQLSERVER_DATABASE ?? "";
  const confirmado = process.argv[2];
  if (!alvo) {
    console.error("Recusado: SQLSERVER_DATABASE não está definido no .env.");
    process.exit(1);
  }
  if (confirmado !== alvo) {
    console.error(
      `\n⚠️  Recusado: este comando APAGA TODOS OS DADOS do banco "${alvo}" e não tem volta.\n` +
        `Para confirmar, rode:\n\n    npm run db:reset -- ${alvo}\n`,
    );
    process.exit(1);
  }

  console.log(`=== Reset iniciado em "${alvo}" ===`);

  for (const tabela of TABLES_IN_ORDER) {
    await execute(`DELETE FROM ${tabela}`);
  }
  // Reinicia a sequence de ids de conexos.
  await execute(`ALTER SEQUENCE conexos_id_seq RESTART WITH 1`);

  console.log("=== Banco zerado ===");
  await (await getPool()).close();
  process.exit(0);
}

main().catch((err) => {
  console.error("Reset falhou:", err);
  process.exit(1);
});
