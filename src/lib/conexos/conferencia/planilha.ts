/**
 * As planilhas que saem da conferência (1.1.15). Só do servidor.
 *
 *   - AJUSTES: um resumo (totais e motivos) e uma aba por motivo, com cada
 *     conexo, o valor de cada lado e a diferença. Ou só a aba de um motivo,
 *     quando o pedido vem do botão do cartão.
 *   - A PLANILHA DE CORREÇÃO (já corrigida com o SharePoint, no layout da
 *     importação) mora em `planilha-correcao.ts` desde a 1.2.2.
 *
 * Escritas em fluxo direto no disco: um motivo de 17 mil conexos não passa
 * pela memória inteira.
 */
import ExcelJS from "exceljs";
import { query, queryOne } from "@/db/client";
import type { CalculadosInput } from "../calculados";
import { COLUNA_DO_CAMPO } from "./colunas";
import type { DadosLinha } from "./execucao";
import { formatarInsumo, rotuloDoInsumo } from "./motivos";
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

const rotuloCalc = (campo: CalcId) => COLUNA_DO_CAMPO.get(campo)?.rotulo ?? campo;
const MOEDA = "#,##0.00;[Red]-#,##0.00";

/** Nome de aba: até 31 caracteres, sem os proibidos do Excel. */
const nomeDeAba = (titulo: string, usados: Set<string>) => {
  const base =
    titulo
      .replace(/[\\/?*[\]:]/g, " ")
      .slice(0, 28)
      .trim() || "Motivo";
  let nome = base;
  for (let i = 2; usados.has(nome); i++) nome = `${base.slice(0, 26)} ${i}`;
  usados.add(nome);
  return nome;
};

async function motivosDe(id: string, chave?: string): Promise<Motivo[]> {
  const rows = await query<{ dados: string }>(
    `select dados from conferencias_motivos where conferencia_id = @p0 ${chave ? "and chave = @p1" : ""} order by ordem`,
    chave ? [id, chave] : [id],
  );
  return rows.map((linha) => JSON.parse(linha.dados) as Motivo);
}

/** As linhas de um motivo, em blocos — sem carregar todas de uma vez. */
export async function* linhasDoMotivo(id: string, chave: string) {
  let depois = "";
  for (;;) {
    const rows = await query<{ conexo_id: string; dados: string }>(
      `select top 5000 conexo_id, dados from conferencias_linhas
        where conferencia_id = @p0 and motivo = @p1 and conexo_id > @p2
        order by conexo_id`,
      [id, chave, depois],
    );
    if (!rows.length) return;
    for (const linha of rows)
      yield { conexoId: linha.conexo_id, dados: JSON.parse(linha.dados) as DadosLinha };
    depois = rows[rows.length - 1].conexo_id;
  }
}

/** Ordena IDs como número na saída: o `order by` acima é por texto, para paginar. */
const numerico = (id: string) => (Number.isFinite(Number(id)) ? Number(id) : id);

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
    for (const [campo, totalDaColuna] of Object.entries(resumo.totais) as [
      CalcId,
      NonNullable<ResumoConferencia["totais"][CalcId]>,
    ][]) {
      const linhaExcel = ws.addRow([
        rotuloCalc(campo),
        totalDaColuna.sistema,
        totalDaColuna.sharepoint,
        totalDaColuna.diferenca,
        totalDaColuna.conexos,
      ]);
      for (const i of [2, 3, 4]) linhaExcel.getCell(i).numFmt = MOEDA;
      linhaExcel.commit();
    }
    ws.addRow([]);
    ws.addRow(["Motivo", "Onde corrigir", "Conexos", "Maior efeito (coluna)", "Efeito"]).font = {
      bold: true,
    };
    for (const motivo of motivos) {
      const [col, ef] =
        (Object.entries(motivo.efeito) as [CalcId, number][]).sort(
          (entradaA, entradaB) => Math.abs(entradaB[1]) - Math.abs(entradaA[1]),
        )[0] ?? [];
      const linhaExcel = ws.addRow([
        motivo.titulo,
        ONDE[motivo.onde] ?? motivo.onde,
        motivo.linhas,
        col ? rotuloCalc(col) : "",
        ef ?? null,
      ]);
      linhaExcel.getCell(5).numFmt = MOEDA;
      linhaExcel.commit();
    }
    ws.commit();
  }

  for (const motivo of motivos) {
    const ws = wb.addWorksheet(nomeDeAba(motivo.titulo, abas), {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    const insumos = (motivo.insumos ?? []) as (keyof CalculadosInput)[];
    const cols = [
      ...(Object.keys(motivo.efeito) as CalcId[]),
      ...(motivo.textos ?? []).filter((campo) => !(campo in motivo.efeito)),
    ];
    const cabecalho = [
      "ID",
      "Obra",
      ...insumos.flatMap((insumo) => [
        `${rotuloDoInsumo(insumo)} no sistema`,
        `${rotuloDoInsumo(insumo)} no SharePoint`,
      ]),
      ...cols.flatMap((campo) =>
        CALCULADAS_TEXTO.has(campo)
          ? [`${rotuloCalc(campo)} no sistema`, `${rotuloCalc(campo)} no SharePoint`]
          : [
              `${rotuloCalc(campo)} no sistema`,
              `${rotuloCalc(campo)} no SharePoint`,
              `Diferença em ${rotuloCalc(campo)}`,
            ],
      ),
    ];
    const linhaCabecalho = ws.addRow(cabecalho);
    linhaCabecalho.font = { bold: true };
    linhaCabecalho.commit();
    ws.columns = cabecalho.map((titulo, i) => ({
      width: i < 2 ? (i === 0 ? 10 : 34) : Math.max(16, Math.min(34, titulo.length + 2)),
    }));
    for await (const linha of linhasDoMotivo(id, motivo.chave)) {
      const valores: unknown[] = [numerico(linha.conexoId), linha.dados.o];
      for (const insumo of insumos) {
        const [noSistema, noSharepoint] = linha.dados.i[insumo] ?? [null, null];
        valores.push(formatarInsumo(insumo, noSistema), formatarInsumo(insumo, noSharepoint));
      }
      const moedas: number[] = [];
      for (const campo of cols) {
        const [noSistema, noSharepoint] = linha.dados.d[campo] ?? [null, null];
        if (CALCULADAS_TEXTO.has(campo)) valores.push(noSistema ?? "", noSharepoint ?? "");
        else {
          const na = noSistema == null ? null : Number(noSistema);
          const nb = noSharepoint == null ? null : Number(noSharepoint);
          valores.push(na, nb, (na ?? 0) - (nb ?? 0));
          moedas.push(valores.length - 2, valores.length - 1, valores.length);
        }
      }
      const linhaExcel = ws.addRow(valores);
      for (const i of moedas) linhaExcel.getCell(i).numFmt = MOEDA;
      linhaExcel.commit();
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
