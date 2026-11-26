/**
 * Confere a etapa de ATUALIZAÇÃO sobre registros REAIS do banco: monta duas
 * linhas de planilha (um conexo de reexibição e um de venda) que juntas tocam
 * as OITO entidades roteadas, aplica, verifica e
 * RESTAURA tudo ao estado original.
 *
 *   npx tsx --env-file=.env scripts/verificar-atualizacao.ts
 *
 * É a rede de segurança da única etapa que altera dado existente. Duas armadilhas
 * ficam cobertas explicitamente:
 *
 *  1. o contrato de VENDA não sai do conexo — vem de licenciamentos.contrato_id;
 *  2. "Considerar função" recai sobre a função ORIGINAL do conexo, mesmo quando
 *     a mesma linha troca a função (a tela lia `raw.funcaoId`, nunca mutado).
 *
 * As conferências são escopadas por `import_id`, nunca por janela de tempo: os
 * casos rodam todos dentro do mesmo segundo.
 */
import { execute, query, getPool } from "../src/db/client";
import { aplicarLookups } from "../src/lib/conexos/import-apply";
import { aplicarAtualizacoes, desfazerAtualizacoes } from "../src/lib/conexos/import-atualizacao";

let ok = true;
const diga = (passou: boolean, texto: string, detalhe = "") => {
  console.log(`  ${passou ? "✓" : "✗"} ${texto}${passou ? "" : "  → " + detalhe}`);
  if (!passou) ok = false;
};
const perto = (valor: unknown, esperado: number) => Math.abs(Number(valor) - esperado) < 1e-6;

// ── 1. Cobaias ──────────────────────────────────────────────────────────────
// Desde a 1.1.6 um conexo é de VENDA (licenciamento + contrato de venda) OU de
// REEXIBIÇÃO (reexibição) — nunca os dois. São duas cobaias, uma por origem, e
// juntas exercitam os oito grupos. Antes havia uma só, com tudo, e o teste
// deixou de rodar quando essa combinação sumiu dos dados.
const [alvo] = await query<{
  id: string;
  produto_id: string;
  contrato_id: string;
  pessoa_id: string;
  funcao_id: string;
  reexibicao_id: string;
}>(
  `select top 1 c.id, c.produto_id, c.contrato_id, c.pessoa_id, c.funcao_id, c.reexibicao_id
     from conexos c
    where c.origem <> 'VENDA' and c.contrato_id is not null and c.pessoa_id is not null
      and c.funcao_id is not null and c.reexibicao_id is not null
    order by len(c.id), c.id`,
);
// O contrato de venda vem de licenciamentos.contrato_id, não do conexo — e tem
// de ser outro registro, para provar que o financeiro não cai no contrato errado.
const [alvoVenda] = await query<{
  id: string;
  contrato_id: string | null;
  licenciamento_id: string;
  venda_id: string;
}>(
  `select top 1 c.id, c.contrato_id, c.licenciamento_id, lic.contrato_id as venda_id
     from conexos c
     join licenciamentos lic on lic.id = c.licenciamento_id
    where c.origem = 'VENDA' and lic.contrato_id is not null
      and (c.contrato_id is null or lic.contrato_id <> c.contrato_id)
      and lic.contrato_id <> @p0
    order by len(c.id), c.id`,
  [alvo?.contrato_id ?? ""],
);
if (!alvo || !alvoVenda) {
  console.error(
    "Faltam cobaias: um conexo de Reexibição com contrato/pessoa/função e um de Venda com contrato no licenciamento.",
  );
  process.exit(1);
}

// Cobaias das PENDÊNCIAS: células cujo alvo não existe no conexo.
const [semReex] = await query<{ id: string }>(
  `select top 1 id from conexos where reexibicao_id is null and id not in (@p0, @p1) order by len(id), id`,
  [alvo.id, alvoVenda.id],
);
const [semLic] = await query<{ id: string }>(
  `select top 1 id from conexos where licenciamento_id is null and id not in (@p0, @p1) order by len(id), id`,
  [alvo.id, alvoVenda.id],
);

