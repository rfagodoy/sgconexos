/**
 * Confere, no arquivo .xlsx REAL (o XML de dentro do zip, não o modelo de
 * objetos do ExcelJS), o que cada MODO da exportação promete:
 *
 *   "dados"  — atualizar registros existentes: toda linha com ID, nenhuma linha
 *              em branco, calculadas presentes, planilha protegida.
 *   "modelo" — incluir registros novos: nenhuma linha de dados, as obrigatórias
 *              presentes e destacadas — e, o ponto delicado, a proteção NÃO pode
 *              virar teto: colar formatação e inserir linhas continuam liberados.
 *
 *   Nos dois (1.1.8): as calculadas ficam DESTRAVADAS na área de dados — um
 *   bloco colado de outra planilha que passasse por uma delas era recusado
 *   inteiro pelo Excel — e o cabeçalho continua travado.
 *
 * Rode com:  npx tsx scripts/verificar-planilha-export.ts
 *
 * Por que ler o XML e não o objeto em memória: no OOXML os travamentos de
 * `sheetProtection` são INVERTIDOS e vêm ligados por padrão — `formatColumns="0"`
 * LIBERA a ação, e a AUSÊNCIA do atributo a proíbe. E é só no arquivo que dá
 * para ver que toda célula sem estilo próprio herda um `xf` travado, que foi o
 * que transformaria as linhas do modelo num teto.
 */
import { CASAS_DECIMAIS_MAX } from "../src/lib/conexos/import";
import JSZip from "jszip";
import {
  buildConexosWorkbook,
  colunasDoModelo,
  escreverWorkbook,
  COLUNAS_OBRIGATORIAS_MODELO,
  type ExportCol,
  type ModoExport,
} from "../src/lib/conexos/export-xlsx";
import { FORMULAS, notaPlanilha } from "../src/lib/conexos/formulas-didaticas";
import { CAMPOS } from "../src/lib/conexos/import-atualizacao";
import type { ConexoRow } from "../src/lib/conexos/derive";

const VALOR_LONGO = 1234.5678901234;
const PERC_LONGO = 0.0833333333;

