/**
 * As planilhas que saem da conferência (1.1.15). Só do servidor.
 *
 *   - AJUSTES: um resumo (totais e motivos) e uma aba por motivo, com cada
 *     conexo, o valor de cada lado e a diferença. Ou só a aba de um motivo,
 *     quando o pedido vem do botão do cartão.
 *   - JÁ CORRIGIDA: os conexos de um motivo "corrigir na planilha" no FORMATO
 *     DA IMPORTAÇÃO (ids técnicos na linha 1, rótulos na 2), com o valor do
 *     SharePoint já colocado. A pessoa confere e importa como atualização.
 *
 * Escritas em fluxo direto no disco: um motivo de 17 mil conexos não passa
 * pela memória inteira.
 */
import ExcelJS from "exceljs";
import { query, queryOne } from "@/db/client";
import type { CalculadosInput } from "../calculados";
import { COLUNA_DO_CAMPO } from "./colunas";
import type { DadosLinha } from "./execucao";
import { CORRIGIVEIS_PELA_PLANILHA, formatarInsumo, rotuloDoInsumo } from "./motivos";
import { CALCULADAS_TEXTO, type CalcId, type Motivo, type ResumoConferencia } from "./tipos";

/**
 * Recusa normal (conferência ou motivo que não existe): o `statusCode` faz a
 * rota devolver 4xx e deixa o caso fora de Administração › Erros. Não usa o
 * `ErroHttp` porque este arquivo entra também no pacote da tela, e a sessão
 * é só do servidor.
 */
const recusa = (statusCode: number, mensagem: string) =>
  Object.assign(new Error(mensagem), { statusCode });

const ONDE: Record<string, string> = {
  planilha: "Corrigir na planilha",
  sistema: "Corrigir no sistema",
  dados: "Corrigir os dados",
  decisao: "Decisão sobre o sistema",
  analisar: "Analisar",
  precisao: "Menos de um centavo",
};

const rotuloCalc = (c: CalcId) => COLUNA_DO_CAMPO.get(c)?.rotulo ?? c;
const MOEDA = "#,##0.00;[Red]-#,##0.00";

/** Nome de aba: até 31 caracteres, sem os proibidos do Excel. */
const nomeDeAba = (s: string, usados: Set<string>) => {
  const base =
    s
      .replace(/[\\/?*[\]:]/g, " ")
      .slice(0, 28)
      .trim() || "Motivo";
  let n = base;
  for (let i = 2; usados.has(n); i++) n = `${base.slice(0, 26)} ${i}`;
  usados.add(n);
  return n;
};

async function motivosDe(id: string, chave?: string): Promise<Motivo[]> {
  const rows = await query<{ dados: string }>(
    `select dados from conferencias_motivos where conferencia_id = @p0 ${chave ? "and chave = @p1" : ""} order by ordem`,
    chave ? [id, chave] : [id],
  );
  return rows.map((r) => JSON.parse(r.dados) as Motivo);
}

/** As linhas de um motivo, em blocos — sem carregar todas de uma vez. */
async function* linhasDoMotivo(id: string, chave: string) {
  let depois = "";
  for (;;) {
    const rows = await query<{ conexo_id: string; dados: string }>(
      `select top 5000 conexo_id, dados from conferencias_linhas
        where conferencia_id = @p0 and motivo = @p1 and conexo_id > @p2
        order by conexo_id`,
      [id, chave, depois],
    );
    if (!rows.length) return;
    for (const r of rows) yield { conexoId: r.conexo_id, dados: JSON.parse(r.dados) as DadosLinha };
    depois = rows[rows.length - 1].conexo_id;
  }
}

/** Ordena IDs como número na saída: o `order by` acima é por texto, para paginar. */
const numerico = (a: string) => (Number.isFinite(Number(a)) ? Number(a) : a);