console.log(`conexo cobaia (reexibição): ${alvo.id}`);
console.log(`  produto ${alvo.produto_id} | contrato SA ${alvo.contrato_id}`);
console.log(`  reexibição ${alvo.reexibicao_id} | pessoa ${alvo.pessoa_id}`);
console.log(`conexo cobaia (venda): ${alvoVenda.id}`);
console.log(`  licenciamento ${alvoVenda.licenciamento_id} → contrato venda ${alvoVenda.venda_id}`);
console.log(`  função ${alvo.funcao_id}`);
console.log(`  sem reexibição: ${semReex?.id ?? "—"} | sem licenciamento: ${semLic?.id ?? "—"}\n`);

// ── 2. Fixtures de lookup (sempre valores JÁ cadastrados, para a etapa de
//       lookups não criar nada no banco do cliente) ──────────────────────────
const outro = async (tabela: string, atualId: string | null) =>
  (
    await query<{ id: string; nome: string }>(
      `select top 1 id, nome from ${tabela} where id <> @p0 order by id`,
      [atualId ?? ""],
    )
  )[0];

const [prodAtual] = await query<{ tipo_obra_id: string | null }>(
  `select tipo_obra_id from produtos where id = @p0`,
  [alvo.produto_id],
);
const tipoObra = await outro("tipos_obra", prodAtual?.tipo_obra_id ?? null);
const orcamento = await outro("orcamento", null);
const pais = await outro("paises", null);
const indice = await outro("indices_reajuste", null);
const situacao = await outro("situacoes_pagamento", null);
// Moeda NÃO-BRL: é o que faz o valor bruto passar pela taxa de conversão.
const [moedaUSD] = await query<{ id: string; nome: string; codigo: string }>(
  `select top 1 id, nome, codigo from moedas where upper(codigo) <> 'BRL' and codigo <> '' order by id`,
);
// Função de DESTINO (diferente da atual do conexo) — arma a armadilha nº 2.
const funcaoDestino = await outro("funcoes", alvo.funcao_id);

const considerarDe = (extra: string | null) => {
  try {
    return (JSON.parse(extra ?? "{}") as { considerar?: string }).considerar ?? null;
  } catch {
    return null;
  }
};
const [funcOrigemAntes] = await query<{ extra: string | null }>(
  `select extra from funcoes where id = @p0`,
  [alvo.funcao_id],
);
const [funcDestinoAntes] = await query<{ extra: string | null }>(
  `select extra from funcoes where id = @p0`,
  [funcaoDestino.id],
);
// Classificação diferente da atual das DUAS funções, para a conferência
// distinguir quem mudou de quem ficou parado.
const ROTULOS: Record<string, string> = {
  ELENCO_ARTISTICO: "Elenco artístico",
  DIRECAO_CRIACAO: "Direção/criação",
  DIRECAO_CRIACAO_BASE_ELENCO: "Direção/criação – Base elenco",
};
const usados = [considerarDe(funcOrigemAntes?.extra), considerarDe(funcDestinoAntes?.extra)];
const considerarNovo = Object.keys(ROTULOS).find((coluna) => !usados.includes(coluna))!;

