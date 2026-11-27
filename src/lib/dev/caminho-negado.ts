/**
 * Caminhos que o servidor de desenvolvimento (Vite) não entrega — ver
 * `negarArquivosDoProjeto` em `vite.config.ts`. Separado para ter teste.
 */
import path from "node:path";

const NEGADOS =
  /^\/(scripts|logs|installer|docs|\.claude|\.git)(\/|$)|^\/start-server\.mjs$|^\/\.env|\.log$/i;

export function caminhoNegado(url: string, raiz: string): boolean | "invalido" {
  let caminho: string;
  try {
    caminho = decodeURIComponent(url.split("?")[0].split("#")[0]);
  } catch {
    return "invalido";
  }
  caminho = path.posix.normalize(caminho.replace(/\\/g, "/"));
  if (/^\/@fs\//i.test(caminho)) {
    const absoluto = caminho.slice("/@fs".length);
    const base = raiz.replace(/\\/g, "/").replace(/\/$/, "");
    const semBarra = absoluto.replace(/^\/(?=[a-z]:)/i, "");
    // Fora da pasta do projeto, quem decide é o `server.fs` do Vite.
    if (!semBarra.toLowerCase().startsWith(`${base.toLowerCase()}/`)) return false;
    caminho = semBarra.slice(base.length);
  }
  return NEGADOS.test(caminho);
}
