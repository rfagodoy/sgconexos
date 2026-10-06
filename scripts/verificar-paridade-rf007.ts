/**
 * Paridade RF007: `calculados.ts` (TypeScript) x `columns-sql.ts` (T-SQL).
 *
 * A grade de Conexos é server-side: as 19 colunas calculadas são produzidas por
 * expressões T-SQL que ESPELHAM `computeCalculados()`. Este script lê os mesmos
 * insumos direto do banco, roda as duas implementações sobre TODAS as linhas e
 * compara valor a valor — é a rede de segurança para qualquer mexida na fórmula
 * ou no SQL da grade.
 *
 *   npm run check:rf007
 *
 * Saída: quantidade de divergências por coluna (exatas e acima da tolerância de
 * arredondamento) e as primeiras ocorrências, com o id do conexo.
 */
import { CASAS_DECIMAIS_MAX } from "../src/lib/decimal";
import { query, getPool } from "../src/db/client";
import {
  CONEXO_COLUMNS,
  buildApplies,
  PCT_REEX_EFETIVO,
  PCT_REEX_PARCIAL_EFETIVO,
  PCT_VENDA_EFETIVO,
} from "../src/lib/conexos/columns-sql";
import { computeCalculados, type CalculadosInput } from "../src/lib/conexos/calculados";

// As 19 colunas do RF007, no id usado pela grade.
const CALC_IDS = [
  "origemUnificada",
  "tipoParticipacao",
  "valorBrutoReais",
  "valorLiquidoRepasse",
  "percCalculado",
  "valorPagarVendaElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarReexibicao",
  "valorPagarReexibicaoMedia",
  "valorPagarReexibicaoParcial",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "valorAtualizadoReexibicao",
  "valorAtualizadoVenda",
  "dcOriginal",
  "dcEmAberto",
  "dcPagos",
] as const;

// Insumos de computeCalculados(), lidos com os MESMOS joins da grade.
const INSUMOS: Record<keyof CalculadosInput, string> = {
  origemDespesaNome: `COALESCE(od.nome, CASE c.origem WHEN 'VENDA' THEN N'Venda' WHEN 'REEXIBICAO' THEN N'Reexibição' ELSE N'Importação' END)`,
  situacaoNome: `COALESCE(sp.nome, '')`,
  considerar: `JSON_VALUE(fn.extra, '$.considerar')`,
  obra: `COALESCE(p.titulo, '')`,
  cliente: `COALESCE(pv_ctt.nome, ps_ctt.nome)`,
  instrumentoLicenciamento: `COALESCE(cv.instrumento_licenciamento, '')`,
  dataReexibicao: `CONVERT(varchar(10), TRY_CONVERT(date, rx.data), 23)`,
  vendaBruta: `cv.venda_bruta`,
  taxaConversao: `cv.taxa_conversao`,
  deducoes: `cv.deducoes`,
  // Efetivos: exceção do conexo, senão o do contrato — os mesmos da grade.
  percSobreVenda: PCT_VENDA_EFETIVO,
  percSobreReexibicao: PCT_REEX_EFETIVO,
  percSobreReexibicaoParcial: PCT_REEX_PARCIAL_EFETIVO,
  totalMediaAplicacaoPeriodo: `c.total_media_aplicacao_periodo`,
  totalPagoElenco: `COALESCE(c.total_pago_aplicacao_elenco, p.total_pago_elenco)`,
  mediaUltimas12: `c.media_ultimas_12`,
  valorRetribuicaoMensal: `c.valor_retribuicao_mensal`,
  numeroCapitulos: `p.numero_capitulos`,
  capitulosReexibidos: `rx.capitulos_reexibidos`,
  variacao: `c.variacao`,
};

// Mesmo FROM da grade (actions.ts). Mantido aqui para o script não depender de
// server functions (que arrastariam o runtime do TanStack).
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
  left join indices_reajuste icv on icv.id = cv.indice_reajuste_id
