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
import { posicaoDoTrechoComHash } from "../src/lib/verificacao/trecho-por-hash";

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
  // 1.4.28, depois do achado do analista do cliente no QAS (1.4.21): o hash da
  // senha inicial do admin não pode chegar ao navegador. A senha em si é
  // procurada mais abaixo, pelo SHA-256 (`SENHA_INICIAL`).
  ["hash bcrypt", /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/],
  ["chave de segredos", /SG_CHAVE_SEGREDOS|SMTP_PASS/],
];

/**
 * A senha inicial do admin também não pode chegar ao navegador, mas não fica
 * escrita aqui (1.4.34): no repositório ela existe só como hash. Guarda-se o
 * tamanho e o SHA-256, em minúsculas, do começo dela, e cada trecho do pacote
 * desse tamanho é resumido e comparado.
 */
const SENHA_INICIAL = {
  tamanho: 8,
  sha256: "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9",
};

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
  const posicao = posicaoDoTrechoComHash(texto, SENHA_INICIAL.tamanho, SENHA_INICIAL.sha256);
  // Mostra onde está, e não o trecho: a saída do CI não deve repetir a senha.
  if (posicao >= 0) achados.push(`  • ${nome}: senha inicial do admin — na posição ${posicao}`);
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
