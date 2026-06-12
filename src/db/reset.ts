/**
 * Apaga todos os dados de todas as tabelas.
 * Execute com: npm run db:reset
 */
import { db } from "./index";
import {
  conexosAudit,
  conexos,
  reexibicoes,
  licenciamentos,
  elencoItems,
  contratoPartes,
  contratos,
  produtos,
  pessoas,
  tiposSolicitacao,
  situacoesPagamento,
  origemDespesa,
  tiposObra,
  funcoes,
  paises,
  moedas,
  indicesReajuste,
  orcamento,
} from "./schema";

async function main() {
  console.log("=== Reset iniciado ===");

  // Ordem respeitando FKs: dependentes primeiro
  await db.delete(conexosAudit);
  await db.delete(conexos);
  await db.delete(reexibicoes);
  await db.delete(licenciamentos);
  await db.delete(elencoItems);
  await db.delete(contratoPartes);
  await db.delete(contratos);
  await db.delete(produtos);
  await db.delete(pessoas);
  await db.delete(tiposSolicitacao);
  await db.delete(situacoesPagamento);
  await db.delete(origemDespesa);
  await db.delete(tiposObra);
  await db.delete(funcoes);
  await db.delete(paises);
  await db.delete(moedas);
  await db.delete(indicesReajuste);
  await db.delete(orcamento);

  console.log("=== Banco zerado ===");
  process.exit(0);
}

main().catch((err) => {
  console.error("Reset falhou:", err);
  process.exit(1);
});
