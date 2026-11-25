/**
 * Gera o PDF de um documento em Markdown com a identidade visual do sistema.
 * Converte e renderiza pelo Playwright usando o Edge/Chrome instalado (sem
 * baixar browser).
 *
 *   node scripts/gerar-pdf-manual.mjs
 *   node scripts/gerar-pdf-manual.mjs --md installer/manual/PROCEDIMENTO-INSTALACAO.md  *        --pdf installer/manual/PROCEDIMENTO-INSTALACAO.pdf --subtitulo "Instalação Manual"
 *
 * Sem argumentos, gera a Instalação em Produção (docs/instalacao-producao.md).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const raiz = process.cwd();

function arg(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}
const mdPath = arg("md", join("docs", "instalacao-producao.md"));
const pdfPath = join(raiz, arg("pdf", join("docs", "instalacao-producao.pdf")));
const subtitulo = arg("subtitulo", "Instalação em Produção");

const md = readFileSync(join(raiz, mdPath), "utf8");
const logo = readFileSync(join(raiz, "public", "logo-conexus-branco.png")).toString("base64");

// ── Conversão Markdown → HTML (subconjunto usado no manual) ──────────────────
const esc = (texto) => texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (texto) =>
  esc(texto)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");

function converter(texto) {
  const linhas = texto.split("\n");
  const out = [];
  let i = 0;
  const fecharLista = (tag) => {
    if (tag) out.push(`</${tag}>`);
    return null;
  };
  let lista = null;

  while (i < linhas.length) {
    const linhaAtual = linhas[i];

    // Bloco de código cercado por ```
    if (linhaAtual.trim().startsWith("```")) {
      lista = fecharLista(lista);
      i++;
      const codigo = [];
      while (i < linhas.length && !linhas[i].trim().startsWith("```")) {
        codigo.push(linhas[i]);
        i++;
      }
      i++; // fecha a cerca
      out.push(`<pre><code>${esc(codigo.join("\n"))}</code></pre>`);
      continue;
    }

    // Tabela (bloco de linhas iniciando com |)
    if (linhaAtual.trim().startsWith("|")) {
      lista = fecharLista(lista);
      const bloco = [];
      while (i < linhas.length && linhas[i].trim().startsWith("|")) {
        bloco.push(linhas[i]);
        i++;
      }
      const linha = (textoLinha) =>
        textoLinha
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((celula) => celula.trim());
      const head = linha(bloco[0]);
      const corpo = bloco.slice(2); // pula o separador |---|
      out.push("<table><thead><tr>");
      for (const celula of head) out.push(`<th>${inline(celula)}</th>`);
      out.push("</tr></thead><tbody>");
      for (const linhaCorpo of corpo) {
        out.push("<tr>");
        for (const celula of linha(linhaCorpo)) out.push(`<td>${inline(celula)}</td>`);
        out.push("</tr>");
      }
      out.push("</tbody></table>");
      continue;
    }

    // Cabeçalhos
    const titulo = linhaAtual.match(/^(#{1,4})\s+(.*)$/);
    if (titulo) {
      lista = fecharLista(lista);
      out.push(`<h${titulo[1].length}>${inline(titulo[2])}</h${titulo[1].length}>`);
      i++;
      continue;
    }

    // Regra horizontal
    if (/^---+\s*$/.test(linhaAtual)) {
      lista = fecharLista(lista);
      out.push("<hr/>");
      i++;
      continue;
    }

    // Citação
    if (linhaAtual.trim().startsWith(">")) {
      lista = fecharLista(lista);
      out.push(`<blockquote>${inline(linhaAtual.replace(/^\s*>\s?/, ""))}</blockquote>`);
      i++;
      continue;
    }

    // Itens de lista (- , - [ ] , 1. )
    const li = linhaAtual.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (li) {
      const ordenada = /^\s*\d+\./.test(linhaAtual);
      const tipo = ordenada ? "ol" : "ul";
      if (lista !== tipo) {
        lista = fecharLista(lista);
        out.push(`<${tipo}>`);
        lista = tipo;
      }
      let txt = li[1];
      txt = txt.replace(/^\[ \]\s*/, "☐ ").replace(/^\[[xX]\]\s*/, "☑ ");
      out.push(`<li>${inline(txt)}</li>`);
      i++;
      continue;
    }

    // Linha em branco / parágrafo
    if (linhaAtual.trim() === "") {
      lista = fecharLista(lista);
      i++;
      continue;
    }
    lista = fecharLista(lista);
    out.push(`<p>${inline(linhaAtual)}</p>`);
    i++;
  }
  fecharLista(lista);
  return out.join("\n");
}

