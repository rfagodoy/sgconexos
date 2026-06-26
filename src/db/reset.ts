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
  console.log("=== Reset iniciado ===");

  for (const t of TABLES_IN_ORDER) {
    await execute(`DELETE FROM ${t}`);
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
