/**
 * Confere que nenhuma superfície FIXA tem fundo translúcido.
 *
 *   npm run check:sobreposicao
 *
 * Existe por causa da 1.1.2: na grade de Conexos, o cabeçalho (vidro, 42%) e
 * as células fixas dos Totais (`bg-muted/95`) deixavam ver o texto que rola por
 * baixo, e o cliente leu títulos e totais embaralhados. Não dá erro, não dá
 * aviso — só aparece na tela, e só com a grade rolada.
 *
 * Três regras:
 *
 *   1. Classe com `sticky` ou `fixed` não leva fundo translúcido (`bg-x/NN`,
 *      `bg-transparent`, `bg-[var(--vidro-*)]` que não seja `-fixo`) nem vidro.
 *      Exceção: sobreposição de diálogo (`fixed inset-0`), que é translúcida de
 *      propósito, e a linha marcada com `sobreposicao-ok: <motivo>` logo acima
 *      — para o que é fixo mas NÃO tem conteúdo passando por baixo.
 *   2. Na grade, célula fixa não recebe `bg-` por classe: o fundo vem do
 *      `fundoFixo()`, por `style`, que classe nenhuma consegue sobrescrever.
 *   3. Toda variável passada ao `fundoFixo()` é opaca no tema claro E no escuro.
 *
 * Não toca no banco nem sobe o app: lê arquivo.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
const GRADE = join(RAIZ, "src/components/conexos/data-table.tsx");
const CSS = join(RAIZ, "src/styles.css");

const erros: string[] = [];

function arquivosTsx(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) return arquivosTsx(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

// ── Regra 1 ─────────────────────────────────────────────────────────────────
const TRANSLUCIDO =
  /(?:^|\s)(?:[a-z-]+:)?(bg-[a-z0-9-]+\/\d+|bg-\[[^\]]*\/[^\]]*\]|bg-transparent|bg-\[var\(--vidro-(?![a-z-]*-fixo\))[a-z-]+\)\]|vidro(?:-interno)?|backdrop-[a-z-]+)(?=\s|$)/;

let literais = 0;
for (const arq of arquivosTsx(join(RAIZ, "src"))) {
  const linhas = readFileSync(arq, "utf8").split(/\r?\n/);
  linhas.forEach((linha, i) => {
    for (const [, texto] of linha.matchAll(/"([^"]*)"/g)) {
      if (!/(?:^|\s)(sticky|fixed)(?=\s|$)/.test(texto)) continue;
      literais++;
      if (/(?:^|\s)fixed(?=\s)/.test(texto) && /(?:^|\s)inset-0(?=\s|$)/.test(texto)) continue;
      const achado = texto.match(TRANSLUCIDO);
      if (!achado) continue;
      const acima = linhas.slice(Math.max(0, i - 6), i).join("\n");
      if (/sobreposicao-ok:/.test(acima)) continue;
      erros.push(
        `${relative(RAIZ, arq)}:${i + 1} — superfície fixa com fundo translúcido: "${achado[1]}"`,
      );
    }
  });
}

// ── Regra 2 ─────────────────────────────────────────────────────────────────
const grade = readFileSync(GRADE, "utf8").split(/\r?\n/);
grade.forEach((linha, i) => {
  for (const [, texto] of linha.matchAll(/"([^"]*)"/g)) {
    if (/(?:^|\s)sticky(?=\s|$)/.test(texto) && /(?:^|\s)bg-/.test(texto)) {
      erros.push(
        `${relative(RAIZ, GRADE)}:${i + 1} — célula fixa com fundo por classe; use fundoFixo() no style`,
      );
    }
  }
});

// ── Regra 3 ─────────────────────────────────────────────────────────────────
const css = readFileSync(CSS, "utf8");
const bloco = (seletor: RegExp) => css.match(seletor)?.[1] ?? "";
const temas = {
  claro: bloco(/:root\s*\{([\s\S]*?)\n\}/),
  escuro: bloco(/\.dark\s*\{([\s\S]*?)\n\}/),
};
const variaveis = new Set(
  [...grade.join("\n").matchAll(/fundoFixo\(\s*"var\((--[a-z0-9-]+)\)"/g)].map((m) => m[1]),
);
if (variaveis.size === 0) erros.push(`${relative(RAIZ, GRADE)} — nenhum fundoFixo() encontrado`);
for (const v of variaveis) {
  for (const [tema, texto] of Object.entries(temas)) {
    const valor = texto.match(new RegExp(`${v}:\\s*([^;]+);`))?.[1]?.trim();
    // Tema escuro que não redefine herda o claro — confere só onde há valor.
    if (!valor) {
      if (tema === "claro") erros.push(`styles.css — ${v} não definida no tema claro`);
      continue;
    }
    if (/\/|transparent|rgba|hsla|#[0-9a-f]{8}\b/i.test(valor)) {
      erros.push(
        `styles.css — ${v} é translúcida no tema ${tema} (${valor}), e é fundo de célula fixa`,
      );
    }
  }
}

if (erros.length) {
  console.error("✗ Superfície fixa translúcida — o texto de baixo aparece através dela:");
  for (const e of erros) console.error(`  ${e}`);
  process.exit(1);
}
console.log(
  `✓ Nenhuma superfície fixa translúcida (${literais} classes fixas, ${variaveis.size} fundos da grade conferidos).`,
);
