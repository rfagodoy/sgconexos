import { createServerFn } from "@tanstack/react-start";
import { query } from "@/db/client";
import { CONEXO_COLUMNS, buildApplies } from "@/lib/conexos/columns-sql";
import { exigirPermissao } from "@/lib/auth/sessao";

/** Colunas calculadas que o dashboard soma. */
const COLS_SOMADAS = ["totalPagarReexibicao", "totalPagarVenda", "dcPagos", "dcEmAberto"] as const;

// Junta as tabelas necessárias para as fórmulas RF007 financeiras (subconjunto
// do JOIN da grade). Aliases (c/p/csa/cv/lic/fn/sp/od/rx) batem com columns-sql.
//
// ⚠️ `buildApplies` no fim NÃO é opcional: desde a otimização da grade, as
// colunas calculadas não são mais expressões independentes — `.expr` devolve uma
// referência aos níveis de CROSS APPLY (`k3.total_reex`, `k6.dc_pagos`), que só
// existem se os APPLYs forem emitidos aqui. Sem isso a consulta inteira falha
// com "The multi-part identifier ... could not be bound" — foi o que deixou este
// dashboard zerado. Quem usar `CONEXO_COLUMNS[...].expr` tem de emitir os APPLYs
// das mesmas colunas.
const FINANCEIRO_FROM = `
  from conexos c
  join produtos p on p.id = c.produto_id
  left join contratos csa on csa.id = c.contrato_id
  left join funcoes fn on fn.id = c.funcao_id
  left join reexibicoes rx on rx.id = c.reexibicao_id
  left join licenciamentos lic on lic.id = c.licenciamento_id
  left join contratos cv on cv.id = lic.contrato_id
  left join situacoes_pagamento sp on sp.id = c.situacao_pagamento_id
  left join origem_despesa od on od.id = c.origem_despesa_id
${buildApplies(COLS_SOMADAS)}`;

// Somatórias que ESPELHAM as colunas calculadas da tela de Conexos (não os
// campos brutos armazenados) — garante que o dashboard bata com o grid.
const soma = (colId: string) => `COALESCE(SUM(${CONEXO_COLUMNS[colId].expr}), 0)`;

// Resumo do dashboard calculado por agregação no banco — não traz nenhuma
// linha de conexos/contratos/produtos/pessoas para o cliente.
export interface DashboardResumo {
  total: number;
  venda: number;
  reexibicao: number;
  totalPagarReex: number;
  totalPagarVenda: number;
  valorPago: number;
  dcAberto: number;
  totalContratos: number;
  /** Obras distintas pelo título — as variantes (1/6, 2/6…) contam uma vez. */
  totalProdutos: number;
  /** Pessoas que são participante de algum conexo (sem contratadas/clientes). */
  totalParticipantes: number;
}

// Linhas devolvidas pelas agregações (snake_case do T-SQL).
type ResumoRow = {
  total: number;
  venda: number;
  reexibicao: number;
  total_pagar_reex: number;
  total_pagar_venda: number;
  valor_pago: number;
  dc_aberto: number;
};

type ContagemRow = { n: number };

export const getDashboardResumo = createServerFn({ method: "GET" }).handler(
  async (): Promise<DashboardResumo> => {
    await exigirPermissao("conexos.visualizar");
    // SQL Server não tem a cláusula FILTER do Postgres — usamos SUM(CASE WHEN).
    const [cx, ct, pr, pe] = await Promise.all([
      query<ResumoRow>(`
        SELECT
          COUNT(*)                                                     AS total,
          SUM(CASE WHEN c.origem = 'VENDA'      THEN 1 ELSE 0 END)      AS venda,
          SUM(CASE WHEN c.origem = 'REEXIBICAO' THEN 1 ELSE 0 END)      AS reexibicao,
          ${soma("totalPagarReexibicao")}                                 AS total_pagar_reex,
          ${soma("totalPagarVenda")}                                      AS total_pagar_venda,
          ${soma("dcPagos")}                                              AS valor_pago,
          ${soma("dcEmAberto")}                                           AS dc_aberto
        ${FINANCEIRO_FROM}
      `),
      query<ContagemRow>(`SELECT COUNT(*) AS n FROM contratos`),
      // Uma obra pode ter várias VARIANTES com o mesmo título (1/6, 2/6… — ver
      // import-variantes.ts): para o usuário é uma obra só. Mesma regra de
      // nome da importação: ignora maiúsculas e espaços nas pontas.
      query<ContagemRow>(`SELECT COUNT(DISTINCT LOWER(LTRIM(RTRIM(titulo)))) AS n FROM produtos`),
      // O cadastro de pessoas guarda também empresas contratadas e clientes
      // dos contratos de venda; participante é quem aparece em algum conexo.
      query<ContagemRow>(
        `SELECT COUNT(DISTINCT pessoa_id) AS n FROM conexos WHERE pessoa_id IS NOT NULL`,
      ),
    ]);

    const totais = cx[0];
    const contagem = (rows: ContagemRow[]) => Number(rows[0]?.n ?? 0);

    return {
      total: Number(totais?.total ?? 0),
      venda: Number(totais?.venda ?? 0),
      reexibicao: Number(totais?.reexibicao ?? 0),
      totalPagarReex: Number(totais?.total_pagar_reex ?? 0),
      totalPagarVenda: Number(totais?.total_pagar_venda ?? 0),
      valorPago: Number(totais?.valor_pago ?? 0),
      dcAberto: Number(totais?.dc_aberto ?? 0),
      totalContratos: contagem(ct),
      totalProdutos: contagem(pr),
      totalParticipantes: contagem(pe),
    };
  },
);
