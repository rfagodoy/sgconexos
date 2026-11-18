/**
 * Gera `src/lib/conexos/colunas-tipos.ts`: o TIPO de cada coluna da grade de
 * Conexos, sem a expressão SQL (1.4.25).
 *
 *   npm run gen:colunas
 *
 * A fonte é `CONEXO_COLUMNS`, em `columns-sql.ts`, que guarda de cada coluna o
 * tipo E a expressão SQL que a produz. A tela precisa só do tipo (para saber
 * se a célula vazia é `null` ou texto vazio, ver `pagina.ts`), mas importar o
 * catálogo trazia junto, para o navegador, o SQL de todas as colunas.
 *
 * O arquivo gerado é conferido por `colunas-tipos.test.ts`: quem acrescentar
 * ou mudar uma coluna em `columns-sql.ts` e esquecer de rodar este script tem
 * o teste reprovado, com a instrução.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONEXO_COLUMNS } from "../src/lib/conexos/columns-sql";

const linhas = Object.entries(CONEXO_COLUMNS)
  // A chave sai sem aspas quando é um identificador, como o Prettier a deixaria.
  .map(
    ([id, meta]) =>
      `  ${/^[A-Za-z_$][\w$]*$/.test(id) ? id : JSON.stringify(id)}: ${JSON.stringify(meta.type)},`,
  )
  .join("\n");

const texto = `/**
 * ⚠️ ARQUIVO GERADO — não edite. Fonte: \`CONEXO_COLUMNS\` em \`columns-sql.ts\`.
 * Para atualizar: \`npm run gen:colunas\`.
 *
 * O tipo de cada coluna da grade de Conexos, para a TELA. Fica separado do
 * catálogo porque o catálogo também guarda a expressão SQL de cada coluna, que
 * não pode ir para o navegador (ver \`scripts/gerar-tipos-das-colunas.ts\`).
 */
import type { ColType } from "./columns-sql";

export const TIPO_DA_COLUNA: Readonly<Record<string, ColType>> = {
${linhas}
};
`;

const destino = join(process.cwd(), "src", "lib", "conexos", "colunas-tipos.ts");
writeFileSync(destino, texto.replace(/\n/g, "\r\n"), "utf8");
console.log(`✓ ${Object.keys(CONEXO_COLUMNS).length} colunas em src/lib/conexos/colunas-tipos.ts`);
