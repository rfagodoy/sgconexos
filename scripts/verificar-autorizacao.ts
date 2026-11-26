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
const GUARDAS = [
  "exigirPermissao(",
  "exigirSessao(",
  "exigirAutenticado(",
  "exigirInclusaoOuAlteracao(",
  "rotaPublica(",
];

/**
 * Helpers que já carregam a guarda dentro de si.
 *
 * Os 27 server functions de lookup delegam a estes três, e a guarda mora lá de
 * propósito — espalhá-la seria convidar o esquecimento no próximo cadastro.
 * Ver `PERMISSAO_POR_TABELA` em `lookups/actions.ts`.
 */
const HELPERS_COM_GUARDA = ["lookupList(", "lookupUpsert(", "lookupDelete("];

function varrer(dir: string, out: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    const caminho = join(dir, entrada);
    if (statSync(caminho).isDirectory()) varrer(caminho, out);
    else if (caminho.endsWith(".ts") || caminho.endsWith(".tsx")) out.push(caminho);
  }
  return out;
}

/** Texto entre a chave que abre em `de` (ou depois) e a que a fecha. */
function blocoAPartirDe(txt: string, de: number): string {
  const abre = txt.indexOf("{", de);
  if (abre < 0) return "";
  let nivel = 0;
  for (let i = abre; i < txt.length; i++) {
    if (txt[i] === "{") nivel++;
    else if (txt[i] === "}" && --nivel === 0) return txt.slice(abre, i + 1);
  }
  return txt.slice(abre);
}

/**
 * Funções do PRÓPRIO arquivo que carregam a guarda — como o `eu()` da presença,
 * que chama `exigirAutenticado()` e devolve o nome da sessão.
 *
 * Só vale para funções locais: chamar um helper de outro arquivo não conta,
 * porque aí o verificador teria de seguir imports e o erro de "achar que está
 * guardado" ficaria fácil. Repete até estabilizar para pegar helper que chama
 * helper.
 */
function helpersLocaisComGuarda(txt: string): string[] {
  const re =
    /(?:function\s+(\w+)\s*\(|const\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>)/g;
  const corpos = new Map<string, string>();
  let ocorrencia: RegExpExecArray | null;
  while ((ocorrencia = re.exec(txt))) {
    const nome = ocorrencia[1] ?? ocorrencia[2];
    if (txt.slice(ocorrencia.index, ocorrencia.index + 200).includes("createServerFn")) continue;
    corpos.set(nome, blocoAPartirDe(txt, ocorrencia.index + ocorrencia[0].length));
  }
  const guardados = new Set<string>();
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const [nome, corpo] of corpos) {
      if (guardados.has(nome)) continue;
      const chamadas = [...GUARDAS, ...HELPERS_COM_GUARDA];
      if (
        chamadas.some((chamada) => corpo.includes(chamada)) ||
        [...guardados].some((guardado) => chama(corpo, guardado))
      ) {
        guardados.add(nome);
        mudou = true;
      }
    }
  }
  return [...guardados];
}

/** `eu(` mas não `meu(` nem `.eu(`. */
function chama(corpo: string, nome: string): boolean {
  return new RegExp(`(?<![\\w.$])${nome}\\(`).test(corpo);
}

/**
 * Tira os comentários: um comentário que CITA `exigirPermissao("…")` contava
 * como guarda, e apagar a chamada de verdade passava sem ninguém ver. Mantém as
 * quebras de linha para o número da linha no relatório continuar certo.
 */
function semComentarios(txt: string): string {
  return txt
    .replace(/\/\*[\s\S]*?\*\//g, (comentario) => comentario.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const arquivos = varrer(BASE).filter((arquivo) =>
  readFileSync(arquivo, "utf8").includes("createServerFn"),
);

let total = 0;
const desprotegidos: Array<{ arquivo: string; fn: string; linha: number }> = [];

for (const arquivo of arquivos) {
  const txt = semComentarios(readFileSync(arquivo, "utf8"));
  const re = /export const (\w+)\s*=\s*createServerFn/g;
  const marcos: Array<{ nome: string; pos: number }> = [];
  let ocorrencia: RegExpExecArray | null;
  while ((ocorrencia = re.exec(txt))) marcos.push({ nome: ocorrencia[1], pos: ocorrencia.index });
  const locais = helpersLocaisComGuarda(txt);

  for (let i = 0; i < marcos.length; i++) {
    total++;
    const inicio = marcos[i].pos;
    const fim = i + 1 < marcos.length ? marcos[i + 1].pos : txt.length;
    const corpo = txt.slice(inicio, fim);
    const protegido =
      GUARDAS.some((guarda) => corpo.includes(guarda)) ||
      HELPERS_COM_GUARDA.some((helper) => corpo.includes(helper)) ||
      locais.some((local) => chama(corpo, local));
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
  for (const desprotegido of desprotegidos)
    console.error(`  ${desprotegido.arquivo}:${desprotegido.linha}  ${desprotegido.fn}`);
  console.error(
    `\nTodo server function precisa começar por exigirPermissao(...), exigirSessao(),\n` +
      `exigirAutenticado() ou — se for aberto de propósito — rotaPublica().`,
  );
  process.exit(1);
}

console.log(`\n✓ todos os ${total} server functions declaram o que exigem.`);
process.exit(0);