export async function gravarPlanilhaAjustes(
  id: string,
  destino: string,
  chave?: string,
): Promise<{ nome: string; linhas: number }> {
  const cab = await queryOne<{
    arquivo_nome: string | null;
    criado_em: Date;
    resumo: string | null;
  }>(
    `select arquivo_nome, criado_em, resumo from conferencias where id = @p0 and status = 'PRONTA'`,
    [id],
  );
  if (!cab) throw recusa(404, "Conferência não encontrada ou ainda não terminou.");
  const resumo = cab.resumo ? (JSON.parse(cab.resumo) as ResumoConferencia) : null;
  const motivos = await motivosDe(id, chave);
  if (chave && !motivos.length) throw recusa(404, "Motivo não encontrado nesta conferência.");

  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: destino, useStyles: true });
  const abas = new Set<string>();
  let total = 0;

  if (!chave && resumo) {
    const ws = wb.addWorksheet(nomeDeAba("Resumo", abas));
    ws.columns = [
      { width: 42 },
      { width: 24 },
      { width: 12 },
      { width: 22 },
      { width: 22 },
      { width: 22 },
    ];
    ws.addRow([`Conferência com o SharePoint · ${cab.arquivo_nome ?? ""}`]).font = {
      bold: true,
      size: 13,
    };
    ws.addRow([`Feita em ${new Date(cab.criado_em).toLocaleString("pt-BR")}`]);
    ws.addRow([]);
    ws.addRow(["Coluna", "No sistema", "No SharePoint", "Diferença", "Conexos diferentes"]).font = {
      bold: true,
    };
    for (const [c, t] of Object.entries(resumo.totais) as [
      CalcId,
      NonNullable<ResumoConferencia["totais"][CalcId]>,
    ][]) {
      const r = ws.addRow([rotuloCalc(c), t.sistema, t.sharepoint, t.diferenca, t.conexos]);
      for (const i of [2, 3, 4]) r.getCell(i).numFmt = MOEDA;
      r.commit();
    }
    ws.addRow([]);
    ws.addRow(["Motivo", "Onde corrigir", "Conexos", "Maior efeito (coluna)", "Efeito"]).font = {
      bold: true,
    };
    for (const m of motivos) {
      const [col, ef] =
        (Object.entries(m.efeito) as [CalcId, number][]).sort(
          (a, b) => Math.abs(b[1]) - Math.abs(a[1]),
        )[0] ?? [];
      const r = ws.addRow([
        m.titulo,
        ONDE[m.onde] ?? m.onde,
        m.linhas,
        col ? rotuloCalc(col) : "",
        ef ?? null,
      ]);
      r.getCell(5).numFmt = MOEDA;
      r.commit();
    }
    ws.commit();
  }

  for (const m of motivos) {
    const ws = wb.addWorksheet(nomeDeAba(m.titulo, abas), {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    const insumos = (m.insumos ?? []) as (keyof CalculadosInput)[];
    const cols = [
      ...(Object.keys(m.efeito) as CalcId[]),
      ...(m.textos ?? []).filter((c) => !(c in m.efeito)),
    ];
    const cabecalho = [
      "ID",
      "Obra",
      ...insumos.flatMap((k) => [
        `${rotuloDoInsumo(k)} no sistema`,
        `${rotuloDoInsumo(k)} no SharePoint`,
      ]),
      ...cols.flatMap((c) =>
        CALCULADAS_TEXTO.has(c)
          ? [`${rotuloCalc(c)} no sistema`, `${rotuloCalc(c)} no SharePoint`]
          : [
              `${rotuloCalc(c)} no sistema`,
              `${rotuloCalc(c)} no SharePoint`,
              `Diferença em ${rotuloCalc(c)}`,
            ],
      ),
    ];
    const h = ws.addRow(cabecalho);
    h.font = { bold: true };
    h.commit();
    ws.columns = cabecalho.map((t, i) => ({
      width: i < 2 ? (i === 0 ? 10 : 34) : Math.max(16, Math.min(34, t.length + 2)),
    }));
    for await (const l of linhasDoMotivo(id, m.chave)) {
      const valores: unknown[] = [numerico(l.conexoId), l.dados.o];
      for (const k of insumos) {
        const [a, b] = l.dados.i[k] ?? [null, null];
        valores.push(formatarInsumo(k, a), formatarInsumo(k, b));
      }
      const moedas: number[] = [];
      for (const c of cols) {
        const [a, b] = l.dados.d[c] ?? [null, null];
        if (CALCULADAS_TEXTO.has(c)) valores.push(a ?? "", b ?? "");
        else {
          const na = a == null ? null : Number(a);
          const nb = b == null ? null : Number(b);
          valores.push(na, nb, (na ?? 0) - (nb ?? 0));
          moedas.push(valores.length - 2, valores.length - 1, valores.length);
        }
      }
      const r = ws.addRow(valores);
      for (const i of moedas) r.getCell(i).numFmt = MOEDA;
      r.commit();
      total++;
    }
    ws.commit();
  }
  await wb.commit();
  const base = (cab.arquivo_nome ?? "sharepoint").replace(/\.xlsx$/i, "");
  return {
    nome: chave ? `ajustes - ${motivos[0].titulo.slice(0, 60)}.xlsx` : `ajustes - ${base}.xlsx`,
    linhas: total,
  };
}

/** Valor do insumo na escala da GRADE, que é a que a importação lê. */
function valorParaImportar(k: keyof CalculadosInput, v: unknown): unknown {
  if (v === null || v === undefined || v === "") return null;
  if (k === "variacao") return Number(v) * 100; // a grade mostra (e a importação lê) a Variação em %
  return v;
}

export async function gravarPlanilhaCorrigida(
  id: string,
  chave: string,
  destino: string,
): Promise<{ nome: string; linhas: number }> {
  const [m] = await motivosDe(id, chave);
  if (!m) throw recusa(404, "Motivo não encontrado nesta conferência.");
  if (!m.corrigivel) throw recusa(400, "Este motivo não tem planilha já corrigida.");
  const insumos = (m.insumos ?? []) as (keyof CalculadosInput)[];
  const campos = insumos.map((k) => CORRIGIVEIS_PELA_PLANILHA[k]!);
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: destino, useStyles: true });
  const ws = wb.addWorksheet("Conexos");
  // O formato da exportação: ids técnicos na linha 1 (o importador procura a
  // linha que tem "id"), rótulos na 2, dados da 3 em diante.
  ws.addRow(["id", ...campos]).commit();
  const rot = ws.addRow(["ID", ...insumos.map(rotuloDoInsumo)]);
  rot.font = { bold: true };
  rot.commit();
  let total = 0;
  for await (const l of linhasDoMotivo(id, chave)) {
    ws.addRow([
      numerico(l.conexoId),
      ...insumos.map((k) => valorParaImportar(k, l.dados.i[k]?.[1])),
    ]).commit();
    total++;
  }
  ws.commit();
  await wb.commit();
  return { nome: `corrigida com o SharePoint - ${m.titulo.slice(0, 60)}.xlsx`, linhas: total };
}