`;

// Nenhuma das duas implementações arredonda as etapas (1.1.8): as duas fazem a
// MESMA conta em FLOAT, na MESMA ordem, e o banco grava o resultado em
// DECIMAL(28,10). Então o esperado é igualdade EXATA na 10ª casa — não "perto o
// suficiente".
//
// A tolerância continua aqui só para separar, no relatório, o que seria ruído
// de uma divergência de fórmula. Qualquer diferença, de qualquer tamanho,
// reprova.
const TOLERANCIA = 0.005;

/**
 * O valor como o banco o grava: o FLOAT convertido às 10 casas do
 * DECIMAL(28,10).
 *
 * `toFixed` arredonda o valor BINÁRIO exato, que é o que o SQL Server faz na
 * conversão. Arredondar o texto curto do número (`String(n)`) erra no empate
 * aparente: 44404.40366147955 é, em binário, 44404.4036614795499…, e o banco
 * grava …795 — o texto, lido como empate, subiria para …796. Enquanto as etapas
 * eram arredondadas a 2 casas isso nunca aparecia; com o valor cheio (1.1.8),
 * aparecia em 8 de 1.707 conexos, todos na 11ª casa.
 */
const em10Casas = (n: number): number => Number(n.toFixed(CASAS_DECIMAIS_MAX));
const LOTE = 20_000;

async function main() {
  const insumoSel = Object.entries(INSUMOS)
    .map(([k, expr]) => `${expr} as [in_${k}]`)
    .join(", ");
  const calcSel = CALC_IDS.map((id) => `${CONEXO_COLUMNS[id].expr} as [sql_${id}]`).join(", ");
  // O FROM precisa dos APPLYs das colunas calculadas e do contratante (insumo
  // `cliente` e coluna `origemUnificada`).
  const applies = buildApplies([...CALC_IDS, "contratante"]);

  const totalRow = await query<{ n: number }>(`select count(*) as n from conexos`);
  const total = Number(totalRow[0]?.n ?? 0);
  console.log(
    `Conferindo ${total.toLocaleString("pt-BR")} conexos × ${CALC_IDS.length} colunas…\n`,
  );

  const divergencias: Record<string, number> = {};
  const foraTolerancia: Record<string, number> = {};
  const exemplos: string[] = [];
  let lidos = 0;

  for (let offset = 0; offset < total; offset += LOTE) {
    const rows = await query<Record<string, unknown>>(
      `select c.id as [_id], ${insumoSel}, ${calcSel} ${FROM}${applies}` +
        ` order by len(c.id), c.id offset ${offset} rows fetch next ${LOTE} rows only`,
    );
    if (!rows.length) break;

    for (const row of rows) {
      const entrada = {} as CalculadosInput;
      for (const k of Object.keys(INSUMOS) as (keyof CalculadosInput)[]) {
        const v = row[`in_${k}`];
        (entrada as unknown as Record<string, unknown>)[k] =
          typeof v === "number" || v === null || v === undefined ? (v ?? null) : v;
      }
      const ts = computeCalculados(entrada);

      for (const id of CALC_IDS) {
        const a = ts[id as keyof typeof ts];
        const b = row[`sql_${id}`];
        let igual: boolean;
        if (typeof a === "number") {
          const nb = b == null ? 0 : Number(b);
          // O banco GRAVA o resultado em DECIMAL(28,10) (migração 019): a conta
          // é em FLOAT dos dois lados, mas o gravado para na 10ª casa.
          igual = em10Casas(a) === nb;
          if (!igual) {
            if (Math.abs(a - nb) > TOLERANCIA) foraTolerancia[id] = (foraTolerancia[id] ?? 0) + 1;
            // Exemplo para QUALQUER diferença, inclusive sub-centavo: com a
            // mesma conta dos dois lados, ela não deveria acontecer, e é o
            // exemplo que mostra por onde começar a olhar.
            if (exemplos.length < 15)
              exemplos.push(`  id=${row._id} ${id}: ts=${a} sql=${nb} (Δ ${(a - nb).toFixed(6)})`);
          }
        } else {
          igual = String(a ?? "") === String(b ?? "");
          if (!igual && exemplos.length < 15)
            exemplos.push(
              `  id=${row._id} ${id}: ts=${JSON.stringify(a)} sql=${JSON.stringify(b)}`,
            );
          if (!igual) foraTolerancia[id] = (foraTolerancia[id] ?? 0) + 1;
        }
        if (!igual) divergencias[id] = (divergencias[id] ?? 0) + 1;
      }
    }
    lidos += rows.length;
    process.stdout.write(`\r  ${lidos.toLocaleString("pt-BR")} / ${total.toLocaleString("pt-BR")}`);
  }
  process.stdout.write("\n\n");

  const somaExatas = Object.values(divergencias).reduce((s, n) => s + n, 0);
  const somaReais = Object.values(foraTolerancia).reduce((s, n) => s + n, 0);

  if (somaExatas === 0) {
    console.log(
      `✓ PARIDADE EXATA — ${lidos.toLocaleString("pt-BR")} linhas, ` +
        `${(lidos * CALC_IDS.length).toLocaleString("pt-BR")} comparações, ZERO diferenças.`,
    );
  } else {
    console.log(
      `✗ ${somaExatas} DIVERGÊNCIA(S) — ${somaReais} acima de ${TOLERANCIA} ` +
        `(o resto é sub-centavo, mas também não deveria existir):\n`,
    );
    const porColuna: Record<string, number> = {};
    for (const [id, n] of Object.entries(divergencias)) porColuna[id] = n;
    for (const [id, n] of Object.entries(porColuna).sort((a, b) => b[1] - a[1]))
      console.log(
        `  ${id.padEnd(30)} ${n}${foraTolerancia[id] ? ` (${foraTolerancia[id]} > tol)` : ""}`,
      );
    console.log("\nPrimeiras ocorrências:");
    for (const e of exemplos) console.log(e);
  }

  await (await getPool()).close();
  process.exit(somaExatas === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