let falhas = 0;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : `  → ${detalhe}`}`);
  if (!passou) falhas++;
};

// ── Colunas de teste ─────────────────────────────────────────────────────────
// Editáveis + numéricas (precisão) + TODAS as calculadas (caixa das notas).
// `tipoObra` fica de fora de propósito: é obrigatória no modelo e o teste
// precisa provar que ela entra mesmo quando a grade não a mostra.
const editaveis: ExportCol[] = [
  { id: "produto", header: "Obra", getValue: () => "Novela X", type: "text", editable: true },
  {
    id: "origemDespesa",
    header: "Origem da Despesa",
    getValue: () => "Venda",
    type: "enum",
    editable: true,
  },
  { id: "funcao", header: "Função", getValue: () => "Roteirista", type: "enum", editable: true },
  {
    id: "contratoVendaVendaBruta",
    header: "Venda bruta",
    getValue: () => VALOR_LONGO,
    type: "money",
    editable: true,
  },
  {
    id: "contratoVendaPercVenda",
    header: "% sobre venda",
    getValue: () => PERC_LONGO,
    type: "percent",
    editable: true,
  },
  {
    id: "capitulosReexibidos",
    header: "Capítulos reexibidos",
    getValue: () => 12.123456789,
    type: "number",
    editable: true,
  },
];
const calculadas: ExportCol[] = Object.keys(FORMULAS).map((id) => ({
  id,
  header: FORMULAS[id].titulo,
  getValue: () => 1500,
  type: "money",
  computed: true,
}));
const visiveis = [...editaveis, ...calculadas];
// Universo completo da grade: é de onde saem as obrigatórias que estão ocultas.
const todas: ExportCol[] = [
  ...visiveis,
  {
    id: "tipoObra",
    header: "Tipo de obra",
    getValue: () => "Novela",
    type: "enum",
    editable: true,
  },
];

const linha = { id: 1 } as unknown as ConexoRow;

async function abrir(cols: ExportCol[], modo: ModoExport, rows: ConexoRow[]) {
  const wb = await buildConexosWorkbook(rows, cols, modo);
  const zip = await JSZip.loadAsync(await escreverWorkbook(wb));
  const ler = async (n: string) => (await zip.file(n)?.async("string")) ?? "";
  return {
    sheet: await ler("xl/worksheets/sheet1.xml"),
    dicionario: await ler("xl/worksheets/sheet2.xml"),
    styles: await ler("xl/styles.xml"),
    compartilhadas: await ler("xl/sharedStrings.xml"),
    vml: await ler("xl/drawings/vmlDrawing1.vml"),
    comentarios: await ler("xl/comments1.xml"),
  };
}

const protecao = (xml: string) => xml.match(/<sheetProtection[^>]*\/>/)?.[0] ?? "";
/** A linha 1 está oculta? É onde moram os ids técnicos desde a 1.1.1. */
const linha1Oculta = (xml: string) =>
  /<row r="1"[^>]*hidden="1"/.test(xml) || /<row r="1"[^>]*hidden="true"/.test(xml);
/** O filtro começa na linha 2? Se começasse na 1, ordenar moveria os ids. */
const filtroComecaNa2 = (xml: string) => /<autoFilter ref="A2:/.test(xml);
/** O filtro existe e cobre o cabeçalho (linha 2, desde a 1.1.1)? */
const temAutoFilter = (xml: string) => /<autoFilter ref="A2:[A-Z]+\d+"/.test(xml);
const linhasDe = (xml: string) => [...xml.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]));

/**
 * A célula está TRAVADA? Lê o `s` da célula no XML da planilha e o `xf`
 * correspondente em `cellXfs`: sem `<protection locked="0"/>`, vale o padrão do
 * Excel, que é travado. Célula ausente do XML herda o estilo da coluna.
 */
function travada(a: { sheet: string; styles: string }, ref: string): boolean {
  const xfs = [
    ...(a.styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "").matchAll(
      /<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g,
    ),
  ].map((m) => m[0]);
  const cel = a.sheet.match(new RegExp(`<c r="${ref}"[^>]*>`))?.[0];
  let s = Number(cel?.match(/ s="(\d+)"/)?.[1] ?? NaN);
  if (!cel) {
    const col = ref.replace(/\d+$/, "");
    const n = col.split("").reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0);
    const def = [...a.sheet.matchAll(/<col\b[^>]*\/>/g)]
      .map((m) => m[0])
      .find(
        (c) => Number(c.match(/min="(\d+)"/)?.[1]) <= n && Number(c.match(/max="(\d+)"/)?.[1]) >= n,
      );
    s = Number(def?.match(/style="(\d+)"/)?.[1] ?? 0);
  }
  return !/locked="0"/.test(xfs[s] ?? "");
}

/** Letra da coluna cujo id técnico (linha 1) é `id`. */
function letraDe(a: { sheet: string; compartilhadas: string }, id: string): string {
  const textos = [...a.compartilhadas.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, ""),
  );
  const linha1 = a.sheet.match(/<row r="1"[\s\S]*?<\/row>/)?.[0] ?? "";
  for (const m of linha1.matchAll(/<c r="([A-Z]+)1"([^>]*)>([\s\S]*?)<\/c>/g)) {
    const v = m[3].match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? m[3].replace(/<[^>]+>/g, "");
    const texto = /t="s"/.test(m[2]) ? textos[Number(v)] : v;
    if (texto === id) return m[1];
  }
  return "";
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('MODO "dados" — arquivo para ATUALIZAR\n');
// ─────────────────────────────────────────────────────────────────────────────
{
  const a = await abrir(visiveis, "dados", [linha, linha, linha]);
  const rows = linhasDe(a.sheet);
  const ultima = rows[rows.length - 1] ?? 0;
  // 1 cabeçalho + 1 metadados + 3 dados = 5. Qualquer linha além disso é branca.
  diga(ultima === 5, "termina na última linha real, sem linhas em branco", `última = ${ultima}`);
  diga(protecao(a.sheet).includes('sheet="1"'), "planilha protegida");
  diga(
    protecao(a.sheet).includes('formatColumns="0"') && protecao(a.sheet).includes('formatRows="0"'),
    "permite redimensionar coluna e linha",
  );
  diga(
    !protecao(a.sheet).includes('insertRows="0"'),
    "NÃO permite inserir linha (linha nova viraria inclusão)",
    protecao(a.sheet),
  );
  // O filtro só serve se a proteção liberar. Lembrando a inversão do OOXML:
  // autoFilter="0" LIBERA; a ausência do atributo PROÍBE.
  diga(
    temAutoFilter(a.sheet),
    "tem AutoFilter no cabeçalho",
    a.sheet.match(/<autoFilter[^>]*>/)?.[0],
  );
  diga(
    protecao(a.sheet).includes('autoFilter="0"'),
    "permite USAR o filtro (sem isto as setas aparecem e não abrem)",
    protecao(a.sheet),
  );
  diga(linha1Oculta(a.sheet), "os ids técnicos estão na linha 1, OCULTA");
  diga(
    filtroComecaNa2(a.sheet),
    "o filtro começa na linha 2 — os ids ficam fora do alcance dele",
    a.sheet.match(/<autoFilter[^>]*>/)?.[0],
  );
  diga(
    protecao(a.sheet).includes('sort="0"'),
    "permite ORDENAR (seguro agora que os ids estão fora do filtro)",
    protecao(a.sheet),
  );
  diga(a.dicionario.length > 0, "aba Dicionário presente (há colunas calculadas)");

  const calcD = letraDe(a, calculadas[0].id);
  const edD = letraDe(a, "produto");
  diga(
    !!calcD && !travada(a, `${calcD}3`),
    "calculada DESTRAVADA na área de dados (aceita colar)",
    calcD,
  );
  diga(!!edD && !travada(a, `${edD}3`), "editável destravada", edD);
  diga(travada(a, `${letraDe(a, "id")}3`), "ID continua travado (é a chave da atualização)");
  diga(!!calcD && travada(a, `${calcD}2`), "cabeçalho da calculada continua travado");

  const linha3 = a.sheet.match(/<row r="3"[\s\S]*?<\/row>/)?.[0] ?? "";
  diga(linha3.includes(String(VALOR_LONGO)), "valor gravado mantém a precisão total");
  diga(linha3.includes(String(PERC_LONGO)), "percentual gravado mantém a precisão total");

  const fmt = [...a.styles.matchAll(/<numFmt[^>]*formatCode="([^"]+)"/g)].map((m) => m[1]);
  const numerico = fmt.find((f) => f.startsWith("#,##0.0")) ?? "";
  // Mostra as casas que o sistema GUARDA — nem menos (o usuário leria um
  // número que não é o do sistema), nem mais (sugeriria que a 9ª casa entra).
  diga(
    (numerico.split(".")[1] ?? "").length === CASAS_DECIMAIS_MAX,
    `formato numérico comporta ${CASAS_DECIMAIS_MAX} casas decimais (${numerico})`,
  );

  // Caixa das notas dimensionada ao texto (regressão da correção anterior).
  const apertadas = [...a.vml.matchAll(/<v:shape\b[\s\S]*?<\/v:shape>/g)].filter((m) => {
    const s = m[0];
    const col = Number(s.match(/<x:Column>(\d+)<\/x:Column>/)?.[1] ?? -1);
    const id = (visiveis.some((c) => c.id === "id") ? visiveis : [{ id: "id" }, ...visiveis])[col]
      ?.id;
    const texto = notaPlanilha(id ?? "");
    if (!texto) return false;
    const l = texto.split("\n");
    return (
      Number(s.match(/width:([\d.]+)pt/)?.[1] ?? 0) < Math.max(...l.map((x) => x.length)) * 2.35 ||
      Number(s.match(/height:([\d.]+)pt/)?.[1] ?? 0) < l.length * 10.5
    );
  });
  diga(apertadas.length === 0, "toda nota de fórmula cabe inteira na sua caixa");
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nMODO "modelo" — arquivo para INCLUIR\n');
// ─────────────────────────────────────────────────────────────────────────────
{
  const cols = colunasDoModelo(visiveis, todas);
  const a = await abrir(cols, "modelo", [linha, linha, linha]);
  const rows = linhasDe(a.sheet);

  diga(
    cols.filter((c) => c.computed === true).length === calculadas.length,
    "traz as colunas calculadas (retrato completo do registro)",
    `${cols.filter((c) => c.computed === true).length} de ${calculadas.length}`,
  );
  const ids = new Set(cols.map((c) => c.id));
  const faltando = COLUNAS_OBRIGATORIAS_MODELO.filter((id) => !ids.has(id));
  diga(faltando.length === 0, "traz as obrigatórias, mesmo as ocultas na grade", faltando.join());

  // A 3ª linha é a primeira em branco: se tiver <v>, entrou dado no modelo.
  const linha3 = a.sheet.match(/<row r="3"[\s\S]*?<\/row>/)?.[0] ?? "";
  diga(!/<v>/.test(linha3), "nenhuma linha de dados, mesmo recebendo linhas", linha3.slice(0, 80));
  diga(rows.length === 2 + 1000, "1.000 linhas em branco formatadas", `${rows.length - 2} linhas`);

  // Protegida (o cabeçalho trava), mas SEM virar teto: no OOXML o
  // atributo em "0" LIBERA a ação. Colar com formatação exige `formatCells`, e
  // estender o modelo exige `insertRows`.
  const p = protecao(a.sheet);
  diga(
    /sheet="1"/.test(p) && /formatCells="0"/.test(p) && /insertRows="0"/.test(p),
    "protegida, mas dá para colar formatação e inserir linhas",
    p,
  );
  diga(
    temAutoFilter(a.sheet),
    "tem AutoFilter no cabeçalho",
    a.sheet.match(/<autoFilter[^>]*>/)?.[0],
  );
  diga(/autoFilter="0"/.test(p), "permite USAR o filtro", p);
  diga(linha1Oculta(a.sheet), "os ids técnicos estão na linha 1, OCULTA");
  diga(
    filtroComecaNa2(a.sheet),
    "o filtro começa na linha 2",
    a.sheet.match(/<autoFilter[^>]*>/)?.[0],
  );
  diga(/sort="0"/.test(p), "permite ORDENAR (os ids estão fora do intervalo do filtro)", p);
  diga(a.dicionario.length > 0, "aba Dicionário presente (explica as calculadas)");

  // Os avisos de preenchimento têm de chegar ao arquivo.
  diga(
    a.comentarios.includes("OBRIGATÓRIA") && a.comentarios.includes("Deixe VAZIO"),
    "notas de preenchimento presentes (obrigatórias e coluna ID)",
  );
  diga(
    a.comentarios.includes("ignorado na importação"),
    "coluna calculada avisa, no cabeçalho, que o colado nela é ignorado",
  );
  const calcM = letraDe(a, calculadas[0].id);
  diga(
    !!calcM && !travada(a, `${calcM}3`),
    "calculada DESTRAVADA na área de dados (aceita colar)",
    calcM,
  );
  diga(
    !!calcM && !travada(a, `${calcM}5000`),
    "calculada aberta também abaixo das 1.000 linhas",
    calcM,
  );
  diga(!!calcM && travada(a, `${calcM}2`), "cabeçalho da calculada continua travado");
  diga(!!calcM && travada(a, `${calcM}1`), "id técnico da calculada (linha 1) continua travado");

  // O bloqueio do Excel se desfaz com "Desproteger planilha". A garantia de
  // que nada é gravado vem daqui: nenhuma coluna calculada existe no mapa de escrita
  // da importação, então o valor digitado nelas não tem para onde ir.
  const graváveis = Object.keys(FORMULAS).filter((id) => id in CAMPOS);
  diga(
    graváveis.length === 0,
    `nenhuma das ${Object.keys(FORMULAS).length} calculadas pode ser gravada pela importação`,
    graváveis.join(),
  );
  diga(
    (a.sheet + a.styles).length > 0 &&
      [...a.sheet.matchAll(/<row r="2"[\s\S]*?<\/row>/g)].length === 1,
    "cabeçalho único na linha 2 (a 1 guarda os ids técnicos)",
  );
}

// ── Mais de 15 dígitos: calculada vai como NÚMERO, editável como TEXTO ───────
// Texto preserva a volta na importação (só faz sentido no que se importa). Na
// calculada ele só tirava o valor da SOMA do Excel: 5 valores assim sumiam
// R$ 538.579,04 do D.C. Pagos do cliente (diagnóstico de 09/10/2026).
{
  console.log("\n=== mais de 15 dígitos significativos ===");
  const LONGO = "101212.6892701891";
  const cols: ExportCol[] = [
    {
      id: "contratoVendaVendaBruta",
      header: "Venda bruta",
      getValue: () => LONGO,
      type: "money",
      editable: true,
    },
    { id: "dcPagos", header: "D.C. Pagos", getValue: () => LONGO, type: "money", computed: true },
  ];
  const wb = await buildConexosWorkbook([linha], cols, "dados");
  const ws = wb.getWorksheet("Conexos")!;
  const ed = ws.getRow(3).getCell(2).value;
  const calc = ws.getRow(3).getCell(3).value;
  diga(
    typeof calc === "number" && Math.abs(calc - 101212.6892701891) < 1e-9,
    "calculada saiu como NÚMERO (entra na SOMA)",
    `${typeof calc} ${String(calc)}`,
  );
  diga(
    ed === "101212,6892701891",
    "editável continua TEXTO exato (volta inteira na importação)",
    `${typeof ed} ${String(ed)}`,
  );
}

console.log(falhas === 0 ? "\nTudo certo." : `\n${falhas} verificação(ões) falharam.`);
process.exit(falhas === 0 ? 0 : 1);
