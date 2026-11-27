import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FUNCOES_PUBLICAS } from "./funcoes-publicas";

function varrer(dir: string, out: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) varrer(caminho, out);
    else if (/\.tsx?$/.test(nome) && !/\.test\.tsx?$/.test(nome)) out.push(caminho);
  }
  return out;
}

/** `arquivo#nome` de cada server function cujo corpo chama `rotaPublica()`. */
function publicasNoCodigo(): string[] {
  const raiz = process.cwd();
  const achadas: string[] = [];
  for (const arquivo of varrer(join(raiz, "src"))) {
    const texto = readFileSync(arquivo, "utf8");
    const re = /export const (\w+) = createServerFn\b/g;
    const ocorrencias = [...texto.matchAll(re)];
    ocorrencias.forEach((ocorrencia, i) => {
      const fim = ocorrencias[i + 1]?.index ?? texto.length;
      const trecho = texto.slice(ocorrencia.index, fim);
      if (trecho.includes("rotaPublica()"))
        achadas.push(`${relative(raiz, arquivo).split("\\").join("/")}#${ocorrencia[1]}`);
    });
  }
  return achadas.sort();
}

describe("FUNCOES_PUBLICAS (1.4.31)", () => {
  it("é exatamente a lista das server functions que declaram rotaPublica()", () => {
    expect([...FUNCOES_PUBLICAS].sort()).toEqual(publicasNoCodigo());
  });
});
