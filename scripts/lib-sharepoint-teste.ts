/**
 * Monta uma planilha NO LAYOUT DO SHAREPOINT a partir dos conexos da base, com
 * divergências plantadas — para os testes da Conferência (1.1.15).
 *
 * O layout é o do arquivo real do cliente (09/10/2026): título no topo,
 * SUBTOTAL na linha 4, cabeçalho na 5, coluna A vazia, percentuais em fração.
 * Cada linha do "SharePoint" é calculada com `computeCalculados()` sobre os
 * insumos do sistema, com as trocas pedidas — então o motivo de cada diferença
 * é conhecido de antemão.
 */
import ExcelJS from "exceljs";
import { query } from "../src/db/client";
import { computeCalculados, type CalculadosInput } from "../src/lib/conexos/calculados";
import { buildApplies } from "../src/lib/conexos/columns-sql";
import {
  CALC_IDS,
  FROM_INSUMOS,
  SELECT_CALCULADAS,
  SELECT_INSUMOS,
  insumosDaLinha,
} from "../src/lib/conexos/insumos-rf007";
import { COLUNAS_SP } from "../src/lib/conexos/conferencia/colunas";

export interface PlanilhaSharepointTeste {
  arquivo: string;
  /** Os conexos da base, como lidos. */
  sistema: Record<string, unknown>[];
  variar: Set<string>;
  media: Set<string>;
  naoCompensado: Set<string>;
  /** O conexo que ficou fora da planilha. */
  fora: string;
  /** O ID que só existe na planilha. */
  fantasma: number;
}

export async function montarPlanilhaSharepoint(
  arquivo: string,
  opcoes: { renomear?: Record<string, string> } = {},
): Promise<PlanilhaSharepointTeste> {
  const sistema = await query<Record<string, unknown>>(
    `select c.id as [_id], fn.nome as [_funcao], ${SELECT_INSUMOS}, ${SELECT_CALCULADAS}
       ${FROM_INSUMOS}${buildApplies([...CALC_IDS, "contratante"])} order by len(c.id), c.id`,
  );
  const pagos = sistema.filter(
    (r) => String(r.in_situacaoNome).toUpperCase() === "PAGO" && Number(r.sql_dcPagos) > 0,
  );
  const comMedia = sistema.filter(
    (r) => Number(r.in_totalMediaAplicacaoPeriodo) > 0 && Number(r.sql_dcOriginal) > 0,
  );
  if (pagos.length < 2 || comMedia.length < 10)
    throw new Error("A base não tem conexos suficientes (pagos e com Total/Média) para o teste.");
  const variar = new Set(comMedia.slice(0, 5).map((r) => String(r._id)));
  const media = new Set(comMedia.slice(5, 8).map((r) => String(r._id)));
  const naoCompensado = new Set(
    pagos
      .filter((r) => !variar.has(String(r._id)) && !media.has(String(r._id)))
      .slice(0, 2)
      .map((r) => String(r._id)),
  );
  const fora = String(sistema[sistema.length - 1]._id);
  const fantasma = 99_999_999;

  const cabecalho = COLUNAS_SP.map((c) => opcoes.renomear?.[c.aceitos[0]] ?? c.aceitos[0]);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("owssvr");
  ws.addRow(["Direitos Conexos"]);
  ws.addRow([]);
  ws.addRow([]);
  ws.addRow([null, 1, "=SUBTOTAL(9;...)"]);
  ws.addRow([null, ...cabecalho]);
  const idx = (campo: string) => 1 + COLUNAS_SP.findIndex((c) => c.campo === campo);
  const linha = (insumos: CalculadosInput, extra: Record<string, unknown>) => {
    const calc = computeCalculados(insumos) as unknown as Record<string, unknown>;
    const v: Record<string, unknown> = { ...insumos, ...calc, ...extra };
    return [
      null,
      ...COLUNAS_SP.map((c) => {
        const x = v[c.campo];
        if (x === null || x === undefined) return null;
        if (c.tipo === "pct") return Number(x) / 100;
        if (c.tipo === "data") return x ? new Date(`${x}T00:00:00Z`) : null;
        return x;
      }),
    ];
  };
  for (const r of sistema) {
    const id = String(r._id);
    if (id === fora) continue;
    const ins = insumosDaLinha(r);
    if (variar.has(id)) ins.variacao = Number(ins.variacao ?? 0) + 0.01;
    if (media.has(id))
      ins.totalMediaAplicacaoPeriodo = Number(ins.totalMediaAplicacaoPeriodo) + 1000;
    const l = linha(ins, { id: Number(id), funcao: r._funcao });
    if (naoCompensado.has(id)) {
      l[idx("dcPagos")] = 0;
      l[idx("dcEmAberto")] = 0;
      l[idx("situacaoGerencial")] = "Bloqueado – Pagamento não compensado";
    }
    ws.addRow(l);
  }
  ws.addRow(linha(insumosDaLinha(sistema[0]), { id: fantasma, funcao: sistema[0]._funcao }));
  await wb.xlsx.writeFile(arquivo);
  return { arquivo, sistema, variar, media, naoCompensado, fora, fantasma };
}
