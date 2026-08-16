/**
 * Nenhum server function pode nascer aberto.
 *
 *   npx tsx scripts/verificar-autorizacao.ts
 *
 * Antes da correção, os ~100 `createServerFn` do sistema não verificavam quem
 * chamava: a sessão era um JSON no `localStorage` e as permissões só escondiam
 * botões. Corrigir uma vez não basta — o risco real é a PRÓXIMA função, escrita
 * daqui a seis meses, nascer sem guarda e ninguém notar.
 *
 * Este verificador é a rede. Ele reprova se algum server function não declarar
 * explicitamente o que exige. Não é análise semântica: é a exigência de que a
 * decisão tenha sido TOMADA e esteja escrita, inclusive quando a decisão é
 * "esta é pública" (`rotaPublica()`).
 *
 * Não roda o banco nem sobe servidor — é leitura de texto, serve em CI.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = process.cwd();
const BASE = join(RAIZ, "src");

/** Chamadas que contam como decisão de autorização tomada. */
const GUARDAS = ["exigirPermissao(", "exigirSessao(", "exigirAutenticado(", "rotaPublica("];

/**
 * Helpers que já carregam a guarda dentro de si.
 *
 * Os 27 server functions de lookup delegam a estes três, e a guarda mora lá de
 * propósito — espalhá-la seria convidar o esquecimento no próximo cadastro.
 * Ver `PERMISSAO_POR_TABELA` em `lookups/actions.ts`.
 */
const HELPERS_COM_GUARDA = ["lookupList(", "lookupUpsert(", "lookupDelete("];

function varrer(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) varrer(p, out);
    else if (p.endsWith(".ts") || p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

const arquivos = varrer(BASE).filter((f) => readFileSync(f, "utf8").includes("createServerFn"));

let total = 0;
const desprotegidos: Array<{ arquivo: string; fn: string; linha: number }> = [];

for (const arquivo of arquivos) {
  const txt = readFileSync(arquivo, "utf8");
  const re = /export const (\w+)\s*=\s*createServerFn/g;
  const marcos: Array<{ nome: string; pos: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) marcos.push({ nome: m[1], pos: m.index });

  for (let i = 0; i < marcos.length; i++) {
    total++;
    const inicio = marcos[i].pos;
    const fim = i + 1 < marcos.length ? marcos[i + 1].pos : txt.length;
    const corpo = txt.slice(inicio, fim);
    const protegido =
      GUARDAS.some((g) => corpo.includes(g)) || HELPERS_COM_GUARDA.some((h) => corpo.includes(h));
    if (!protegido) {
      desprotegidos.push({
        arquivo: relative(RAIZ, arquivo).replace(/\\/g, "/"),
        fn: marcos[i].nome,
        linha: txt.slice(0, inicio).split("\n").length,
      });
    }
  }
}

console.log(`server functions encontrados: ${total}`);
console.log(`arquivos varridos: ${arquivos.length}`);

if (desprotegidos.length) {
  console.error(`\n✗ ${desprotegidos.length} SEM GUARDA DE AUTORIZAÇÃO:\n`);
  for (const d of desprotegidos) console.error(`  ${d.arquivo}:${d.linha}  ${d.fn}`);
  console.error(
    `\nTodo server function precisa começar por exigirPermissao(...), exigirSessao(),\n` +
      `exigirAutenticado() ou — se for aberto de propósito — rotaPublica().`,
  );
  process.exit(1);
}

console.log(`\n✓ todos os ${total} server functions declaram o que exigem.`);
process.exit(0);
