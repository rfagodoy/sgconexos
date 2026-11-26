/**
 * Confere que `src/db/seed-config.sql` corresponde a `src/db/lookups-padrao.ts`.
 *
 *   npm run check:seed-config
 *
 * Existe porque o SQL é gerado, mas fica versionado (o `db-setup.mjs` da
 * instalação precisa dele pronto, sem TypeScript). Sem esta conferência, mexer
 * em `lookups-padrao.ts` e esquecer de regerar entregaria ao cliente uma
 * configuração DIFERENTE da que roda em desenvolvimento — e o sintoma
 * apareceria só no cálculo, semanas depois.
 *
 * Não toca no banco: compara arquivo com arquivo.
 */
import { existsSync, readFileSync } from "node:fs";
import { gerarSeedConfigSql, CAMINHO_SEED_CONFIG } from "./gerar-seed-config";

const { sql: esperado, total } = gerarSeedConfigSql();

if (!existsSync(CAMINHO_SEED_CONFIG)) {
  console.error(`✗ ${CAMINHO_SEED_CONFIG} não existe. Rode: npm run gen:seed-config`);
  process.exit(1);
}

// Normaliza a quebra de linha: o arquivo pode ter sido salvo com CRLF no
// Windows, e isso não é divergência de conteúdo.
const norm = (texto: string) => texto.replace(/\r\n/g, "\n");
const atual = norm(readFileSync(CAMINHO_SEED_CONFIG, "utf8"));

if (atual === norm(esperado)) {
  console.log(`✓ seed-config.sql em dia (${total} itens).`);
  process.exit(0);
}

// Mostra a PRIMEIRA linha divergente — basta para achar o que mudou.
const linhasAtuais = atual.split("\n");
const linhasEsperadas = norm(esperado).split("\n");
const i = linhasAtuais.findIndex((linha, idx) => linha !== linhasEsperadas[idx]);
console.error("✗ seed-config.sql está DESATUALIZADO em relação a lookups-padrao.ts.");
if (i >= 0) {
  console.error(`  primeira divergência na linha ${i + 1}:`);
  console.error(`    arquivo:  ${linhasAtuais[i] ?? "(fim do arquivo)"}`);
  console.error(`    esperado: ${linhasEsperadas[i] ?? "(fim do arquivo)"}`);
} else {
  console.error(
    `  o arquivo tem ${linhasAtuais.length} linhas; o esperado, ${linhasEsperadas.length}.`,
  );
}
console.error("  Corrija com: npm run gen:seed-config");
process.exit(1);