// ── 3. Snapshot ─────────────────────────────────────────────────────────────
const COLUNAS: Record<string, { tabela: string; id: string; cols: string[] }> = {
  conexo: {
    tabela: "conexos",
    id: alvo.id,
    cols: [
      "papel",
      "media_ultimas_12",
      "variacao",
      "situacao_pagamento_id",
      "funcao_id",
      "perc_sobre_reexibicao",
      "perc_sobre_reexibicao_parcial",
      // Do conexo desde a 1.3.0 (eram do produto e da reexibição).
      "total_pago_aplicacao_elenco",
      "capitulos_reexibidos",
      // "Participante" troca a pessoa DO CONEXO desde a 1.3.0.
      "pessoa_id",
      // Do conexo desde a 1.4.13.
      "ordem",
      "orcamento_id",
      "favorecido_pessoa_id",
    ],
  },
  // Os % por linha são exceção do CONEXO desde a 1.1.5 (PCT_DO_CONEXO), não do
  // contrato; Taxa de conversão e Deduções são do conexo desde a 1.3.0.
  conexoVenda: {
    tabela: "conexos",
    id: alvoVenda.id,
    cols: [
      "perc_sobre_venda",
      "venda_bruta",
      "taxa_conversao",
      "deducoes",
      "ordem",
      "data_base",
      "observacoes",
      "orcamento_id",
    ],
  },
  produto: {
    tabela: "produtos",
    id: alvo.produto_id,
    cols: ["titulo", "numero_capitulos", "data_inicio_gravacao", "tipo_obra_id", "atualizado_em"],
  },
  contratoSa: {
    tabela: "contratos",
    id: alvo.contrato_id,
    cols: [
      "numero_contrato",
      "numero_contrato_suse",
      "inicio_vigencia",
      "observacoes",
      "moeda_id",
      "pais_origem_id",
      "indice_reajuste_id",
      "percentual_sobre_reexibicao",
      "percentual_sobre_reexibicao_parcial",
      "atualizado_em",
    ],
  },
  contratoVenda: {
    tabela: "contratos",
    id: alvoVenda.venda_id,
    cols: [
      "instrumento_licenciamento",
      "numero_contrato_suse_licenciamento",
      "moeda_id",
      "percentual_sobre_venda",
      "percentual_sobre_venda_parcial",
      "atualizado_em",
    ],
  },
  licenciamento: {
    tabela: "licenciamentos",
    id: alvoVenda.licenciamento_id,
    cols: ["ordem", "data_base", "observacoes", "orcamento_id"],
  },
  reexibicao: {
    tabela: "reexibicoes",
    id: alvo.reexibicao_id,
    cols: ["data", "data_base", "ordem", "observacoes", "orcamento_id"],
  },
  pessoa: { tabela: "pessoas", id: alvo.pessoa_id, cols: ["nome", "atualizado_em"] },
  funcaoOrigem: { tabela: "funcoes", id: alvo.funcao_id, cols: ["extra", "atualizado_em"] },
  funcaoDestino: { tabela: "funcoes", id: funcaoDestino.id, cols: ["extra", "atualizado_em"] },
};

const antes: Record<string, Record<string, unknown>> = {};
for (const [nome, definicao] of Object.entries(COLUNAS)) {
  const [registro] = await query<Record<string, unknown>>(
    `select ${definicao.cols.join(", ")} from ${definicao.tabela} where id = @p0`,
    [definicao.id],
  );
  antes[nome] = registro;
}

// ── 4. Planilha de teste ────────────────────────────────────────────────────
const importId = `imp-upd-${Date.now().toString(36)}`;
await execute(
  `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
   values (@p0, 'teste', 'PRONTA', 'verificacao', 'verificar-atualizacao')`,
  [importId],
);

const celulas: Record<string, string> = {
  id: alvo.id,
  // conexo
  papel: "PAPEL-TESTE",
  mediaUltimas12: "1234,56",
  variacao: "20,71",
  situacao: situacao.nome,
  funcao: funcaoDestino.nome,
  // do conexo desde a 1.3.0 (os ids são os de quando eram de produto/reexibição)
  totalPagoElenco: "12.345,67",
  capitulosReexibidos: "12,5",
  // produto
  produto: "TITULO-TESTE-IMPORT",
  numeroCapitulos: "999",
  dataInicioGravacao: "15/03/2024",
  tipoObra: tipoObra.nome,
  // contrato de serviços artísticos
  numeroContrato: "SA-TESTE-001",
  numeroContratoSUse: "SUSE-SA-TESTE",
  contratoSaInicioVigencia: "01/02/2023",
  contratoSaObservacoes: "OBS-SA-TESTE",
  contratoSaPais: pais.nome,
  contratoSaIndice: indice.nome,
  contratoSaPercReexibicao: "7,5",
  contratoSaPercReexibicaoParcial: "2,5",
  // reexibição — `ordem`/`orcamento` são colunas UNIFICADAS: valem para a
  // reexibição porque este conexo é de reexibição.
  dataReexibicao: "20/06/2024",
  ordem: "ORD-REX-TESTE",
  orcamento: orcamento.nome,
  // pessoa
  participante: "PESSOA-TESTE-IMPORT",
  // 1.4.13: troca o contratado só neste conexo; o contrato não muda.
  contratada: "EMPRESA-TESTE-IMPORT",
  // cadastro de funções
  considerarFuncao: ROTULOS[considerarNovo],
};

