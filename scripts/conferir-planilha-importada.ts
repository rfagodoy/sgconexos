/**
 * Confere uma planilha IMPORTADA contra o que a grade de Conexos mostra, célula
 * a célula.
 *
 *   npx tsx --env-file=.env scripts/conferir-planilha-importada.ts <arquivo.xlsx>
 *
 * Para cada linha com ID, lê o conexo no banco com as MESMAS expressões da grade
 * (`CONEXO_COLUMNS`) e compara com a célula da planilha. Célula vazia não entra
 * — a importação não apaga valor com célula vazia. Lista, por coluna, quantas
 * linhas divergem e alguns exemplos.
 *
 * Foi assim que se achou, na 1.1.5, o que a importação descartava em silêncio
 * (percentuais por linha num contrato compartilhado, contratos "RPCI" de 661
 * pessoas juntados num só, território não cadastrado, CPF "0"…). Divergência
 * que sobra é, em geral, cadastro compartilhado com valores diferentes entre as
 * linhas — que a conferência da importação já avisa.
 *
 * Só lê. Aponta para o banco do .env (ou SQLSERVER_DATABASE no ambiente).
 */
import ExcelJS from "exceljs";
import { query, getPool } from "../src/db/client";
import { CONEXO_COLUMNS, buildApplies } from "../src/lib/conexos/columns-sql";
import {
  decimalDaPlanilha,
  numeroDaPlanilhaParaTexto,
  parseDateISO,
} from "../src/lib/conexos/import";
import { arredondarDecimal, decimalDoBanco } from "../src/lib/decimal";

