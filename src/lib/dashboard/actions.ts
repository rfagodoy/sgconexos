import { createServerFn } from "@tanstack/react-start";
import { query } from "@/db/client";

// Resumo do dashboard calculado por agregação no banco — não traz nenhuma
// linha de conexos/contratos/produtos/pessoas para o cliente.
export interface DashboardResumo {
  total: number;
  venda: number;
  reexibicao: number;
  importacao: number;
  totalPagarReex: number;
  totalPagarVenda: number;
  valorPago: number;
  dcAberto: number;
  totalContratos: number;
  totalProdutos: number;
  totalPessoas: number;
}

// Linhas devolvidas pelas agregações (snake_case do T-SQL).
type ResumoRow = {
  total: number;
  venda: number;
  reexibicao: number;
  importacao: number;
  total_pagar_reex: number;
  total_pagar_venda: number;
  valor_pago: number;
  dc_aberto: number;
};

type ContagemRow = { n: number };

export const getDashboardResumo = createServerFn({ method: "GET" }).handler(
  async (): Promise<DashboardResumo> => {
    // SQL Server não tem a cláusula FILTER do Postgres — usamos SUM(CASE WHEN).
    const [cx, ct, pr, pe] = await Promise.all([
      query<ResumoRow>(`
        SELECT
          COUNT(*)                                                          AS total,
          SUM(CASE WHEN origem = 'VENDA'      THEN 1 ELSE 0 END)            AS venda,
          SUM(CASE WHEN origem = 'REEXIBICAO' THEN 1 ELSE 0 END)            AS reexibicao,
          SUM(CASE WHEN origem = 'IMPORTACAO' THEN 1 ELSE 0 END)            AS importacao,
          COALESCE(SUM(total_pagar_reexibicao), 0)                          AS total_pagar_reex,
          COALESCE(SUM(total_pagar_venda), 0)                              AS total_pagar_venda,
          COALESCE(SUM(valor_pago), 0)                                     AS valor_pago,
          (COALESCE(SUM(dc_bruto), 0) - COALESCE(SUM(dc_pagos), 0))         AS dc_aberto
        FROM conexos
      `),
      query<ContagemRow>(`SELECT COUNT(*) AS n FROM contratos`),
      query<ContagemRow>(`SELECT COUNT(*) AS n FROM produtos`),
      query<ContagemRow>(`SELECT COUNT(*) AS n FROM pessoas`),
    ]);

    const r = cx[0];
    const n = (rows: ContagemRow[]) => Number(rows[0]?.n ?? 0);

    return {
      total: Number(r?.total ?? 0),
      venda: Number(r?.venda ?? 0),
      reexibicao: Number(r?.reexibicao ?? 0),
      importacao: Number(r?.importacao ?? 0),
      totalPagarReex: Number(r?.total_pagar_reex ?? 0),
      totalPagarVenda: Number(r?.total_pagar_venda ?? 0),
      valorPago: Number(r?.valor_pago ?? 0),
      dcAberto: Number(r?.dc_aberto ?? 0),
      totalContratos: n(ct),
      totalProdutos: n(pr),
      totalPessoas: n(pe),
    };
  },
);
