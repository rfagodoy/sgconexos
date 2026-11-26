/**
 * O pacote que vai para o NAVEGADOR não pode levar código de servidor (1.4.25).
 *
 *   npm run build && npm run check:pacote
 *
 * Os arquivos de server functions (`*-actions.ts`) são lidos pelos dois lados.
 * O que está dentro de um handler fica só no servidor; o que está FORA — uma
 * função comum, uma constante com SQL — vai para o pacote da tela. Até a
 * 1.4.24 a tela de Conexos carregava 82 KB de lógica de importação, com os
 * textos das consultas, por causa disso. E é fácil reintroduzir: basta
 * escrever uma função auxiliar no arquivo errado.
 *
 * Este verificador lê `dist/client` e reprova se achar texto de SQL ou o nome
 * de um módulo que só existe no servidor. Não sobe servidor nem banco.
 *
 * A correção, quando ele reprova: mover o que foi apontado para um módulo só
 * de servidor e carregá-lo com `await import()` DENTRO do handler — ver
 * `src/lib/conexos/import-servidor.ts`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PASTA = join(process.cwd(), "dist", "client", "assets");
if (!existsSync(PASTA)) {
  console.error(`✗ ${PASTA} não existe. Rode \`npm run build\` antes.`);
  process.exit(2);
}

/** Texto que só faz sentido no servidor. */
const SINAIS: Array<[string, RegExp]> = [
  ["consulta SQL", /\bselect\s+[\w.*,\s()[\]]{1,80}\s+from\s+[a-z_]{3,}\b/i],
  ["INSERT", /\binsert\s+into\s+[a-z_]{3,}\b/i],
  ["UPDATE", /\bupdate\s+[a-z_]{3,}\s+set\s/i],
  ["DELETE", /\bdelete\s+(top\s*\(\d+\)\s+)?from\s+[a-z_]{3,}\b/i],
  ["driver do banco", /\b(tedious|mssql\/lib|ConnectionPool)\b/],
  ["senha do banco", /SQLSERVER_PASSWORD/],
  // 1.4.28, depois do achado do analista do cliente no QAS (1.4.21): a senha
  // inicial do admin e o hash dela não podem chegar ao navegador.
  ["senha inicial do admin", /admin123/i],
  ["hash bcrypt", /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/],
  ["chave de segredos", /SG_CHAVE_SEGREDOS|SMTP_PASS/],
];

const achados: string[] = [];
let total = 0;
for (const nome of readdirSync(PASTA)) {
  if (!nome.endsWith(".js")) continue;
  const caminho = join(PASTA, nome);
  total += statSync(caminho).size;
  const texto = readFileSync(caminho, "utf8");
  for (const [rotulo, re] of SINAIS) {
    const achado = re.exec(texto);
    if (achado)
      achados.push(`  • ${nome}: ${rotulo} — "${achado[0].replace(/\s+/g, " ").slice(0, 70)}"`);
  }
}

if (achados.length) {
  console.error("✗ O pacote da tela leva código de servidor:\n");
  console.error(achados.join("\n"));
  console.error(
    "\nMova o que foi apontado para um módulo só de servidor e carregue-o com " +
      "`await import()` dentro do handler (ver src/lib/conexos/import-servidor.ts).",
  );
  process.exit(1);
}
console.log(
  `✓ pacote da tela sem código de servidor (${(total / 1024 / 1024).toFixed(2)} MB de JavaScript).`,
);
