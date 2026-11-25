/**
 * O motor da Conferência com o SharePoint acha o motivo certo? (1.1.15)
 *
 *   npm run check:conferencia
 *
 * Puro: monta conexos de mentira, gera o "SharePoint" de cada caso com
 * `computeCalculados()` e confere o veredito de `analisarConexo`. Não toca no
 * banco, serve em CI. Os casos são os das análises feitas à mão em 09/10 e
 * 12/10/2026: Variação em branco, Variação 100×, capítulos fracionados, ID
 * com Total/Média digitado errado, "Pagamento não compensado" e "Repasse
 * previsto".
 */
import { computeCalculados, type CalculadosInput } from "../src/lib/conexos/calculados";
import { reconhecerColunas } from "../src/lib/conexos/conferencia/colunas";
import {
  analisarConexo,
  descreverMotivo,
  efeitoDoConexo,
  ehCorrigivel,
  type ConexoParaConferir,
} from "../src/lib/conexos/conferencia/motivos";
import { CALCULADAS, type CalcId } from "../src/lib/conexos/conferencia/tipos";
import { excel15, igualNumero, igualTexto, lerValor } from "../src/lib/conexos/conferencia/valores";

let falhas = 0;
const diga = (ok: boolean, txt: string, det = "") => {
  console.log(`  ${ok ? "✓" : "✗"} ${txt}${ok ? "" : "  → " + det}`);
  if (!ok) falhas++;
};

const BASE: CalculadosInput = {
  origemDespesaNome: "Reexibição",
  situacaoNome: "Pago",
  considerar: "ELENCO_ARTISTICO",
  funcao: "",
  obra: "A História de Ester",
  cliente: "",
  instrumentoLicenciamento: "",
  dataReexibicao: "2026-04-27",
  vendaBruta: null,
  taxaConversao: null,
  deducoes: null,
  percSobreVenda: 5,
  percSobreReexibicao: 10,
  percSobreReexibicaoParcial: null,
  totalMediaAplicacaoPeriodo: 2000,
  totalPagoElenco: null,
  mediaUltimas12: null,
  valorRetribuicaoMensal: null,
  numeroCapitulos: 193,
  capitulosReexibidos: null,
  variacao: 0.0232,
};

const calc = (i: CalculadosInput) =>
  computeCalculados(i) as unknown as Partial<Record<CalcId, unknown>>;

/** Um conexo: o sistema com `sis`, o SharePoint com `sp` (e o cálculo dele). */
function conexo(
  sis: Partial<CalculadosInput>,
  sp: Partial<CalculadosInput>,
  ajusteSp?: (c: Partial<Record<CalcId, unknown>>) => void,
  gerencial?: string,
): ConexoParaConferir {
  const iSis = { ...BASE, ...sis };
  const iSp = { ...BASE, ...sp };
  const cSp = calc(iSp);
  ajusteSp?.(cSp);
  return {
    id: "1",
    obra: iSis.obra,
    sistema: { insumos: iSis, calc: calc(iSis) },
    sharepoint: { insumos: iSp, calc: cSp, situacaoGerencial: gerencial ?? null },
    colunas: CALCULADAS,
  };
}

const chave = (caso: ConexoParaConferir) => analisarConexo(caso).motivo?.chave ?? "(bate)";

console.log("\nComparação como o Excel mostra (15 dígitos)");
diga(
  igualNumero(123456.1234567891, 123456.123456789),
  "10 casas do sistema × 15 dígitos do Excel batem",
);
diga(igualNumero(0.1 + 0.2, 0.3), "ruído de ponto flutuante não vira diferença");
diga(!igualNumero(1038.11, 1038.12), "um centavo de diferença aparece");
diga(!igualNumero(27413.88, 27413.8800001), "nem meio centavo é escondido");
diga(excel15(298.026913709687) === 298.026913709687, "valor de 15 dígitos fica como está");
diga(
  igualNumero(298.026913709687, 298.0269137097),
  "15 dígitos do Excel × 10 casas gravadas no sistema batem",
);
diga(
  igualNumero(0.0902749035564994, 0.0902749036),
  "razão (Perc. Calculado) gravada com 10 casas bate",
);
diga(
  igualNumero(19817 / 11, 1801.5454545455),
  "sem arredondar duas vezes: o valor cheio vs. o gravado (…5455)",
);
diga(!igualNumero(0.0902749035, 0.0902749036), "mas uma diferença na 10ª casa aparece");