const NAVY = "#15233f";
const ACCENT = "#3a6fd4";
const corpo = converter(md);

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/>
<style>
  @page { size: A4; margin: 22mm 16mm 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.5 "Segoe UI", Arial, sans-serif; color: #1e2733; margin: 0; }
  .capa-faixa { background: ${NAVY}; color: #fff; padding: 18px 22px; border-radius: 8px;
    display: flex; align-items: center; gap: 16px; margin-bottom: 22px; }
  .capa-faixa img { height: 46px; }
  .capa-faixa .t { font-size: 17pt; font-weight: 700; line-height: 1.2; }
  .capa-faixa .s { font-size: 10pt; opacity: .85; }
  h1 { display: none; } /* o título vem na faixa */
  h2 { color: ${NAVY}; font-size: 13.5pt; margin: 20px 0 6px; padding-bottom: 4px;
    border-bottom: 2px solid ${ACCENT}; break-after: avoid; }
  h3 { color: ${NAVY}; font-size: 11pt; margin: 14px 0 4px; break-after: avoid; }
  p { margin: 5px 0; }
  ul, ol { margin: 5px 0 8px; padding-left: 20px; }
  li { margin: 2px 0; }
  code { background: #eef2f8; color: ${NAVY}; padding: 1px 5px; border-radius: 4px;
    font-family: "Consolas", monospace; font-size: 9.5pt; }
  pre { background: #f7f9fc; border: 1px solid #dfe6f0; border-left: 3px solid ${ACCENT};
    border-radius: 0 4px 4px 0; padding: 9px 12px; margin: 8px 0 12px; overflow: hidden;
    white-space: pre-wrap; word-break: break-word; break-inside: avoid; }
  pre code { background: none; padding: 0; font-size: 8.8pt; line-height: 1.45; color: #23303f; }
  strong { color: ${NAVY}; }
  hr { border: none; border-top: 1px solid #dfe6f0; margin: 14px 0; }
  blockquote { margin: 8px 0; padding: 8px 12px; background: #f3f7fd;
    border-left: 3px solid ${ACCENT}; color: #3a4658; font-size: 9.8pt; border-radius: 0 4px 4px 0; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.7pt;
    break-inside: avoid; }
  th { background: ${NAVY}; color: #fff; text-align: left; padding: 6px 9px; font-weight: 600; }
  td { padding: 6px 9px; border-bottom: 1px solid #e3e9f2; vertical-align: top; }
  tr:nth-child(even) td { background: #f7f9fc; }
</style></head><body>
  <div class="capa-faixa">
    <img src="data:image/png;base64,${logo}"/>
    <div>
      <div class="t">Sistema de Gestão de Conexos</div>
      <div class="s">${subtitulo}</div>
    </div>
  </div>
  ${corpo}
</body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "networkidle" });
await page.pdf({
  path: pdfPath,
  format: "A4",
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: "<span></span>",
  footerTemplate: `<div style="width:100%;font-size:8pt;color:#8a96a8;padding:0 16mm;display:flex;justify-content:space-between;">
       <span>Sistema de Gestão de Conexos — ${subtitulo}</span>
       <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
     </div>`,
  margin: { top: "22mm", bottom: "18mm", left: "16mm", right: "16mm" },
});
if (process.env.PREVIEW_PNG)
  await page.screenshot({ path: process.env.PREVIEW_PNG, fullPage: true });
await browser.close();
console.log(`PDF gerado: ${pdfPath}`);
process.exit(0);