// A função entra também na coluna PROMOVIDA — é de lá que a etapa de lookups
// monta o mapa nome→id (JSON_VALUE não é usado para `funcao`).
await execute(
  `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
   values (@p0, 3, @p1, null, @p2, @p3)`,
  [importId, alvo.id, funcaoDestino.nome, JSON.stringify(celulas)],
);
// A pessoa que a etapa de pessoas resolveria para "PESSOA-TESTE-IMPORT": aqui,
// um cadastro que JÁ existe. A troca usa `r_pessoa_id` — e nunca renomeia.
//
// Tem de ser pessoa FÍSICA: desde a 1.4.16 a importação recusa trocar o
// participante por pessoa jurídica (vira aviso), e "a primeira pessoa
// diferente", que este roteiro pegava, pode ser uma empresa.
const [pessoaDaPlanilha] = await query<{ id: string; nome: string }>(
  `select top 1 id, nome from pessoas
    where id <> @p0 and tipo_cadastro like 'PF[_]%' order by id`,
  [alvo.pessoa_id ?? ""],
);
if (!pessoaDaPlanilha) {
  console.error("Base sem outra pessoa física para a troca de participante.");
  process.exit(1);
}
// O mesmo vale para "EMPRESA-TESTE-IMPORT" (1.4.13): a troca usa `r_empresa_id`.
await execute(
  `update conexos_import_linhas set r_pessoa_id = @p1, r_empresa_id = @p1 where import_id = @p0 and linha = 3`,
  [importId, pessoaDaPlanilha.id],
);

// A linha do conexo de VENDA: as mesmas colunas unificadas caem no
// licenciamento, e o financeiro no contrato do licenciamento — menos Venda
// bruta, Taxa de conversão e Deduções, que são do próprio conexo (1.4.6 e
// 1.3.0).
const celulasVenda: Record<string, string> = {
  id: alvoVenda.id,
  contratoVendaInstrumento: "INSTR-VENDA-TESTE",
  contratoVendaNumeroSUse: "SUSE-VENDA-TESTE",
  moeda: moedaUSD.nome,
  contratoVendaVendaBruta: "1.000,00",
  contratoVendaTaxaConversao: "5",
  contratoVendaDeducoes: "500",
  contratoVendaPercVenda: "10",
  ordem: "ORD-LIC-TESTE",
  dataBase: "10/01/2024",
  observacoes: "OBS-LIC-TESTE",
  orcamento: orcamento.nome,
};
await execute(
  `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
   values (@p0, 7, @p1, null, null, @p2)`,
  [importId, alvoVenda.id, JSON.stringify(celulasVenda)],
);

