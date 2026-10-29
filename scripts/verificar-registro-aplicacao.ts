/**
 * Confere, no BUILD, que o registro das cargas em aplicação é um só (1.4.5).
 *
 *   npm run build && npm run check:registro-aplicacao
 *
 * O TanStack Start gera duas cópias de `import-actions` (server function e
 * SSR). Com o Set declarado lá dentro, a varredura via o Set da cópia errada,
 * sempre vazio, e desfazia toda carga em andamento — 29/10/2026. Os testes com
 * `tsx` não pegam isso: lá o arquivo é carregado uma vez só. Por isso a
 * checagem é sobre `dist/server`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ASSETS = join(process.cwd(), "dist", "server", "assets");

let falhas = 0;
const diga = (passou: boolean, texto: string) => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}`);
  if (!passou) falhas++;
};

const arquivos = readdirSync(ASSETS);
const registro = arquivos.filter((f) => /^aplicacoes-em-curso-.*\.js$/.test(f));
const copias = arquivos.filter((f) => /^import-actions-.*\.js$/.test(f));

diga(registro.length === 1, `um chunk só de aplicacoes-em-curso (achou ${registro.length})`);
diga(copias.length > 0, `há cópias de import-actions no build (achou ${copias.length})`);
for (const f of copias) {
  const src = readFileSync(join(ASSETS, f), "utf8");
  diga(registro.length === 1 && src.includes(registro[0]), `${f} usa o registro compartilhado`);
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
