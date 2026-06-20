import { createServerFn } from "@tanstack/react-start";
import { sql } from "drizzle-orm";
import { db } from "@/db";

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

export const getDashboardResumo = createServerFn({ method: "GET" }).handler(
  async (): Promise<DashboardResumo> => {
    const [cx, ct, pr, pe] = await Promise.all([
      db.execute(sql`
        SELECT
          count(*)::int                                                   AS total,
          count(*) FILTER (WHERE origem = 'VENDA')::int                   AS venda,
          count(*) FILTER (WHERE origem = 'REEXIBICAO')::int              AS reexibicao,
          count(*) FILTER (WHERE origem = 'IMPORTACAO')::int              AS importacao,
          COALESCE(sum(total_pagar_reexibicao), 0)::float8                AS total_pagar_reex,
          COALESCE(sum(total_pagar_venda), 0)::float8                     AS total_pagar_venda,
          COALESCE(sum(valor_pago), 0)::float8                            AS valor_pago,
          (COALESCE(sum(dc_bruto), 0) - COALESCE(sum(dc_pagos), 0))::float8 AS dc_aberto
        FROM conexos
      `),
      db.execute(sql`SELECT count(*)::int AS n FROM contratos`),
      db.execute(sql`SELECT count(*)::int AS n FROM produtos`),
      db.execute(sql`SELECT count(*)::int AS n FROM pessoas`),
    ]);

    const r = cx.rows[0] as Record<string, unknown>;
    const n = (row: { rows: Record<string, unknown>[] }) => Number(row.rows[0]?.n ?? 0);

    return {
      total: Number(r.total),
      venda: Number(r.venda),
      reexibicao: Number(r.reexibicao),
      importacao: Number(r.importacao),
      totalPagarReex: Number(r.total_pagar_reex),
      totalPagarVenda: Number(r.total_pagar_venda),
      valorPago: Number(r.valor_pago),
      dcAberto: Number(r.dc_aberto),
      totalContratos: n(ct),
      totalProdutos: n(pr),
      totalPessoas: n(pe),
    };
  },
);
