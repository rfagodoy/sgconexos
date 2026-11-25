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
  left join orcamento oc on oc.id = c.orcamento_id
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
const ids = (r1.includes("id") ? r1 : r2).map((valor) => (typeof valor === "string" ? valor : ""));
const rot = (r1.includes("id") ? r2 : r1).map((valor) => (valor == null ? "" : String(valor)));
const colunas = ids
  .map((id, i) => ({ id, i, rotulo: rot[i] }))
  .filter((coluna) => coluna.id && coluna.id !== "id" && CONEXO_COLUMNS[coluna.id]);
console.log(`colunas comparáveis: ${colunas.length}`);

const textoCelula = (valor: unknown): string => {
  if (valor == null) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === "number") return numeroDaPlanilhaParaTexto(valor);
  if (typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;
    if ("result" in objeto) return textoCelula(objeto.result);
    if ("richText" in objeto)
      return (objeto.richText as Array<{ text: string }>).map((trecho) => trecho.text).join("");
    if ("text" in objeto) return String(objeto.text ?? "");
    return "";
  }
  return String(valor);
};
const linhas: Array<{ n: number; id: string; cel: Record<string, string> }> = [];
ws.eachRow((row, numeroLinha) => {
  if (numeroLinha <= 2) return;
  const id = textoCelula(row.getCell(ids.indexOf("id")).value).trim();
  if (!id) return;
  const cel: Record<string, string> = {};
  for (const coluna of colunas) cel[coluna.id] = textoCelula(row.getCell(coluna.i).value).trim();
  linhas.push({ n: numeroLinha, id, cel });
});
console.log(`linhas com ID: ${linhas.length}`);

const sel = colunas
  .map((coluna) => {
    const tipo = CONEXO_COLUMNS[coluna.id].type;
    const expressao = CONEXO_COLUMNS[coluna.id].expr;
    const expr =
      tipo === "money" || tipo === "number" || tipo === "percent"
        ? `convert(varchar(50), ${expressao})`
        : tipo === "date"
          ? `convert(varchar(10), ${expressao}, 23)`
          : expressao;
    return `${expr} as [${coluna.id}]`;
  })
  .join(", ");
const applies = buildApplies(colunas.map((coluna) => coluna.id));
const banco = new Map<string, Record<string, unknown>>();
const todosIds = linhas.map((linha) => linha.id);
for (let i = 0; i < todosIds.length; i += 500) {
  const bloco = todosIds.slice(i, i + 500);
  const rows = await query<Record<string, unknown>>(
    `select c.id as [_id], ${sel} ${FROM}${applies} where c.id in (${bloco.map((_, posicao) => `@p${posicao}`).join(",")})`,
    bloco,
  );
  for (const registro of rows) banco.set(String(registro._id), registro);
}
console.log(`encontrados no banco: ${banco.size}\n`);

const norm = (texto: string, tipo: string, id = "", lado = "planilha"): string => {
  if (!texto) return "";
  if (id === "considerarFuncao") return "";
  if (/Cpf$|Cnpj$/.test(id) && !/[1-9]/.test(texto)) return "";
  if (/Email$/.test(id)) texto = texto.replace(/mailto:/gi, "").trim();
  // Variação: a planilha traz o PERCENTUAL desde a 1.1.12 (até a 1.1.11, a
  // fração), e o banco é lido pela expressão da grade (× 100) — os dois lados
  // já estão em percentual.
  if (id === "variacao" && lado === "planilha") {
    const decimal = decimalDaPlanilha(texto);
    if (decimal !== null) return arredondarDecimal(decimal, 8);
  }
  if (id === "variacao") {
    const decimal = decimalDoBanco(texto);
    if (decimal !== null) return arredondarDecimal(decimal, 8);
  }
  if (tipo === "date" && /^\d+(,\d+)?$/.test(texto)) {
    const iso = parseDateISO(texto);
    if (iso) return iso;
  }
  if (tipo === "money" || tipo === "number" || tipo === "percent") {
    const decimal = decimalDaPlanilha(texto) ?? decimalDoBanco(texto);
    return decimal === null ? `?${texto}` : arredondarDecimal(decimal, 10);
  }
  if (tipo === "date") {
    const partes = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return partes
      ? `${partes[3]}-${partes[2].padStart(2, "0")}-${partes[1].padStart(2, "0")}`
      : texto.slice(0, 10);
  }
  return texto.replace(/\s+/g, " ").trim().toLowerCase();
};
const difs = new Map<string, { n: number; ex: string[] }>();
let semLinha = 0;
for (const linha of linhas) {
  const noBanco = banco.get(linha.id);
  if (!noBanco) {
    semLinha++;
    continue;
  }
  for (const coluna of colunas) {
    const tipo = CONEXO_COLUMNS[coluna.id].type;
    const naPlanilha = norm(linha.cel[coluna.id], tipo, coluna.id, "planilha");
    if (!naPlanilha) continue; // célula vazia não apaga — nada a comparar
    const dbRaw = noBanco[coluna.id];
    const naTela = norm(dbRaw == null ? "" : String(dbRaw), tipo, coluna.id, "banco");
    if (naPlanilha !== naTela) {
      const chave = `${coluna.id} [${coluna.rotulo}]`;
      const diferenca = difs.get(chave) ?? { n: 0, ex: [] };
      diferenca.n++;
      if (diferenca.ex.length < 4)
        diferenca.ex.push(
          `ID ${linha.id} (linha ${linha.n}): planilha=${linha.cel[coluna.id]} tela=${dbRaw ?? "vazio"}`,
        );
      difs.set(chave, diferenca);
    }
  }
}
console.log(`linhas sem conexo no banco: ${semLinha}`);
for (const [chave, diferenca] of [...difs].sort(
  (colunaA, colunaB) => colunaB[1].n - colunaA[1].n,
)) {
  console.log(`\n${chave}: ${diferenca.n} diferença(s)`);
  for (const exemplo of diferenca.ex) console.log(`   ${exemplo}`);
}
await (await getPool()).close();
