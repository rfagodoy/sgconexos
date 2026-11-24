/**
 * A PLANILHA DE CORREÇÃO da conferência (1.2.2, "Proposta 2", aprovada em
 * 17/10). Só do servidor.
 *
 * São os conexos de um motivo (o botão do cartão) ou de todos os motivos que
 * têm correção pela planilha ("Baixar todas para corrigir"), no LAYOUT DA
 * IMPORTAÇÃO, prontos para importar de volta como atualização:
 *
 *   - as colunas, a ordem e os títulos são os da planilha da carga conferida
 *     (`conexos_import.colunas`, migração 020). Na conferência da base
 *     inteira, que não vem de uma carga, é o modelo de importação: as colunas
 *     editáveis da grade, que a tela manda (os títulos só existem lá);
 *   - os valores são os ATUAIS do sistema, lidos com as mesmas expressões da
 *     grade (`CONEXO_COLUMNS`). Coluna que não dá para ler sai em branco, e
 *     célula em branco não apaga nada na importação;
 *   - a célula que a conferência aponta vem em VERDE, já com o valor do
 *     SharePoint (o comentário guarda o antigo), ou em AMARELO, com o valor do
 *     sistema, quando o SharePoint está em branco (ver `correcao.ts`);
 *   - colunas de apoio no começo, sem id técnico na linha 1: a importação as
 *     ignora. Em "todas", os conexos vêm agrupados por motivo (agrupamento do
 *     Excel, + / −), com uma linha de título por grupo, que a importação pula
 *     porque não tem dado em coluna nenhuma com id técnico;
 *   - abre com o cursor na primeira célula a corrigir, já à vista;
 *   - a aba "Resumo" (a segunda: a importação só lê a primeira) lista os
 *     motivos, com um link para a primeira célula de cada um.
 *
 * Um conexo aparece uma vez só: cada conexo diferente tem UM motivo na
 * conferência, e a importação, com ID repetido, só leva a primeira linha.
 *
 * Capítulos reexibidos (1.2.3) é da REEXIBIÇÃO, compartilhada pelo elenco: o
 * valor importado vale para todos os conexos dela. Só vem em verde quando o
 * SharePoint é unânime para a reexibição inteira (`decidirCompartilhado`).
 */
import ExcelJS from "exceljs";
import { query, queryOne } from "@/db/client";
import { lerDecimal } from "@/lib/decimal-sql";
import { decimalDoBanco } from "@/lib/decimal";
import type { CalculadosInput } from "../calculados";
import type { DadosLinha } from "./execucao";
import { buildApplies, CONEXO_COLUMNS } from "../columns-sql";
import { FROM_INSUMOS } from "../insumos-rf007";
import { reordenarZip } from "../planilha-inconsistencias";
import {
  decidirCelula,
  decidirCompartilhado,
  numeroParaCelula,
  valorDoSharepointParaPlanilha,
  type DecisaoCompartilhado,
} from "./correcao";
import { formatarInsumo, rotuloDoInsumo } from "./motivos";
import { linhasDoMotivo } from "./planilha";
import {
  COMPARTILHADOS_PELA_PLANILHA,
  CORRIGIVEIS_PELA_PLANILHA,
  insumosCompartilhados,
  temPlanilhaDeCorrecao,
  type Motivo,
} from "./tipos";

export interface ColunaLayout {
  id: string;
  rotulo: string;
}

const recusa = (statusCode: number, mensagem: string) =>
  Object.assign(new Error(mensagem), { statusCode });

const AZUL = "FF1F4E79";
const BRANCO = "FFFFFFFF";
const VERDE = "FFC6EFCE";
const VERDE_TEXTO = "FF006100";
const AMARELO = "FFFFE9A8";
const VERDE_CLARO = "FFE6F4EA";
const AMARELO_CLARO = "FFFFF4D6";
const CINZA_CLARO = "FFF1F5F9";
const AZUL_CLARO = "FFE8EFFC";
const TITULO_GRUPO = "FFFFF7ED";
const BORDA = { style: "thin" as const, color: { argb: "FFD9D9D9" } };
const NUM_FMT = "#,##0.00########";

/** Conexos lidos do sistema por consulta. */
const LOTE = 2_000;

const ID_CF = /^cf:([A-Za-z0-9_]+)$/;