const ARQ = process.argv[2];
const FROM = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join tipos_obra tob on tob.id = p.tipo_obra_id
  left join contratos csa on csa.id = c.contrato_id
  left join pessoas pe on pe.id = c.pessoa_id
  left join pessoas ec on ec.id = c.empresa_contratada_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join orcamento ocl on ocl.id = lic.orcamento_id
  left join orcamento ocr on ocr.id = rx.orcamento_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join tipos_solicitacao ts on ts.id = c.tipo_solicitacao_id
  left join origem_despesa od on od.id = c.origem_despesa_id
  left join paises ptr on ptr.id = c.territorio_exibicao_id
  left join moedas msa on msa.id = csa.moeda_id
  left join paises psa on psa.id = csa.pais_origem_id
  left join indices_reajuste isa on isa.id = csa.indice_reajuste_id
  left join moedas mcv on mcv.id = cv.moeda_id
  left join paises pcv on pcv.id = cv.pais_origem_id
  left join indices_reajuste icv on icv.id = cv.indice_reajuste_id`;

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(ARQ);
const ws = wb.worksheets[0];
const r1 = ws.getRow(1).values as unknown[];
const r2 = ws.getRow(2).values as unknown[];
const ids = (r1.includes("id") ? r1 : r2).map((v) => (typeof v === "string" ? v : ""));
const rot = (r1.includes("id") ? r2 : r1).map((v) => (v == null ? "" : String(v)));
const colunas = ids
  .map((id, i) => ({ id, i, rotulo: rot[i] }))
  .filter((c) => c.id && c.id !== "id" && CONEXO_COLUMNS[c.id]);
console.log(`colunas comparáveis: ${colunas.length}`);

const textoCelula = (v: unknown): string => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return numeroDaPlanilhaParaTexto(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return textoCelula(o.result);
    if ("richText" in o) return (o.richText as Array<{ text: string }>).map((r) => r.text).join("");
    if ("text" in o) return String(o.text ?? "");
    return "";
  }
  return String(v);
};
const linhas: Array<{ n: number; id: string; cel: Record<string, string> }> = [];
ws.eachRow((row, n) => {
  if (n <= 2) return;
  const id = textoCelula(row.getCell(ids.indexOf("id")).value).trim();
  if (!id) return;
  const cel: Record<string, string> = {};
  for (const c of colunas) cel[c.id] = textoCelula(row.getCell(c.i).value).trim();
  linhas.push({ n, id, cel });
});
console.log(`linhas com ID: ${linhas.length}`);

const sel = colunas
  .map((c) => {
    const t = CONEXO_COLUMNS[c.id].type;
    const e = CONEXO_COLUMNS[c.id].expr;
    const expr =
      t === "money" || t === "number" || t === "percent"
        ? `convert(varchar(50), ${e})`
        : t === "date"
          ? `convert(varchar(10), ${e}, 23)`
          : e;
    return `${expr} as [${c.id}]`;
  })
  .join(", ");
const applies = buildApplies(colunas.map((c) => c.id));
const banco = new Map<string, Record<string, unknown>>();
const todosIds = linhas.map((l) => l.id);
for (let i = 0; i < todosIds.length; i += 500) {
  const bloco = todosIds.slice(i, i + 500);
  const rows = await query<Record<string, unknown>>(
    `select c.id as [_id], ${sel} ${FROM}${applies} where c.id in (${bloco.map((_, k) => `@p${k}`).join(",")})`,
    bloco,
  );
  for (const r of rows) banco.set(String(r._id), r);
}
console.log(`encontrados no banco: ${banco.size}\n`);

const norm = (t: string, tipo: string, id = "", lado = "planilha"): string => {
  if (!t) return "";
  if (id === "considerarFuncao") return "";
  if (/Cpf$|Cnpj$/.test(id) && !/[1-9]/.test(t)) return "";
  if (/Email$/.test(id)) t = t.replace(/mailto:/gi, "").trim();
  // Variação: a planilha traz o PERCENTUAL desde a 1.1.12 (até a 1.1.11, a
  // fração), e o banco é lido pela expressão da grade (× 100) — os dois lados
  // já estão em percentual.
  if (id === "variacao" && lado === "planilha") {
    const d = decimalDaPlanilha(t);
    if (d !== null) return arredondarDecimal(d, 8);
  }
  if (id === "variacao") {
    const d = decimalDoBanco(t);
    if (d !== null) return arredondarDecimal(d, 8);
  }
  if (tipo === "date" && /^\d+(,\d+)?$/.test(t)) {
    const iso = parseDateISO(t);
    if (iso) return iso;
  }
  if (tipo === "money" || tipo === "number" || tipo === "percent") {
    const d = decimalDaPlanilha(t) ?? decimalDoBanco(t);
    return d === null ? `?${t}` : arredondarDecimal(d, 10);
  }
  if (tipo === "date") {
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t.slice(0, 10);
  }
  return t.replace(/\s+/g, " ").trim().toLowerCase();
};
const difs = new Map<string, { n: number; ex: string[] }>();
let semLinha = 0;
for (const l of linhas) {
  const b = banco.get(l.id);
  if (!b) {
    semLinha++;
    continue;
  }
  for (const c of colunas) {
    const tipo = CONEXO_COLUMNS[c.id].type;
    const p = norm(l.cel[c.id], tipo, c.id, "planilha");
    if (!p) continue; // célula vazia não apaga — nada a comparar
    const dbRaw = b[c.id];
    const d = norm(dbRaw == null ? "" : String(dbRaw), tipo, c.id, "banco");
    if (p !== d) {
      const k = `${c.id} [${c.rotulo}]`;
      const e = difs.get(k) ?? { n: 0, ex: [] };
      e.n++;
      if (e.ex.length < 4)
        e.ex.push(`ID ${l.id} (linha ${l.n}): planilha=${l.cel[c.id]} tela=${dbRaw ?? "vazio"}`);
      difs.set(k, e);
    }
  }
}
console.log(`linhas sem conexo no banco: ${semLinha}`);
for (const [k, e] of [...difs].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`\n${k}: ${e.n} diferença(s)`);
  for (const x of e.ex) console.log(`   ${x}`);
}
await (await getPool()).close();