console.log("\nLeitura das células do SharePoint");
diga(
  lerValor("pct", 0.1) === 10,
  "percentual: 0,10 do SharePoint vira 10 do sistema",
  String(lerValor("pct", 0.1)),
);
diga(lerValor("numero", "1.234,56") === 1234.56, "número em texto brasileiro");
diga(lerValor("numero", { formula: "=A1", result: 200 }) === 200, "fórmula: vale o resultado");
diga(lerValor("data", new Date(Date.UTC(2026, 3, 27))) === "2026-04-27", "data");
diga(lerValor("numero", "") === null && lerValor("texto", "  ") === null, "célula vazia é vazia");

diga(
  igualTexto(
    "Reexibição de José do Egito em 8/07/2014",
    "Reexibição de José do Egito em 08/07/2014",
  ),
  "a mesma data escrita sem o zero (8/07 × 08/07) é a mesma",
);
diga(
  !igualTexto("Reexibição em 08/07/2014", "Reexibição em 09/07/2014"),
  "e uma data diferente aparece",
);

console.log("\nConexos que batem");
diga(chave(conexo({}, {})) === "(bate)", "mesmos insumos: nada a explicar");

console.log("\nUm insumo explica (análise de 12/10)");
{
  const caso = conexo({ variacao: null }, {});
  const analise = analisarConexo(caso);
  diga(
    analise.motivo?.chave === "insumo:variacao:em_branco",
    "Variação em branco no sistema",
    analise.motivo?.chave,
  );
  diga(analise.difere.includes("dcPagos"), "e o D.C. Pagos difere", analise.difere.join(","));
  const ef = efeitoDoConexo(caso, analise.difere);
  diga((ef.dcPagos ?? 0) < 0, "com efeito negativo (o sistema fica com menos)", String(ef.dcPagos));
  diga(ehCorrigivel(analise.motivo!), "e oferece a planilha já corrigida");
}
diga(
  chave(conexo({ variacao: 2.32 }, {})) === "insumo:variacao:cem_vezes_maior",
  "Variação 100× maior (ID 958)",
  chave(conexo({ variacao: 2.32 }, {})),
);
diga(
  chave(
    conexo({ totalMediaAplicacaoPeriodo: 16999.99 }, { totalMediaAplicacaoPeriodo: 6999.98 }),
  ) === "insumo:totalMediaAplicacaoPeriodo:diferente",
  "Total/Média diferente (ID 36949)",
);
diga(
  chave(conexo({ situacaoNome: "Pago" }, { situacaoNome: "Em aberto" })) ===
    "insumo:situacaoNome:diferente",
  "Situação diferente",
);
{
  const parcial = {
    origemDespesaNome: "Reexibição Parcial - Obra",
    capitulosReexibidos: 1,
    percSobreReexibicaoParcial: 10,
  };
  const caso = conexo({ ...parcial, numeroCapitulos: 2 }, { ...parcial, numeroCapitulos: 2.2863 });
  const analise = analisarConexo(caso);
  diga(
    analise.motivo?.chave === "insumo:numeroCapitulos:arredondado",
    "capítulos arredondados (José do Egito)",
    analise.motivo?.chave,
  );
  diga(!ehCorrigivel(analise.motivo!), "capítulos são do produto: sem planilha corrigida");
}