/** Letra da coluna do Excel (1 → A, 27 → AA). */
function letra(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26))
    s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** Layout que veio da tela: só ids conhecidos, sem repetir, com o ID. */
export function layoutValido(cols: unknown): ColunaLayout[] {
  if (!Array.isArray(cols)) return [];
  const vistos = new Set<string>();
  const out: ColunaLayout[] = [];
  for (const c of cols.slice(0, 500)) {
    const id = typeof c?.id === "string" ? c.id : "";
    if (!id || vistos.has(id) || !(Object.hasOwn(CONEXO_COLUMNS, id) || ID_CF.test(id))) continue;
    vistos.add(id);
    out.push({ id, rotulo: String(c?.rotulo ?? id).slice(0, 200) });
  }
  return out;
}

type Tipo = "numero" | "data" | "texto";

function tipoDaColuna(id: string, tiposCf: Map<string, string>): Tipo {
  const cf = ID_CF.exec(id)?.[1];
  if (cf) {
    const t = tiposCf.get(cf);
    return t === "numero" || t === "valor" ? "numero" : t === "data" ? "data" : "texto";
  }
  const t = CONEXO_COLUMNS[id]?.type;
  if (t === "money" || t === "number" || t === "percent") return "numero";
  if (t === "date") return "data";
  return "texto";
}

/** O valor do sistema numa célula, no formato que a importação lê de volta. */
function celulaDoSistema(tipo: Tipo, id: string, v: unknown): ExcelJS.CellValue {
  if (v === null || v === undefined || v === "") return null;
  if (id === "id") return Number.isFinite(Number(v)) ? Number(v) : String(v);
  if (tipo === "numero") {
    const d = decimalDoBanco(v);
    return d === null ? String(v) : numeroParaCelula(d);
  }
  if (tipo === "data") {
    if (v instanceof Date) return v;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : String(v);
  }
  return String(v);
}

interface AnaliseCompartilhado {
  decisao: DecisaoCompartilhado;
  /** Conexos do cadastro no sistema. */
  noCadastro: number;
  /** O valor do SharePoint em cada conexo do cadastro que difere. */
  valores: unknown[];
}

/**
 * Para cada insumo de cadastro compartilhado, como fica a célula de cada
 * conexo: olha TODOS os conexos da conferência que diferem nesse insumo (de
 * qualquer motivo), agrupados pelo cadastro, e quantos conexos o cadastro tem.
 */
async function analisarCompartilhados(
  id: string,
  insumos: string[],
): Promise<Map<string, Map<string, AnaliseCompartilhado>>> {
  const out = new Map<string, Map<string, AnaliseCompartilhado>>();
  for (const k of insumos) {
    const { ligacao } = COMPARTILHADOS_PELA_PLANILHA[k];
    const caminho = `'$.i.${k}'`;
    const linhas = await query<{ conexo_id: string; cadastro: string; par: string }>(
      `select l.conexo_id, c.${ligacao} as cadastro, json_query(l.dados, ${caminho}) as par
         from conferencias_linhas l join conexos c on c.id = l.conexo_id
        where l.conferencia_id = @p0 and json_query(l.dados, ${caminho}) is not null
          and c.${ligacao} is not null`,
      [id],
    );
    const porCadastro = new Map<string, { conexo: string; sp: unknown }[]>();
    for (const r of linhas) {
      let sp: unknown = null;
      try {
        sp = (JSON.parse(r.par) as [unknown, unknown])[1];
      } catch {
        /* par ilegível: conta como vazio, e o vazio diverge dos outros */
      }
      const lista = porCadastro.get(r.cadastro) ?? [];
      lista.push({ conexo: r.conexo_id, sp });
      porCadastro.set(r.cadastro, lista);
    }
    const contagem = new Map<string, number>();
    const cadastros = [...porCadastro.keys()];
    for (let i = 0; i < cadastros.length; i += LOTE) {
      const rows = await query<{ cadastro: string; n: number }>(
        `select ${ligacao} as cadastro, count(*) as n from conexos
          where ${ligacao} in (select value from openjson(@p0)) group by ${ligacao}`,
        [JSON.stringify(cadastros.slice(i, i + LOTE))],
      );
      for (const r of rows) contagem.set(r.cadastro, Number(r.n));
    }
    const porConexo = new Map<string, AnaliseCompartilhado>();
    for (const [cadastro, lista] of porCadastro) {
      const valores = lista.map((x) => x.sp);
      const noCadastro = contagem.get(cadastro) ?? lista.length;
      const analise = { decisao: decidirCompartilhado(valores, noCadastro), noCadastro, valores };
      for (const x of lista) porConexo.set(x.conexo, analise);
    }
    out.set(k, porConexo);
  }
  return out;
}

