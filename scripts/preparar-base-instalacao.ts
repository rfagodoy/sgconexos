/**
 * Prepara a base para INSTALAÇÃO: apaga os dados TRANSACIONAIS (pessoas,
 * contratos, produtos, conexos e seus filhos, mais o histórico de importação e
 * auditoria) e reinicia a numeração dos conexos. PRESERVA o que é configuração:
 * lookups (funções, situações, países, moedas, etc.), usuários, perfis,
 * preferências e definições de colunas de usuário.
 *
 *   npm run prep:instalacao -- <nome-do-banco>
 *
 * ⚠️ DESTRUTIVO e sem volta. Faça BACKUP antes. Exige digitar o nome do banco
 * como confirmação, para não rodar no banco errado.
 */
import { execute, query, getPool } from "../src/db/client";

// Ordem que respeita as FKs (RESTRICT em conexos→produtos/contratos/pessoas):
// conexos primeiro; produtos/contratos apagam seus filhos por ON DELETE CASCADE
// (elenco_items, licenciamentos, reexibicoes, contrato_partes).
const ENTIDADES = ["conexos", "produtos", "contratos", "pessoas"] as const;
// Logs/staging dos dados acima — sem valor num base novo, ficariam órfãos.
const HISTORICO = [
  "conexos_audit", // cascateia conexos_audit_arquivo
  "conexos_import", // cascateia linhas/mapa
  "conexos_import_alteracoes",
] as const;

const TABELAS_CONTAGEM = [
  "pessoas",
  "contratos",
  "produtos",
  "conexos",
  "contrato_partes",
  "elenco_items",
  "licenciamentos",
  "reexibicoes",
  "conexos_audit",
  "conexos_import",
] as const;

async function contar() {
  const linhas: Record<string, number> = {};
  for (const t of TABELAS_CONTAGEM) {
    const r = await query<{ n: number }>(`select count(*) as n from ${t}`);
    linhas[t] = Number(r[0]?.n ?? 0);
  }
  return linhas;
}

async function main() {
  const alvo = process.env.SQLSERVER_DATABASE ?? "";
  const confirmado = process.argv[2];
  if (!alvo) {
    console.error("SQLSERVER_DATABASE não definido no .env.");
    process.exit(1);
  }
  if (confirmado !== alvo) {
    console.error(
      `\n⚠️  Recusado: isto APAGA os dados transacionais de "${alvo}" e não tem volta.\n` +
        `Para confirmar:\n\n    npm run prep:instalacao -- ${alvo}\n`,
    );
    process.exit(1);
  }

  console.log(`\n=== Preparando "${alvo}" para instalação ===\n`);
  const antes = await contar();
  console.log("Antes:");
  for (const [t, n] of Object.entries(antes)) console.log(`  ${t}: ${n.toLocaleString("pt-BR")}`);

  // Histórico primeiro (não bloqueia nada), depois as entidades na ordem das FKs.
  for (const t of HISTORICO) {
    const n = await execute(`delete from ${t}`);
    console.log(`\n✓ ${t}: ${n} linha(s) apagada(s)`);
  }
  for (const t of ENTIDADES) {
    const n = await execute(`delete from ${t}`);
    console.log(`✓ ${t} (+ filhos em cascata): ${n} linha(s) apagada(s)`);
  }

  await execute(`ALTER SEQUENCE conexos_id_seq RESTART WITH 1`);
  console.log(`\n✓ Sequência conexos_id_seq reiniciada em 1`);

  const depois = await contar();
  console.log("\nDepois:");
  for (const [t, n] of Object.entries(depois)) console.log(`  ${t}: ${n.toLocaleString("pt-BR")}`);

  console.log("\n=== Base pronta. Preservados: lookups, usuários, perfis, preferências. ===");
  await (await getPool()).close();
  process.exit(0);
}

main().catch((e) => {
  console.error("falhou:", e);
  process.exit(1);
});