console.log("\nDois insumos juntos");
diga(
  chave(conexo({ variacao: null, situacaoNome: "Em aberto" }, {})) ===
    "combinacao:situacaoNome+variacao",
  "Variação e Situação",
  chave(conexo({ variacao: null, situacaoNome: "Em aberto" }, {})),
);

console.log("\nRegras que só o SharePoint tem (análise de 09/10)");
{
  const caso = conexo(
    {},
    {},
    (calculados) => {
      calculados.dcPagos = 0;
      calculados.dcEmAberto = 0;
    },
    "Bloqueado – Pagamento não compensado",
  );
  diga(chave(caso) === "regra:nao_compensado", "Pagamento não compensado", chave(caso));
  const descricao = descreverMotivo(analisarConexo(caso).motivo!, 155);
  diga(
    descricao.titulo === "Pagamento não compensado" &&
      descricao.explicacao.startsWith("155 conexos"),
    "com nome de negócio",
    descricao.titulo,
  );
}
{
  const caso = conexo(
    {},
    {},
    (calculados) => {
      const aberto = calc({ ...BASE, situacaoNome: "Em aberto" });
      Object.assign(calculados, aberto);
    },
    "Em aberto – Repasse previsto para 30/09/2026",
  );
  diga(chave(caso) === "regra:repasse_previsto", "Pago com repasse ainda previsto", chave(caso));
}

console.log("\nO que só os dados reais de 09/10 mostraram");
{
  // O sistema guarda a Variação com 10 casas; o SharePoint, com todas.
  const caso = conexo({ variacao: 0.0231966667 }, { variacao: 0.0231966666666668 });
  const analise = analisarConexo(caso);
  diga(
    !analise.motivo || analise.motivo.chave === "insumo:variacao:mais_casas",
    "Variação com mais casas no SharePoint vira 'mais casas' (ou bate)",
    analise.motivo?.chave,
  );
  if (analise.motivo)
    diga(
      analise.motivo.onde === "precisao" && !ehCorrigivel(analise.motivo),
      "como precisão, sem nada a corrigir",
    );
}
{
  // O ruído de precisão não pode esconder a regra: "Ñ compensado", com Ñ.
  const caso = conexo(
    { variacao: 0.0231966667 },
    { variacao: 0.0231966666666668 },
    (calculados) => {
      calculados.dcPagos = 0;
      calculados.dcEmAberto = 0;
    },
    "Bloqueado - Pagamento Ñ compensado",
  );
  diga(
    chave(caso) === "regra:nao_compensado",
    "'Pagamento Ñ compensado' + ruído da Variação",
    chave(caso),
  );
}
{
  // A obra escrita de outro jeito não pode atrapalhar a regra nem a combinação.
  const caso = conexo(
    { obra: "José do Egito – O Filme" },
    { obra: "José do Egito - O Filme" },
    (calculados) =>
      Object.assign(
        calculados,
        calc({ ...BASE, obra: "José do Egito – O Filme", situacaoNome: "Em aberto" }),
      ),
    "Em aberto - Repasse previsto para 30/09/2026",
  );
  diga(
    chave(caso) === "regra:repasse_previsto",
    "travessão × hífen na obra não atrapalha a regra",
    chave(caso),
  );
  const parcial = {
    origemDespesaNome: "Reexibição Parcial - Obra",
    percSobreReexibicaoParcial: 10,
  };
  const e2 = conexo(
    { ...parcial, numeroCapitulos: 2, capitulosReexibidos: 1, obra: "Obra A" },
    { ...parcial, numeroCapitulos: 2.2863, capitulosReexibidos: 1.5, obra: "Obra a " },
  );
  diga(
    chave(e2) === "combinacao:capitulosReexibidos+numeroCapitulos",
    "o menor grupo que fecha: capítulos e capítulos reexibidos (sem a obra)",
    chave(e2),
  );
}

console.log("\nNada explica");
diga(
  chave(
    conexo({}, {}, (calculados) => (calculados.dcOriginal = Number(calculados.dcOriginal) + 1)),
  ) === "nao_explicado",
  "diferença sem insumo diferente vira 'não explicado'",
);