/** O valor de cada coluna do layout, para um lote de conexos. */
async function valoresAtuais(
  ids: string[],
  layout: ColunaLayout[],
): Promise<Map<string, Record<string, unknown>>> {
  const nativas = layout.filter((c) => c.id in CONEXO_COLUMNS);
  const cfs = layout.flatMap((c) => {
    const nome = ID_CF.exec(c.id)?.[1];
    return nome ? [{ id: c.id, nome }] : [];
  });
  const tipos = (id: string) => CONEXO_COLUMNS[id]?.type;
  const select = [
    `c.id as [__id]`,
    ...nativas.map((c) => {
      const t = tipos(c.id);
      const expr = CONEXO_COLUMNS[c.id].expr;
      return t === "money" || t === "number" || t === "percent"
        ? `${lerDecimal(expr)} as [${c.id}]`
        : `${expr} as [${c.id}]`;
    }),
    ...cfs.map((c, i) => `JSON_VALUE(c.custom_fields, '$.${c.nome}') as [__cf${i}]`),
  ].join(", ");
  const rows = await query<Record<string, unknown>>(
    `select ${select} ${FROM_INSUMOS}${buildApplies(nativas.map((c) => c.id))}
      where c.id in (select value from openjson(@p0))`,
    [JSON.stringify(ids)],
  );
  const out = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    cfs.forEach((c, i) => (r[c.id] = r[`__cf${i}`]));
    out.set(String(r.__id), r);
  }
  return out;
}