// Linhas de PENDÊNCIA: alvo inexistente no conexo.
if (semReex)
  await execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
     values (@p0, 4, @p1, null, null, @p2)`,
    [
      importId,
      semReex.id,
      // Só campo sem destino possível: `ordem` é unificada e, num conexo de
      // venda, vai legitimamente para o licenciamento. Até a 1.2.4 este era
      // `capitulosReexibidos`, que hoje é do conexo e sempre tem destino.
      JSON.stringify({ id: semReex.id, dataReexibicao: "01/01/2024" }),
    ],
  );
if (semLic)
  await execute(
    `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
     values (@p0, 5, @p1, null, null, @p2)`,
    [
      importId,
      semLic.id,
      JSON.stringify({
        id: semLic.id,
        contratoVendaInstrumento: "Y",
        // Campo que continua no contrato de venda (a Venda bruta é do conexo
        // desde a 1.4.6 e sempre tem destino).
        contratoVendaPercVendaParcial: "10",
      }),
    ],
  );
// Conexo inexistente.
await execute(
  `insert into conexos_import_linhas (import_id, linha, conexo_id, produto, funcao, celulas)
   values (@p0, 6, 'conexo-que-nao-existe', null, null, @p1)`,
  [importId, JSON.stringify({ id: "conexo-que-nao-existe", papel: "X" })],
);

// ── 5. Aplicação ────────────────────────────────────────────────────────────
const rl = await aplicarLookups(importId);
if (rl.funcoesSemConsiderar.length) {
  console.error("Etapa de lookups recusou funções:", rl.funcoesSemConsiderar);
  process.exit(1);
}
const resultado = await aplicarAtualizacoes(importId);
console.log(
  `linhas=${resultado.linhas}  aplicados=${resultado.camposAplicados}  sem alvo=${resultado.camposSemAlvo}  ` +
    `inválidos=${resultado.camposInvalidos}  ids desconhecidos=${resultado.idsDesconhecidos}`,
);
console.log(`por entidade: ${JSON.stringify(resultado.porEntidade)}`);
console.log(`cadastros compartilhados: ${JSON.stringify(resultado.cadastrosCompartilhados)}\n`);

// ── 6. Conferências ─────────────────────────────────────────────────────────
const ler = async (nome: string) => {
  const definicao = COLUNAS[nome];
  const [row] = await query<Record<string, unknown>>(
    `select ${definicao.cols.join(", ")} from ${definicao.tabela} where id = @p0`,
    [definicao.id],
  );
  return row;
};

console.log("CONEXO");
const cx = await ler("conexo");
diga(cx.papel === "PAPEL-TESTE", "papel", String(cx.papel));
diga(perto(cx.media_ultimas_12, 1234.56), "decimal BR (1234,56)", String(cx.media_ultimas_12));
diga(perto(cx.variacao, 0.2071), "variação como fração (÷100)", String(cx.variacao));
diga(
  cx.situacao_pagamento_id === situacao.id,
  "situação por nome",
  String(cx.situacao_pagamento_id),
);
diga(cx.funcao_id === funcaoDestino.id, "função trocada", String(cx.funcao_id));
diga(
  perto(cx.total_pago_aplicacao_elenco, 12345.67),
  "total pago ao elenco — no CONEXO (1.3.0)",
  String(cx.total_pago_aplicacao_elenco),
);
diga(
  perto(cx.capitulos_reexibidos, 12.5),
  "capítulos reexibidos — no CONEXO (1.3.0)",
  String(cx.capitulos_reexibidos),
);

console.log("\nPRODUTO");
const pr = await ler("produto");
diga(pr.titulo === "TITULO-TESTE-IMPORT", "título", String(pr.titulo));
diga(Number(pr.numero_capitulos) === 999, "nº de capítulos", String(pr.numero_capitulos));
diga(pr.data_inicio_gravacao === "2024-03-15", "data BR → ISO", String(pr.data_inicio_gravacao));
diga(pr.tipo_obra_id === tipoObra.id, "tipo de obra por nome", String(pr.tipo_obra_id));

console.log("\nCONTRATO DE SERVIÇOS ARTÍSTICOS");
const sa = await ler("contratoSa");
diga(sa.numero_contrato === "SA-TESTE-001", "número do contrato", String(sa.numero_contrato));
diga(sa.numero_contrato_suse === "SUSE-SA-TESTE", "nº SUse", String(sa.numero_contrato_suse));
diga(sa.inicio_vigencia === "2023-02-01", "início de vigência", String(sa.inicio_vigencia));
diga(sa.observacoes === "OBS-SA-TESTE", "observações", String(sa.observacoes));
diga(sa.pais_origem_id === pais.id, "país por nome", String(sa.pais_origem_id));
diga(sa.indice_reajuste_id === indice.id, "índice por nome", String(sa.indice_reajuste_id));
diga(
  perto(cx.perc_sobre_reexibicao, 7.5),
  "% reexibição — exceção no CONEXO",
  String(cx.perc_sobre_reexibicao),
);
diga(
  perto(cx.perc_sobre_reexibicao_parcial, 2.5),
  "% reexibição parcial — exceção no CONEXO",
  String(cx.perc_sobre_reexibicao_parcial),
);

console.log("\nCONTRATO DE VENDA (via licenciamento)");
const vd = await ler("contratoVenda");
diga(
  vd.instrumento_licenciamento === "INSTR-VENDA-TESTE",
  "instrumento — foi para o contrato do LICENCIAMENTO, não o do conexo",
  String(vd.instrumento_licenciamento),
);
diga(
  vd.numero_contrato_suse_licenciamento === "SUSE-VENDA-TESTE",
  "nº SUse de licenciamento",
  String(vd.numero_contrato_suse_licenciamento),
);
diga(vd.moeda_id === moedaUSD.id, `moeda trocada p/ ${moedaUSD.codigo}`, String(vd.moeda_id));
const cv = await ler("conexoVenda");
diga(perto(cv.venda_bruta, 1000), "venda bruta — no CONEXO (1.4.6)", String(cv.venda_bruta));
diga(
  perto(cv.perc_sobre_venda, 10),
  "% sobre venda — exceção no CONEXO",
  String(cv.perc_sobre_venda),
);
diga(
  perto(cv.taxa_conversao, 5),
  "taxa de conversão — no CONEXO (1.3.0)",
  String(cv.taxa_conversao),
);
diga(perto(cv.deducoes, 500), "deduções — no CONEXO (1.3.0)", String(cv.deducoes));
diga(alvo.contrato_id !== alvoVenda.venda_id, "contrato SA e de venda são registros distintos");

console.log("\nATRIBUTOS DO CONEXO DE VENDA (1.4.13: não gravam no licenciamento)");
const cvAttr = await ler("conexoVenda");
diga(cvAttr.ordem === "ORD-LIC-TESTE", "ordem", String(cvAttr.ordem));
diga(cvAttr.data_base === "2024-01-10", "data-base", String(cvAttr.data_base));
diga(cvAttr.observacoes === "OBS-LIC-TESTE", "observações", String(cvAttr.observacoes));
diga(cvAttr.orcamento_id === orcamento.id, "orçamento por nome", String(cvAttr.orcamento_id));
const lc = await ler("licenciamento");
diga(lc.observacoes !== "OBS-LIC-TESTE", "o licenciamento não mudou", String(lc.observacoes));

console.log("\nREEXIBIÇÃO");
const rx = await ler("reexibicao");
diga(rx.data === "2024-06-20", "data", String(rx.data));
diga(rx.ordem !== "ORD-REX-TESTE", "a ordem não grava mais na reexibição", String(rx.ordem));
const cxAttr = await ler("conexo");
diga(cxAttr.ordem === "ORD-REX-TESTE", "ordem, no conexo", String(cxAttr.ordem));
diga(cxAttr.orcamento_id === orcamento.id, "orçamento, no conexo", String(cxAttr.orcamento_id));

console.log("\nCONTRATADO (1.4.13: troca no conexo, não muda o contrato)");
const [favorecido] = await query<{ id: string }>(
  `select c.favorecido_pessoa_id as id from conexos c where c.id = @p0`,
  [alvo.id],
);
diga(
  favorecido?.id === pessoaDaPlanilha.id,
  "o conexo ganhou o favorecido",
  String(favorecido?.id),
);

console.log("\nPARTICIPANTE (1.3.0: troca no conexo, não renomeia o cadastro)");
const pe = await ler("pessoa");
diga(pe.nome === antes.pessoa.nome, "o cadastro da pessoa NÃO foi renomeado", String(pe.nome));
diga(
  cx.pessoa_id === pessoaDaPlanilha.id,
  "o conexo passou para a pessoa da planilha",
  String(cx.pessoa_id),
);
const trocasDaCarga = await query<{ motivo: string; descricao: string | null }>(
  `select motivo, descricao from conexos_trocas_participante where import_id = @p0 and conexo_id = @p1 and alvo = 'PARTICIPANTE'`,
  [importId, alvo.id],
);
diga(
  trocasDaCarga.length === 1 && trocasDaCarga[0].motivo === "IMPORTACAO",
  "a troca ficou no histórico, com motivo importação",
  JSON.stringify(trocasDaCarga),
);

console.log("\nCADASTRO DE FUNÇÕES (armadilha: vale a função ORIGINAL)");
const fo = await ler("funcaoOrigem");
const fd = await ler("funcaoDestino");
diga(
  considerarDe(fo.extra as string) === considerarNovo,
  `função ORIGINAL reclassificada p/ ${considerarNovo}`,
  String(fo.extra),
);
diga(
  considerarDe(fd.extra as string) === considerarDe(funcDestinoAntes?.extra ?? null),
  "função de DESTINO intacta",
  String(fd.extra),
);

console.log("\nPENDÊNCIAS");
const pend = await query<{ linha: number; campo: string; mensagem: string }>(
  `select linha, campo, mensagem from conexos_import_pendencias
    where import_id = @p0 order by linha, campo`,
  [importId],
);
for (const pendencia of pend)
  console.log(`    linha ${pendencia.linha} · ${pendencia.campo}: ${pendencia.mensagem}`);
if (semReex)
  diga(
    pend.some(
      (pendencia) =>
        pendencia.linha === 4 &&
        pendencia.campo === "dataReexibicao" &&
        /sem reexibição/i.test(pendencia.mensagem),
    ),
    "conexo sem reexibição → pendência, não gravação",
  );
if (semLic) {
  diga(
    pend.some(
      (pendencia) => pendencia.linha === 5 && pendencia.campo === "contratoVendaInstrumento",
    ),
    "conexo sem licenciamento → pendência",
  );
  diga(
    pend.some(
      (pendencia) => pendencia.linha === 5 && pendencia.campo === "contratoVendaPercVendaParcial",
    ),
    "financeiro de venda sem contrato → pendência",
  );
}
diga(
  resultado.idsDesconhecidos === 1,
  "id inexistente contabilizado",
  String(resultado.idsDesconhecidos),
);
diga(
  resultado.camposSemAlvo === pend.filter((pendencia) => pendencia.campo !== "id").length,
  "sem alvo = pendências",
);

// Quebra por entidade: o financeiro reescreve o BLOCO inteiro, então o contrato
// de venda recebe 7 colunas para 4 células. Os três % vão para os conexos
// (5 + 2 na cobaia de reexibição, 1 na de venda), e o contrato de serviços
// artísticos fica com as 6 colunas diretas.
//
// 1.3.0: Total pago ao elenco e Capítulos reexibidos (cobaia de reexibição) e
// Taxa de conversão e Deduções (cobaia de venda) são do conexo: +4 no conexo,
// −1 no produto, −1 na reexibição, e o bloco de venda perdeu taxa, deduções e
// valor líquido.
//
// Também da 1.3.0: "Participante" troca a pessoa do conexo (+1 no conexo) em
// vez de renomear o cadastro — a pessoa sai da conta e do rastro.
//
// Desde a 1.2.2 só conta (e só entra no rastro) o campo que MUDOU: das 7
// colunas do bloco de venda, o % sobre venda e o % parcial são regravados com o
// próprio valor do contrato, e o valor bruto só muda se o contrato era em Real
// (a moeda vira USD e o bruto fica vazio). Na reexibição, o orçamento só conta
// se o escolhido não for o que ela já tinha.
//
// 1.4.6: a Venda bruta é do conexo (+1 no conexo, se mudou) e o contrato de
// venda perdeu a venda bruta e o valor bruto: sem % parcial na linha, o bloco
// financeiro nem é reescrito, e sobram instrumento, nº SUse e moeda.
const ESPERADO: Record<string, number> = {
  // 1.4.13: Ordem, Data base, Observações e Orçamento são do conexo: 4 na cobaia
  // de venda (o orçamento só se mudou) e 2 na de reexibição, que saem das colunas
  // do licenciamento e da reexibição.
  conexo:
    (perto(antes.conexoVenda.venda_bruta, 1000) ? 13 : 14) +
    (antes.conexoVenda.orcamento_id === orcamento.id ? 3 : 4) +
    (antes.conexo.orcamento_id === orcamento.id ? 1 : 2) +
    // O favorecido.
    1,
  produto: 4,
  contratoSa: 6,
  contratoVenda: 3,
  reexibicao: 1,
  funcao: 1,
};
for (const [entidade, quantidade] of Object.entries(ESPERADO))
  diga(
    resultado.porEntidade[entidade] === quantidade,
    `${entidade}: ${quantidade} coluna(s)`,
    String(resultado.porEntidade[entidade]),
  );
diga(
  resultado.camposAplicados ===
    Object.values(ESPERADO).reduce((soma, parcela) => soma + parcela, 0),
  "total de campos aplicados",
  String(resultado.camposAplicados),
);

console.log("\nRASTRO PARA DESFAZER");
const rastro = await query<{ entidade: string; n: number }>(
  `select entidade, count(*) as n from conexos_import_alteracoes
    where import_id = @p0 group by entidade order by entidade`,
  [importId],
);
diga(
  rastro.reduce((soma, item) => soma + Number(item.n), 0) === resultado.camposAplicados,
  "um registro de rastro por campo alterado",
  rastro.map((item) => `${item.entidade}=${item.n}`).join(" "),
);
diga(rastro.length === 6, "rastro cobre as 6 entidades", String(rastro.length));

// ── 7. Desfazer ─────────────────────────────────────────────────────────────
// A restauração é feita pela FUNÇÃO DE PRODUÇÃO, não à mão: é o que prova que
// o desfazer funciona, e não só que o teste sabe limpar a própria sujeira.
const rev = await desfazerAtualizacoes(importId);
console.log(`\ndesfazer: ${rev.campos} campo(s) em ${rev.registros} registro(s)`);
diga(
  rev.campos === resultado.camposAplicados,
  "desfez exatamente o que aplicou",
  String(rev.campos),
);
const [{ trocasRestantes }] = await query<{ trocasRestantes: number }>(
  `select count(*) as trocasRestantes from conexos_trocas_participante where import_id = @p0`,
  [importId],
);
diga(
  Number(trocasRestantes) === 0,
  "o histórico da troca feita pela carga saiu junto",
  String(trocasRestantes),
);

// `atualizado_em` NÃO volta de propósito — o registro foi mexido de fato.
const CARIMBO = "atualizado_em";
let restaurou = true;
for (const [nome, definicao] of Object.entries(COLUNAS)) {
  const depois = await ler(nome);
  for (const coluna of definicao.cols) {
    if (coluna === CARIMBO) continue;
    const valorAntes = antes[nome][coluna];
    const valorDepois = depois[coluna];
    const igual =
      valorAntes instanceof Date && valorDepois instanceof Date
        ? valorAntes.getTime() === valorDepois.getTime()
        : valorAntes == null && valorDepois == null
          ? true
          : String(valorAntes) === String(valorDepois);
    if (!igual) {
      restaurou = false;
      console.log(
        `  ✗ ${nome}.${coluna}: esperado ${String(valorAntes)}, veio ${String(valorDepois)}`,
      );
    }
  }
}
diga(restaurou, "todos os valores voltaram ao original pelo desfazer");

const depoisProduto = await ler("produto");
diga(
  (depoisProduto[CARIMBO] as Date)?.getTime() !== (antes.produto[CARIMBO] as Date)?.getTime(),
  "atualizado_em MANTÉM o carimbo da carga (o registro foi mexido mesmo)",
);

const sobrou = await query<{ n: number }>(
  `select count(*) as n from conexos_import_alteracoes where import_id = @p0`,
  [importId],
);
diga(Number(sobrou[0].n) === 0, "rastro consumido pelo desfazer", String(sobrou[0].n));

// O rastro NÃO pode cair junto com o staging: é o motivo de ele viver fora.
for (const tabela of ["conexos_import_linhas", "conexos_import_pendencias", "conexos_import_mapa"])
  await execute(`delete from ${tabela} where import_id = @p0`, [importId]);
await execute(`delete from conexos_import where id = @p0`, [importId]);

// Devolve o carimbo, para o banco ficar exatamente como estava.
for (const [nome, definicao] of Object.entries(COLUNAS)) {
  if (!definicao.cols.includes(CARIMBO)) continue;
  await execute(`update ${definicao.tabela} set ${CARIMBO} = @p1 where id = @p0`, [
    definicao.id,
    antes[nome][CARIMBO],
  ]);
}
console.log(`\nregistros restaurados: ${restaurou ? "sim" : "NÃO"}`);

await (await getPool()).close();
process.exit(ok && restaurou ? 0 : 1);