console.log("\nOs efeitos somam a diferença total");
{
  const casos = [
    conexo({ variacao: null }, {}),
    conexo(
      { variacao: null, totalMediaAplicacaoPeriodo: 3000 },
      { totalMediaAplicacaoPeriodo: 3000 },
    ),
    conexo({ variacao: 2.32 }, {}),
  ];
  let total = 0;
  let porMotivo = 0;
  for (const caso of casos) {
    const analise = analisarConexo(caso);
    total += Number(caso.sistema.calc.dcPagos) - Number(caso.sharepoint.calc.dcPagos);
    porMotivo += efeitoDoConexo(caso, analise.difere).dcPagos ?? 0;
  }
  diga(
    Math.abs(total - porMotivo) < 1e-9,
    "soma dos motivos = diferença do D.C. Pagos",
    `${total} × ${porMotivo}`,
  );
}

console.log("\nReconhecimento das colunas (cabeçalho real do SharePoint)");
{
  const CAB = [
    null,
    "ID_",
    "Descritivo Orçamento",
    "Obra",
    "Produto",
    "Origem unificada 2",
    "Número de Capitulos",
    "Origem da Despesa",
    "Origem Unificada",
    "Participante",
    "Forma de Participação",
    "Total/Média - Aplicação/Período contratual",
    "Total a Pagar - Reexibição",
    "Total a Pagar - Venda",
    "Variação",
    "Valor Atualizado - Reexibição",
    "Valor Atualizado - Venda",
    "D.C. ORIGINAL",
    "D.C. PAGOS",
    "D.C. EM ABERTO",
    "Situação rel Gerencial",
    "Situação",
    "Instrumento de Licenciamento",
    "Total Pago - Elenco",
    "Cliente",
    "Data de Reexibição",
    "Venda Bruta",
    "Deduções",
    "Valor Liquido - Repasse",
    "Taxa de Conversão",
    "Valor Bruto - R$",
    "Perc. Calculado",
    "% sobre Venda",
    "% sobre Reexibição",
    "Valor a Pagar - Venda (Elenco)",
    "Média Ultimas 12 Retribuições - Aplicação",
    "Valor a Pagar - Reexibição",
    "Valor a Pagar - Reexibição (Média)",
    "% sobre Reexibição (Parcial)",
    "Valor Retribuição Mensal",
    "Valor a Pagar - Reexibição (Parcial)",
    "Valor da Variação - Reexibição",
    "Valor a Pagar - Venda (Dir / Criação)",
    "Valor da Variação - Venda",
    "Tipo de Participação",
    "Capitulos Reexibidos",
    "ID",
  ];
  const reconhecidas = reconhecerColunas(CAB);
  diga(
    reconhecidas.faltando.length === 0,
    "todas as colunas reconhecidas",
    reconhecidas.faltando.join(", "),
  );
  diga(
    reconhecidas.indices.id === 1,
    "o ID é o ID_ (coluna B), não o ID repetido do fim",
    String(reconhecidas.indices.id),
  );
  diga(
    reconhecidas.indices.obra === 4,
    "a Obra é a coluna Produto, como na Origem Unificada",
    String(reconhecidas.indices.obra),
  );
  const semPagos = CAB.map((cabecalho) =>
    cabecalho === "D.C. PAGOS" ? "Valor DC pago" : cabecalho,
  );
  const r2 = reconhecerColunas(semPagos);
  diga(r2.faltando.includes("dcPagos"), "cabeçalho renomeado fica em 'faltando'");
  const r3 = reconhecerColunas(semPagos, { dcPagos: "Valor DC pago" });
  diga(r3.indices.dcPagos === CAB.indexOf("D.C. PAGOS"), "e a escolha guardada resolve");
}

console.log(falhas ? `\n${falhas} falha(s).` : "\n✓ motor da conferência em dia.");
process.exit(falhas ? 1 : 0);