export async function gravarPlanilhaCorrecao(
  id: string,
  chave: string | undefined,
  destino: string,
  temporario: string,
  layoutDaTela: ColunaLayout[],
): Promise<{ nome: string; linhas: number }> {
  const cab = await queryOne<{
    arquivo_nome: string | null;
    alcance: string;
    import_id: string | null;
  }>(
    `select arquivo_nome, alcance, import_id from conferencias where id = @p0 and status = 'PRONTA'`,
    [id],
  );
  if (!cab) throw recusa(404, "Conferência não encontrada ou ainda não terminou.");

  const todosOsMotivos = (
    await query<{ dados: string }>(
      `select dados from conferencias_motivos where conferencia_id = @p0 order by ordem`,
      [id],
    )
  ).map((r) => JSON.parse(r.dados) as Motivo);
  const motivos = todosOsMotivos.filter(
    (m) => (!chave || m.chave === chave) && temPlanilhaDeCorrecao(m),
  );
  if (chave && !todosOsMotivos.some((m) => m.chave === chave))
    throw recusa(404, "Motivo não encontrado nesta conferência.");
  if (!motivos.length)
    throw recusa(
      400,
      chave
        ? "Este motivo não se corrige pela planilha: a correção é no sistema ou no SharePoint."
        : "Nenhum motivo desta conferência se corrige pela planilha.",
    );
  const todas = !chave;
  const compartilhados = await analisarCompartilhados(id, [
    ...new Set(motivos.flatMap(insumosCompartilhados)),
  ]);

  // ── Layout ───────────────────────────────────────────────────────────────
  let layout: ColunaLayout[] = [];
  if (cab.alcance === "CARGA" && cab.import_id) {
    const imp = await queryOne<{ colunas: string | null }>(
      `select colunas from conexos_import where id = @p0`,
      [cab.import_id],
    );
    try {
      layout = imp?.colunas ? layoutValido(JSON.parse(imp.colunas)) : [];
    } catch {
      layout = [];
    }
  }
  if (!layout.length) layout = layoutDaTela;
  if (!layout.some((c) => c.id === "id")) layout = [{ id: "id", rotulo: "ID" }, ...layout];
  // A coluna a corrigir que o layout não tem entra no fim, com o id técnico.
  for (const m of motivos)
    for (const k of m.insumos ?? []) {
      const col = CORRIGIVEIS_PELA_PLANILHA[k];
      if (col && !layout.some((c) => c.id === col))
        layout.push({ id: col, rotulo: rotuloDoInsumo(k as keyof CalculadosInput) });
    }
  const tiposCf = new Map(
    (
      await query<{ nome_tecnico: string; tipo: string }>(
        `select nome_tecnico, tipo from conexos_colunas_usuario`,
      )
    ).map((r) => [r.nome_tecnico, r.tipo]),
  );
  const tipos = layout.map((c) => tipoDaColuna(c.id, tiposCf));
  const posicao = new Map(layout.map((c, i) => [c.id, i]));

  const extras = todas
    ? ["Divergência", "O que mudou", "Valor antigo", "O que fazer"]
    : ["O que mudou", "Valor antigo", "O que fazer"];
  const E = extras.length;
  const colunaExcel = (k: string) => E + posicao.get(CORRIGIVEIS_PELA_PLANILHA[k])! + 1;

  // Onde o cursor abre: a primeira célula a corrigir. Em "todas", a linha 3 é
  // o título do primeiro grupo.
  const primeiraLinha = todas ? 4 : 3;
  const colAtiva = colunaExcel(motivos[0].insumos![0]);
  const ativa = `${letra(colAtiva)}${primeiraLinha}`;
  // A rolagem põe a célula à vista com três colunas de contexto à esquerda.
  const colTopo = colAtiva > 8 ? colAtiva - 3 : 1;

  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: temporario,
    useStyles: true,
    useSharedStrings: false,
  });
  const ws = wb.addWorksheet("Conexos", {
    views: [
      {
        state: "frozen",
        ySplit: 2,
        topLeftCell: `${letra(colTopo)}3`,
        activeCell: ativa,
      },
    ],
    properties: { outlineLevelRow: todas ? 1 : 0, outlineProperties: { summaryBelow: false } },
  } as Partial<ExcelJS.AddWorksheetOptions>);
  ws.columns = [
    ...(todas ? [{ width: 34 }] : []),
    { width: 30 },
    { width: 28 },
    { width: 34 },
    ...layout.map((c) => ({ width: Math.min(Math.max(c.rotulo.length + 2, 11), 32) })),
  ];

  // Linha 1: ids técnicos (oculta). As de apoio ficam sem id: a importação as ignora.
  const meta = ws.addRow([...Array(E).fill(""), ...layout.map((c) => c.id)]);
  meta.hidden = true;
  meta.commit();
  const rot = ws.addRow([...extras, ...layout.map((c) => c.rotulo || c.id)]);
  rot.height = 30;
  const corApoio = todas
    ? ["FF7C2D12", "FF15803D", "FF475569", AZUL]
    : ["FF15803D", "FF475569", AZUL];
  rot.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: BRANCO } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: i <= E ? corApoio[i - 1] : AZUL },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  rot.commit();

  let numeroDaLinha = 2;
  let total = 0;
  let ausentes = 0;
  const resumo: {
    titulo: string;
    conexos: number;
    trocadas: number;
    decidir: number;
    ir: string;
    fazer: string;
  }[] = [];

  for (const [n, m] of motivos.entries()) {
    const insumos = (m.insumos ?? []) as (keyof CalculadosInput)[];
    const item = {
      titulo: m.titulo,
      conexos: 0,
      trocadas: 0,
      decidir: 0,
      ir: "",
      fazer: m.comoCorrigir.join(" "),
    };
    if (todas) {
      const t = ws.addRow([`${n + 1} · ${m.titulo} (${m.linhas.toLocaleString("pt-BR")})`]);
      numeroDaLinha++;
      t.font = { bold: true, color: { argb: "FF7C2D12" } };
      for (let c = 1; c <= E + layout.length; c++)
        t.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: TITULO_GRUPO } };
      t.commit();
    }

    let lote: { conexoId: string; dados: DadosLinha }[] = [];
    const escreverLote = async () => {
      if (!lote.length) return;
      const atuais = await valoresAtuais(
        lote.map((l) => l.conexoId),
        layout,
      );
      for (const l of lote) {
        const atual = atuais.get(l.conexoId);
        if (!atual) {
          ausentes++; // excluído depois da conferência
          continue;
        }
        const decisoes = insumos.map((k) => {
          const [sis, sp] = l.dados.i[k] ?? [null, null];
          let d = decidirCelula(k, sis, sp);
          let porque = d === "decidir" ? "em branco no SharePoint" : "";
          /** Linha a mais no comentário da célula (cadastro compartilhado). */
          let nota = "";
          const comp = COMPARTILHADOS_PELA_PLANILHA[k];
          if (comp && d === "trocar") {
            const a = compartilhados.get(k)?.get(l.conexoId);
            const n = a?.noCadastro ?? 0;
            if (!a || a.decisao !== "trocar") {
              d = "decidir";
              if (!a) {
                porque = `sem ${comp.cadastro}`;
                nota = `O conexo não está ligado a uma ${comp.cadastro}.`;
              } else if (a.decisao === "divergente") {
                const lista = [...new Set(a.valores.map((v) => formatarInsumo(k, v)))].join(", ");
                porque = `valores diferentes no SharePoint para a mesma ${comp.cadastro}`;
                nota =
                  `O SharePoint tem valores diferentes para os conexos desta ${comp.cadastro}: ${lista}. ` +
                  `O valor importado vale para os ${n} conexos dela: decida qual é o certo.`;
              } else {
                porque = `a ${comp.cadastro} tem outros conexos`;
                nota =
                  `A ${comp.cadastro} tem ${n} conexos e ${a.valores.length} ${a.valores.length === 1 ? "está nesta lista, com" : "estão nesta lista, todos com"} ${formatarInsumo(k, sp)} no SharePoint. ` +
                  `O valor importado vale para os ${n}: confira os outros antes de trocar.`;
              }
            } else nota = `Vale para os ${n} conexos desta ${comp.cadastro}.`;
          }
          return { k, sis, sp, d, porque, nota };
        });
        const trocadas = decisoes.filter((x) => x.d === "trocar");
        const decidir = decisoes.filter((x) => x.d === "decidir");
        const nomes = (xs: typeof decisoes) => xs.map((x) => rotuloDoInsumo(x.k)).join(", ");
        const mudou =
          [
            trocadas.length ? `Trocado pelo SharePoint: ${nomes(trocadas)}` : "",
            decidir.length
              ? `Decidir: ${decidir.map((x) => `${rotuloDoInsumo(x.k)} (${x.porque})`).join(", ")}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ") || "Sem troca: só casas além da 10ª";
        const antigo = decisoes
          .map((x) => `${rotuloDoInsumo(x.k)}: ${formatarInsumo(x.k, x.sis)}`)
          .join(" · ");
        const fazer = decidir.length
          ? "Decida o valor das células amarelas e importe."
          : "Confira as células verdes e importe.";

        const valores: ExcelJS.CellValue[] = layout.map((c, i) =>
          celulaDoSistema(tipos[i], c.id, atual[c.id]),
        );
        for (const x of trocadas) {
          const i = posicao.get(CORRIGIVEIS_PELA_PLANILHA[x.k])!;
          valores[i] = valorDoSharepointParaPlanilha(x.k, x.sp);
        }
        const row = ws.addRow([...(todas ? [m.titulo] : []), mudou, antigo, fazer, ...valores]);
        numeroDaLinha++;
        if (todas) row.outlineLevel = 1;
        const apoio = (c: number, argb: string) => {
          const cell = row.getCell(c);
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
          cell.alignment = { vertical: "top", wrapText: false };
        };
        if (todas) apoio(1, TITULO_GRUPO);
        apoio(E - 2, decidir.length ? AMARELO_CLARO : VERDE_CLARO);
        apoio(E - 1, CINZA_CLARO);
        apoio(E, AZUL_CLARO);
        layout.forEach((_c, i) => {
          const cell = row.getCell(E + i + 1);
          cell.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
          if (tipos[i] === "numero") cell.numFmt = NUM_FMT;
          else if (tipos[i] === "data") cell.numFmt = "dd/mm/yyyy";
        });
        for (const x of [...trocadas, ...decidir]) {
          const c = colunaExcel(x.k);
          const cell = row.getCell(c);
          const troca = x.d === "trocar";
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: troca ? VERDE : AMARELO },
          };
          if (troca) cell.font = { bold: true, color: { argb: VERDE_TEXTO } };
          cell.note = {
            texts: [
              {
                font: { size: 8, name: "Calibri" },
                text: troca
                  ? `Trocado pelo valor do SharePoint.\nAntes: ${formatarInsumo(x.k, x.sis)}\nAgora: ${formatarInsumo(x.k, x.sp)}${x.nota ? `\n${x.nota}` : ""}`
                  : x.nota
                    ? `${x.nota}\nNo sistema: ${formatarInsumo(x.k, x.sis)}\nNo SharePoint: ${formatarInsumo(x.k, x.sp)}`
                    : `Em branco no SharePoint.\nNo sistema: ${formatarInsumo(x.k, x.sis)}\nSe o sistema está certo, corrija o SharePoint.`,
              },
            ],
            margins: { insetmode: "custom", inset: [0.05, 0.05, 0.05, 0.05] },
          };
          if (!item.ir) item.ir = `${letra(c)}${numeroDaLinha}`;
        }
        item.trocadas += trocadas.length;
        item.decidir += decidir.length;
        item.conexos++;
        row.commit();
        total++;
      }
      lote = [];
    };
    for await (const l of linhasDoMotivo(id, m.chave)) {
      lote.push(l);
      if (lote.length >= LOTE) await escreverLote();
    }
    await escreverLote();
    resumo.push(item);
  }

  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: Math.max(numeroDaLinha, 3), column: E + layout.length },
  };
  ws.commit();

  // ── Resumo ───────────────────────────────────────────────────────────────
  const rs = wb.addWorksheet("Resumo", { views: [{ state: "frozen", ySplit: 4 }] });
  rs.columns = [8, 52, 12, 14, 14, 14, 70].map((width) => ({ width }));
  const titulo = rs.addRow([`Planilha de correção · ${cab.arquivo_nome ?? "SharePoint"}`]);
  titulo.font = { bold: true, size: 13 };
  titulo.commit();
  const legenda = rs.addRow([
    "",
    "Verde: já trocado pelo valor do SharePoint (o comentário mostra o antigo). Amarelo: decida (em branco no SharePoint, ou Capítulos reexibidos de uma reexibição em que o SharePoint não é unânime; o comentário diz qual). Importe a aba Conexos como atualização.",
  ]);
  legenda.getCell(2).alignment = { wrapText: true, vertical: "top" };
  legenda.height = 30;
  legenda.commit();
  rs.addRow([]).commit();
  const rcab = rs.addRow([
    "Nº",
    "Divergência",
    "Conexos",
    "Trocadas",
    "A decidir",
    "Ir para",
    "Como corrigir",
  ]);
  rcab.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: BRANCO } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
  });
  rcab.commit();
  resumo.forEach((r, i) => {
    const row = rs.addRow([
      i + 1,
      r.titulo,
      r.conexos,
      r.trocadas,
      r.decidir,
      r.ir
        ? {
            formula: `HYPERLINK("#'Conexos'!${r.ir}","Ir para ${r.ir}")`,
            result: `Ir para ${r.ir}`,
          }
        : "",
      r.fazer,
    ]);
    row.getCell(6).font = { color: { argb: "FF0563C1" }, underline: true };
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.getCell(7).alignment = { wrapText: true, vertical: "top" };
    row.commit();
  });
  if (ausentes) {
    rs.addRow([]).commit();
    rs.addRow([
      "",
      `${ausentes.toLocaleString("pt-BR")} conexo(s) da conferência não existem mais no sistema (foram excluídos depois dela) e ficaram de fora.`,
    ]).commit();
  }
  rs.commit();
  await wb.commit();

  // O cabeçalho congelado rola junto com a área de dados: o ExcelJS só grava a
  // rolagem do painel de baixo, e o Excel abriria o cabeçalho na coluna A,
  // desalinhado das colunas que aparecem embaixo.
  await reordenarZip(temporario, destino, {
    "xl/worksheets/sheet1.xml": (xml) =>
      colTopo > 1
        ? xml.replace("<sheetView ", `<sheetView topLeftCell="${letra(colTopo)}1" `)
        : xml,
  });

  const base = (cab.arquivo_nome ?? "sharepoint").replace(/\.xlsx$/i, "");
  return {
    nome: todas
      ? `corrigida - ${base.slice(0, 80)}.xlsx`
      : `corrigida - ${motivos[0].titulo.slice(0, 80)}.xlsx`,
    linhas: total,
  };
}
