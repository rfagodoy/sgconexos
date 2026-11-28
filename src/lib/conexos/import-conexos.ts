/**
 * Etapa final da importação: cria os CONEXOS a partir do staging.
 *
 * É a única etapa com o volume inteiro da planilha (centenas de milhares de
 * linhas), então nada é acumulado: as linhas são lidas em blocos, convertidas e
 * despejadas por bulk copy. Todos os vínculos já estão resolvidos nas colunas
 * `r_*` das etapas anteriores — aqui só resta converter os escalares e gravar.
 */
import { bulkInsertRows, query, queryOne, execute, type BulkColumn } from "@/db/client";
import { camposEscalaresDeCelulas, origemBaseDeRotulo, sqlParticipantePJ } from "./import-xlsx";
import { gravarMapa } from "./import-resolver";
import { decimalDaPlanilha, parseDateISO, parseNumberBR } from "./import";
import { decimalDoBanco } from "@/lib/decimal";
import { lerDecimal } from "@/lib/decimal-sql";
import { alinharSequenceDeConexos } from "./sequencia-ids";
import { informar } from "@/lib/aviso";

/**
 * camelCase (Conexo) → coluna física, só dos campos que a importação preenche.
 *
 * ⚠️ Só entra aqui campo que alguém LÊ de volta. A auditoria (F4.4) encontrou 17
 * campos financeiros que a planilha entregava, a importação gravava, e nada no
 * sistema exibia: a grade mostra o RF007 materializado (`calc_*`) e o recálculo
 * não usa nenhum deles como insumo. O número entrava no banco e sumia.
 *
 * Eles saíram deste mapa e passaram por `CAMPOS_RECUSADOS`, que registra
 * pendência por linha. Ver o comentário lá.
 *
 * Observações, Ordem, Data base e Orçamento são do conexo desde a 1.4.13 e não
 * passam por este mapa: saem das células, logo adiante. As etapas de licenciamento
 * e reexibição seguem gravando os próprios valores, para a tela de Produtos.
 */
const CAMPO_PARA_COLUNA: Record<string, string> = {
  papel: "papel",
  formaParticipacao: "forma_participacao",
  numeroAP: "numero_ap",
  cnpjCpf: "cnpj_cpf",
  dataSolicitacao: "data_solicitacao",
  dataBaseAtualizacao: "data_base_atualizacao",
  aplicacaoInicio: "aplicacao_inicio",
  aplicacaoTermino: "aplicacao_termino",
  totalPagoAplicacaoElenco: "total_pago_aplicacao_elenco",
  // Do conexo desde a 1.3.0 (eram do contrato de venda e da reexibição); a
  // venda bruta, desde a 1.4.6.
  vendaBruta: "venda_bruta",
  taxaConversao: "taxa_conversao",
  deducoes: "deducoes",
  capitulosReexibidos: "capitulos_reexibidos",
  // Exceção do conexo sobre o % do contrato (1.1.5). A coluna da planilha que
  // de fato traz o % por linha é a do contrato — ver `excecaoDePercentual`.
  percSobreVenda: "perc_sobre_venda",
  percSobreReexibicao: "perc_sobre_reexibicao",
  percSobreReexibicaoParcial: "perc_sobre_reexibicao_parcial",
  totalMediaAplicacaoPeriodo: "total_media_aplicacao_periodo",
  valorRetribuicaoMensal: "valor_retribuicao_mensal",
  mediaUltimas12: "media_ultimas_12",
  variacao: "variacao",
};

/**
 * Campos que a planilha pode trazer e que o sistema NÃO tem como honrar.
 *
 * Antes eram gravados em silêncio em colunas que ninguém lê. Agora viram
 * PENDÊNCIA: o usuário vê, na mesma tela onde vê os outros problemas da carga,
 * que aquele número não entrou — e por quê. Um valor ignorado que ninguém avisa
 * é pior que um erro, porque quem conferir a planilha vai jurar que importou.
 *
 * O motivo é diferente conforme o campo, e a mensagem diz qual é:
 *
 *   • RF007 — o sistema CALCULA e mostra o resultado em `calc_*`. Informar pela
 *     planilha não teria efeito nenhum na tela.
 *   • CONTRATO — o percentual vem do cadastro do contrato (`cv.percentual_*`),
 *     não do conexo. Gravar no conexo não muda o cálculo.
 *   • SEM EXIBIÇÃO — existe coluna no banco, mas nenhuma tela mostra e nenhuma
 *     conta usa. É resto do desenho antigo.
 */
export const CAMPOS_RECUSADOS: Record<string, string> = {
  // Saídas do RF007 (ver CALC_PERSISTIDAS em columns-sql.ts).
  totalPagarReexibicao: "é calculado pelo sistema (RF007)",
  totalPagarVenda: "é calculado pelo sistema (RF007)",
  valorAtualizadoReexibicao: "é calculado pelo sistema (RF007)",
  valorAtualizadoVenda: "é calculado pelo sistema (RF007)",
  valorVariacaoReexibicao: "é calculado pelo sistema (RF007)",
  valorVariacaoVenda: "é calculado pelo sistema (RF007)",
  dcPagos: "é calculado pelo sistema (RF007)",
  // `percSobreVenda`, `percSobreReexibicao` e `percSobreReexibicaoParcial`
  // SAÍRAM daqui na 1.1.5: viraram a exceção do conexo sobre o % do contrato
  // (PCT_*_EFETIVO em columns-sql.ts) e agora são lidos pela grade e pelo
  // cálculo. Ver `excecaoDePercentual`, abaixo.
  // Colunas sem nenhuma leitura no sistema.
  baseCalculo: "não é exibido nem usado pelo sistema",
  mediaCriacaoDirecao: "não é exibido nem usado pelo sistema",
  totalPagoAplicacao: "não é exibido nem usado pelo sistema",
  valorPago: "não é exibido nem usado pelo sistema",
  valorAtualizadoReexibicaoMesCorrente: "não é exibido nem usado pelo sistema",
  dcBruto: "não é exibido nem usado pelo sistema",
  dcAbertoAte: "não é exibido nem usado pelo sistema",
};

/** Colunas gravadas, na ordem posicional do bulk copy. */
const COLS_CONEXO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "produto_id", type: "nvarchar", nullable: false },
  { name: "origem", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "contrato_id", type: "nvarchar" },
  { name: "elenco_item_id", type: "nvarchar" },
  { name: "pessoa_id", type: "nvarchar" },
  { name: "funcao_id", type: "nvarchar" },
  { name: "licenciamento_id", type: "nvarchar" },
  { name: "reexibicao_id", type: "nvarchar" },
  { name: "empresa_contratada_id", type: "nvarchar" },
  { name: "origem_despesa_id", type: "nvarchar" },
  { name: "situacao_pagamento_id", type: "nvarchar" },
  { name: "tipo_solicitacao_id", type: "nvarchar" },
  { name: "indice_reajuste_id", type: "nvarchar" },
  { name: "territorio_exibicao_id", type: "nvarchar" },
  { name: "papel", type: "nvarchar" },
  { name: "ordem", type: "nvarchar" },
  { name: "forma_participacao", type: "nvarchar" },
  { name: "numero_ap", type: "nvarchar" },
  { name: "cnpj_cpf", type: "nvarchar" },
  { name: "observacoes", type: "nvarcharmax" },
  { name: "data_solicitacao", type: "nvarchar" },
  { name: "data_base_atualizacao", type: "nvarchar" },
  { name: "data_base", type: "nvarchar" },
  { name: "orcamento_id", type: "nvarchar" },
  { name: "dc_aberto_ate", type: "nvarchar" },
  { name: "aplicacao_inicio", type: "nvarchar" },
  { name: "aplicacao_termino", type: "nvarchar" },
  { name: "total_pago_aplicacao", type: "float" },
  { name: "total_pago_aplicacao_elenco", type: "float" },
  { name: "venda_bruta", type: "float" },
  { name: "taxa_conversao", type: "float" },
  { name: "deducoes", type: "float" },
  { name: "capitulos_reexibidos", type: "float" },
  { name: "total_media_aplicacao_periodo", type: "float" },
  { name: "base_calculo", type: "float" },
  { name: "media_criacao_direcao", type: "float" },
  { name: "valor_retribuicao_mensal", type: "float" },
  { name: "media_ultimas_12", type: "float" },
  { name: "perc_sobre_reexibicao", type: "float" },
  { name: "perc_sobre_reexibicao_parcial", type: "float" },
  { name: "perc_sobre_venda", type: "float" },
  { name: "valor_atualizado_reexibicao", type: "float" },
  { name: "valor_atualizado_reexibicao_mes_corrente", type: "float" },
  { name: "valor_atualizado_venda", type: "float" },
  { name: "valor_variacao_reexibicao", type: "float" },
  { name: "valor_variacao_venda", type: "float" },
  { name: "variacao", type: "float" },
  { name: "dc_bruto", type: "float" },
  { name: "dc_pagos", type: "float" },
  { name: "valor_pago", type: "float" },
  { name: "total_pagar_reexibicao", type: "float" },
  { name: "total_pagar_venda", type: "float" },
  { name: "custom_fields", type: "nvarcharmax" },
];

/**
 * COLUNAS DE USUÁRIO: células cujo id técnico é `cf:<nome>` viram entradas no
 * JSON `conexos.custom_fields`, chaveadas pelo nome técnico.
 *
 * A planilha sempre carregou essas colunas (o exportador emite qualquer coluna
 * visível, inclusive as criadas pelo usuário) e o parser sempre as guardou no
 * staging — mas nenhuma fase de aplicação as lia, então voltavam para o sistema
 * como se não existissem. O valor é gravado como TEXTO, exatamente como veio:
 * o servidor não conhece o tipo declarado no gerenciador de colunas (a
 * definição mora na preferência do usuário), e a grade já lê tudo por
 * `JSON_VALUE` com `TRY_CAST` quando precisa de número.
 *
 * O nome técnico é validado antes de virar chave: ele volta a aparecer dentro
 * de caminhos JSON literais (`$.nome`) na atualização.
 */
const CF_PREFIXO = "cf:";
const CF_NOME_VALIDO = /^[a-z0-9_]+$/i;

/** Tipo declarado no gerenciador de colunas, por nome técnico. */
export type TiposDeColunaDeUsuario = Record<string, string>;

/**
 * Lê o TIPO de cada coluna de usuário.
 *
 * `custom_fields` é um JSON sem esquema; sem esta consulta a importação não
 * teria como saber que "ID_:Data de Solicitação" é DATA, e gravaria o que a
 * planilha entregou — o serial cru do Excel.
 *
 * ⚠️ Isto lia as PREFERÊNCIAS de todos os usuários e ficava com "a primeira
 * definição" de cada nome técnico, num select SEM `order by`: dois usuários
 * declarando o mesmo nome com tipos diferentes faziam o vencedor depender da
 * ordem que o SQL Server devolvesse, e mudar entre execuções. A definição virou
 * schema numa tabela, com o nome técnico ÚNICO — não há mais o que desempatar.
 * Ver `migrations/011-colunas-usuario.sql`.
 */
export async function tiposDeColunasDeUsuario(): Promise<TiposDeColunaDeUsuario> {
  const linhas = await query<{ nome: string; tipo: string }>(
    `select nome_tecnico as nome, tipo from conexos_colunas_usuario`,
  );
  const out: TiposDeColunaDeUsuario = {};
  for (const linha of linhas) out[linha.nome] = linha.tipo;
  return out;
}

export interface ProblemaCelula {
  campo: string;
  mensagem: string;
}

/**
 * Patch {nomeTecnico: valor} das células de coluna de usuário.
 *
 * Converte pelo TIPO declarado, exatamente como as colunas nativas: data vira
 * ISO (inclusive a partir do SERIAL do Excel — o leitor em streaming roda com
 * `styles: "ignore"`, então célula formatada como data chega como número puro)
 * e número vira número de verdade, sem o ponto de milhar e com a vírgula
 * decimal já resolvida. Sem isso, "15/09/2016" era gravado como "42628" e a
 * grade, que formata a coluna como data, exibia "01/01/42628".
 *
 * Valor que não casa com o tipo vira PENDÊNCIA, e não um dado torto gravado em
 * silêncio — mesma regra dos campos nativos.
 */
export function customFieldsPatchDeCelulas(
  celulas: Record<string, string>,
  tipos: TiposDeColunaDeUsuario,
): { patch: Record<string, string | number> | null; problemas: ProblemaCelula[] } {
  let patch: Record<string, string | number> | null = null;
  const problemas: ProblemaCelula[] = [];
  for (const [id, valor] of Object.entries(celulas)) {
    if (!id.startsWith(CF_PREFIXO)) continue;
    const nome = id.slice(CF_PREFIXO.length);
    if (!CF_NOME_VALIDO.test(nome)) continue;
    const texto = (valor ?? "").trim();
    if (!texto) continue;
    const tipo = tipos[nome];
    if (tipo === "data" || tipo === "datahora") {
      const iso = parseDateISO(texto);
      if (!iso) {
        problemas.push({ campo: id, mensagem: `Data inválida: "${texto}".` });
        continue;
      }
      (patch ??= {})[nome] = iso;
    } else if (tipo === "numero" || tipo === "valor") {
      const numero = parseNumberBR(texto);
      if (!Number.isFinite(numero)) {
        problemas.push({ campo: id, mensagem: `Valor não numérico: "${texto}".` });
        continue;
      }
      (patch ??= {})[nome] = numero;
    } else {
      (patch ??= {})[nome] = texto;
    }
  }
  return { patch, problemas };
}

const ORDEM_COLUNAS = COLS_CONEXO.map((coluna) => coluna.name);

export interface ResultadoConexos {
  criados: number;
  ignorados: number;
  problemas: number;
}

/**
 * Reserva um intervalo contíguo de ids na SEQUENCE — mesma origem usada pela
 * tela, para os ids da importação não colidirem com os da inclusão manual.
 */
async function reservarIds(quantidade: number): Promise<number> {
  if (quantidade <= 0) return 0;
  const row = await queryOne<{ primeiro: number | string }>(
    `declare @first sql_variant;
     exec sys.sp_sequence_get_range
       @sequence_name = N'dbo.conexos_id_seq',
       @range_size = @p0,
       @range_first_value = @first output;
     select convert(bigint, @first) as primeiro;`,
    [quantidade],
  );
  return Number(row?.primeiro ?? 0);
}

/** Só dígitos: é o domínio de id que a sequence produz. Ver `idDeclarado`. */
const SO_DIGITOS = /^\d+$/;

/**
 * Garante que a sequence esteja ADIANTE de `piso`.
 *
 * ⚠️ Isto não é higiene, é o que impede uma falha adiada. Entrando o id 187593
 * numa base com a sequence em 1, as inclusões automáticas seguintes recebem
 * 1, 2, 3… e quebram com violação de chave primária ao chegar num id que a
 * carga já ocupou — semanas depois, longe da importação que causou.
 *
 * `RESTART WITH` só é emitido quando a sequence está ATRÁS: recuá-la seria pior
 * que não fazer nada.
 */
async function garantirSequenceAdiante(piso: number): Promise<number | null> {
  if (!Number.isFinite(piso) || piso <= 0) return null;
  const row = await queryOne<{ atual: number | string | null }>(
    `select convert(bigint, current_value) as atual
       from sys.sequences where name = 'conexos_id_seq'`,
  );
  const atual = Number(row?.atual ?? 0);
  if (atual > piso) return null;
  const novo = piso + 1;
  // `ALTER SEQUENCE` não aceita parâmetro; o valor é um inteiro que veio de
  // `TRY_CONVERT(bigint, …)` ou de `SO_DIGITOS`, e passou por `Number`.
  await execute(`alter sequence conexos_id_seq restart with ${novo}`);
  return novo;
}

export async function aplicarConexos(
  importId: string,
  /** Chamado a cada lote gravado (1.1.13: andamento na tela). */
  aoProgredir?: (feitas: number, total: number) => Promise<void>,
): Promise<ResultadoConexos> {
  const agora = new Date();

  // Entram as linhas de INCLUSÃO que chegaram com produto resolvido — sem
  // produto não há conexo possível. São dois casos:
  //
  //   • id em branco ................ inclusão com id da sequence
  //   • id preenchido que NÃO existe . inclusão COM O ID INFORMADO
  //
  // O segundo caso existe para a carga histórica: o gabarito traz os números do
  // sistema legado, esparsos, e eles têm de ser preservados. Antes essas linhas
  // eram recusadas com "ID não existe".
  //
  // Id preenchido que JÁ existe não entra aqui: é atualização, tratada por
  // `aplicarAtualizacoes`.
  const alvo = `from conexos_import_linhas l
     where l.import_id = @p0 and l.r_produto_id is not null
       and (l.conexo_id is null
            or not exists (select 1 from conexos c where c.id = l.conexo_id))`;
  const total = Number(
    (await queryOne<{ n: number }>(`select count(*) as n ${alvo}`, [importId]))?.n ?? 0,
  );
  if (total === 0) return { criados: 0, ignorados: 0, problemas: 0 };

  // ANTES de reservar: a sequence tem de estar adiante do que a TABELA já ocupa.
  //
  // ⚠️ Sem isto a carga escreve por cima de ids existentes. Aconteceu: numa base
  // cujos conexos vinham de carga histórica (ids esparsos até 187593) com a
  // sequence em 1, uma planilha de 100 mil linhas SEM id informado reservou a
  // faixa 1..100000 e morreu no id 47186, já ocupado — depois de gravar 40 mil
  // conexos, que o desfazer não conseguiu remover.
  //
  // A guarda que existia (ver `garantirSequenceAdiante`, chamada no fim) olhava
  // só o maior id vindo da PLANILHA. Planilha sem id informado a deixava com
  // zero, e ela não fazia nada — exatamente o caso que quebrou.
  //
  // 1.1.7: e não basta estar ADIANTE — tem de estar EXATAMENTE no último ID + 1
  // (a regra do Rafael). Só empurrar para a frente deixava gasto todo número
  // de carga desfeita, e a carga seguinte pulava a faixa. O piso conta também
  // os IDs de conexos EXCLUÍDOS, que não podem voltar, e os informados nesta
  // planilha. Ver `sequencia-ids.ts`.
  const alinhada = await alinharSequenceDeConexos(importId);
  if (alinhada.de !== alinhada.para) {
    informar("importacao.numeracao_alinhada", { de: alinhada.de, para: alinhada.para });
  }

  // IDs informados que pertenceram a um conexo EXCLUÍDO: o número não pode
  // voltar, nem trazido pela planilha. Viram pendência da linha, como o ID
  // repetido.
  const excluidosInformados = new Set(
    (
      await query<{ id: string }>(
        `select distinct x.id from conexos_excluidos x
          where x.id in (select l.conexo_id ${alvo} and l.conexo_id is not null)`,
        [importId],
      )
    ).map((linha) => linha.id),
  );

  // A sequence só cobre as linhas SEM id informado. Reservar para todas gastaria
  // faixa à toa e abriria buraco na numeração.
  const semId = Number(
    (
      await queryOne<{ n: number }>(`select count(*) as n ${alvo} and l.conexo_id is null`, [
        importId,
      ])
    )?.n ?? 0,
  );
  let proximo = await reservarIds(semId);

  // Ids informados já usados nesta carga: a planilha pode repetir o mesmo número
  // em duas linhas, e sem esta checagem o segundo estouraria a chave primária no
  // meio do bulk insert — derrubando o lote inteiro, não só a linha ruim.
  const idsInformados = new Set<string>();
  let maiorInformado = 0;

  // Lookups por linha vêm dos mapas montados nas etapas anteriores.
  const mapaDe = async (tipo: string) =>
    new Map(
      (
        await query<{ chave: string; valor: string }>(
          `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = @p1`,
          [importId, tipo],
        )
      ).map((linha) => [linha.chave, linha.valor] as const),
    );
  // Tipos das colunas de usuário: lidos UMA vez por carga (ver
  // `tiposDeColunasDeUsuario`) e usados para converter cada célula `cf:`.
  const tiposCf = await tiposDeColunasDeUsuario();
  const situacoes = await mapaDe("situacao");
  const tiposSolicitacao = await mapaDe("tipoSolicitacao");
  const origensDespesa = await mapaDe("origemDespesa");
  const indices = await mapaDe("indice");
  const territorios = await mapaDe("territorio");
  const orcamentos = await mapaDe("orcamento");

  // ── Percentuais: exceção do conexo sobre o do contrato ────────────────────
  //
  // "% sobre venda", "% sobre reexibição" e "(Parcial)" são do CONTRATO, mas a
  // planilha traz um por LINHA — e várias linhas dividem o mesmo contrato com
  // percentuais diferentes (o contrato de venda "187 V 5" tinha 344
  // participantes com 2%, 5%, 1%, 0,7%…). O contrato fica com o da primeira
  // linha (`aplicarContratos`); aqui cada linha cujo percentual DIFERE do que
  // ficou no contrato grava o seu no conexo. Linha sem contrato (Reexibição
  // não tem contrato de venda) também grava: antes o valor sumia sem aviso.
  const pctDoContrato = new Map<
    string,
    { pv: string | null; pr: string | null; prp: string | null }
  >();
  for (const contrato of await query<{
    id: string;
    pv: string | null;
    pr: string | null;
    prp: string | null;
  }>(
    `select id, ${lerDecimal("percentual_sobre_venda")} as pv,
            ${lerDecimal("percentual_sobre_reexibicao")} as pr,
            ${lerDecimal("percentual_sobre_reexibicao_parcial")} as prp
       from contratos
      where id in (select l.r_contrato_sa_id from conexos_import_linhas l
                    where l.import_id = @p0 and l.r_contrato_sa_id is not null
                   union
                   select lic.contrato_id from conexos_import_linhas l
                     join licenciamentos lic on lic.id = l.r_licenciamento_id
                    where l.import_id = @p0)`,
    [importId],
  )) {
    pctDoContrato.set(contrato.id, { pv: contrato.pv, pr: contrato.pr, prp: contrato.prp });
  }
  const contratoDoLicenciamento = new Map(
    (
      await query<{ chave: string; valor: string }>(
        `select distinct l.r_licenciamento_id as chave, lic.contrato_id as valor
           from conexos_import_linhas l
           join licenciamentos lic on lic.id = l.r_licenciamento_id
          where l.import_id = @p0 and lic.contrato_id is not null`,
        [importId],
      )
    ).map((linha) => [linha.chave, linha.valor] as const),
  );
  /** O % da linha, quando ele difere do contrato; `undefined` = vale o do contrato. */
  const excecaoDePercentual = (
    celula: string | undefined,
    doContrato: string | null | undefined,
  ): string | undefined => {
    const daPlanilha = decimalDaPlanilha((celula ?? "").trim());
    if (daPlanilha === null) return undefined;
    const daContrato = doContrato == null ? null : decimalDoBanco(doContrato);
    return daContrato !== null && daContrato === daPlanilha ? undefined : daPlanilha;
  };

  const pendencias: unknown[][] = [];
  /** Colunas calculadas preenchidas: campo → primeira linha e quantas. */
  const calculadasPreenchidas = new Map<string, { primeira: number; n: number }>();
  let criados = 0;
  let ignorados = 0;

  // As linhas-alvo são CONGELADAS antes do laço (1.1.13).
  //
  // ⚠️ Até a 1.1.12 o laço paginava o próprio `alvo` com OFFSET — e o `alvo`
  // ENCOLHE a cada lote: a linha com ID informado deixa de casar com "conexo
  // não existe" assim que o lote a grava. O offset avançava 20 mil sobre um
  // conjunto que já tinha perdido 20 mil, então cada lote gravado pulava o
  // seguinte. Uma carga de 145 mil linhas, todas com ID, criou exatamente
  // 80.000 conexos e terminou como SUCESSO, com as outras 65 mil contadas como
  // "ID inexistente que não pôde ser criado". Não aparecia nos testes porque a
  // medição de 200 mil era sem ID e as cargas com ID tinham um lote só.
  //
  // Paginar por chave (`linha > última`) não bastaria: a linha que REPETE um
  // ID já gravado num lote anterior também sairia do `alvo` em silêncio, em
  // vez de ser recusada como duplicada. Com a lista fixa, toda linha-alvo passa
  // pelo laço exatamente uma vez — e a conta no fim confere isso.
  const alvos = (
    await query<{ linha: number }>(`select l.linha ${alvo} order by l.linha`, [importId])
  ).map((linha) => linha.linha);

  const LOTE = 20_000;
  for (let inicio = 0; inicio < alvos.length; inicio += LOTE) {
    const linhas = await query<{
      linha: number;
      conexo_id: string | null;
      celulas: string;
      origem_despesa: string | null;
      r_produto_id: string;
      r_pessoa_id: string | null;
      r_empresa_id: string | null;
      r_funcao_id: string | null;
      r_contrato_sa_id: string | null;
      r_elenco_item_id: string | null;
      r_licenciamento_id: string | null;
      r_reexibicao_id: string | null;
      participante_pj: number;
    }>(
      `select l.linha, l.conexo_id, l.celulas, l.origem_despesa, l.r_produto_id, l.r_pessoa_id,
              l.r_empresa_id, l.r_funcao_id, l.r_contrato_sa_id, l.r_elenco_item_id,
              l.r_licenciamento_id, l.r_reexibicao_id,
              case when ${sqlParticipantePJ("l")} then 1 else 0 end as participante_pj
         from conexos_import_linhas l
        where l.import_id = @p0
          and l.linha in (select cast(value as int) from openjson(@p1))
        order by l.linha`,
      [importId, JSON.stringify(alvos.slice(inicio, inicio + LOTE))],
    );

    const bloco: unknown[][] = [];
    // Par linha→id DESTE lote. Antes era um acumulador único, gravado depois do
    // laço inteiro — e era isso que tornava uma carga interrompida
    // irrecuperável: o mapa `conexoNovo` é a única coisa que o desfazer consulta
    // para saber quais conexos remover. Uma falha no meio deixava conexos
    // gravados e mapa vazio, então o desfazer apagava produtos e pessoas, não
    // apagava conexo nenhum, e ainda esbarrava em `fk_conexos_produto` ao tentar
    // remover produto que já tinha conexo apontando.
    const paresDoLote: Array<[string, string]> = [];
    for (const linha of linhas) {
      const celulas = JSON.parse(linha.celulas) as Record<string, string>;
      // Origem é OBRIGATÓRIA e decide de qual lado do produto o conexo lê
      // (licenciamento ou reexibição). Não há palpite padrão: gravar no lado
      // errado muda o cálculo de venda, então a linha é recusada com o motivo.
      const rotuloOrigem = (linha.origem_despesa ?? "").trim();
      const origem = origemBaseDeRotulo(rotuloOrigem);
      if (!origem) {
        ignorados++;
        pendencias.push([
          importId,
          linha.linha,
          null,
          "origemDespesa",
          rotuloOrigem
            ? `Origem "${rotuloOrigem}" não permite decidir entre Venda e Reexibição. ` +
              `Use um valor de "Origem da despesa" baseado em Venda ou em Reexibição ` +
              `(ex.: "Venda", "Reexibição", "Reexibição Parcial - Cláusula").`
            : `Origem não informada. A coluna "Origem" é obrigatória e deve ser ` +
              `baseada em Venda ou em Reexibição.`,
        ]);
        continue;
      }

      // Participante é sempre pessoa física (1.4.16). A conferência já avisou
      // (item "participante-pj"), e a etapa de pessoas não criou essa pessoa.
      // Antes do id, pelo mesmo motivo da origem: linha recusada não reserva número.
      if (linha.participante_pj) {
        ignorados++;
        pendencias.push([
          importId,
          linha.linha,
          null,
          "participante",
          (
            `Participante "${(celulas.participante ?? "").trim()}" está como pessoa jurídica (pelo Tipo ` +
            `de cadastro, ou por trazer CNPJ sem CPF). Participante é sempre pessoa física: a ` +
            `linha ficou de fora.`
          ).slice(0, 400),
        ]);
        continue;
      }

      // ── Id: o informado na planilha, ou o próximo da sequence ──────────────
      // Fica DEPOIS da checagem de origem de propósito: linha recusada ali não
      // é inserida, e marcar o id como usado faria uma linha boa mais adiante,
      // com o mesmo número, ser recusada como duplicada.
      const informado = (linha.conexo_id ?? "").trim();
      let id: string;
      if (informado) {
        const recusa = !SO_DIGITOS.test(informado)
          ? `ID "${informado}" não é numérico. O ID de conexo aceita só dígitos — é o mesmo domínio que o sistema gera.`
          : !Number.isSafeInteger(Number(informado))
            ? `ID "${informado}" é grande demais para ser tratado com segurança.`
            : idsInformados.has(informado)
              ? `ID "${informado}" aparece em mais de uma linha desta planilha. Cada conexo novo precisa de um ID único.`
              : excluidosInformados.has(informado)
                ? `ID "${informado}" era de um conexo excluído, e o número de um conexo excluído não é reaproveitado. Deixe o ID em branco para o sistema numerar.`
                : null;
        if (recusa) {
          ignorados++;
          pendencias.push([importId, linha.linha, null, "id", recusa]);
          continue;
        }
        idsInformados.add(informado);
        maiorInformado = Math.max(maiorInformado, Number(informado));
        id = informado;
      } else {
        id = String(proximo++);
      }

      const { campos, problemas } = camposEscalaresDeCelulas(celulas);
      for (const problema of problemas) {
        pendencias.push([importId, linha.linha, null, problema.campo, problema.mensagem]);
      }

      // Campo que o sistema não honra vira PENDÊNCIA VISÍVEL, não descarte
      // silencioso. Só reclama do que veio PREENCHIDO: a planilha exportada
      // traz a coluna, e reclamar de célula vazia encheria a carga de ruído.
      //
      // UMA pendência por coluna, não por linha (1.1.8): a planilha passou a
      // aceitar colar nas calculadas, e um bloco colado de outra planilha traz
      // todas preenchidas — 70 linhas × 6 colunas eram 420 pendências iguais.
      for (const campo of Object.keys(CAMPOS_RECUSADOS)) {
        const valor = campos[campo];
        if (valor === undefined || valor === null || valor === "") continue;
        const preenchidas = calculadasPreenchidas.get(campo);
        if (preenchidas) preenchidas.n++;
        else calculadasPreenchidas.set(campo, { primeira: linha.linha, n: 1 });
      }

      const valores: Record<string, unknown> = {
        id,
        produto_id: linha.r_produto_id,
        origem,
        criado_em: agora,
        contrato_id: linha.r_contrato_sa_id ?? null,
        elenco_item_id: linha.r_elenco_item_id ?? null,
        pessoa_id: linha.r_pessoa_id ?? null,
        funcao_id: linha.r_funcao_id ?? null,
        licenciamento_id: linha.r_licenciamento_id ?? null,
        reexibicao_id: linha.r_reexibicao_id ?? null,
        empresa_contratada_id: linha.r_empresa_id ?? null,
        origem_despesa_id:
          origensDespesa.get((celulas.origemDespesa ?? "").trim().toLowerCase()) ?? null,
        situacao_pagamento_id: situacoes.get((celulas.situacao ?? "").trim().toLowerCase()) ?? null,
        tipo_solicitacao_id:
          tiposSolicitacao.get((celulas.tipoSolicitacao ?? "").trim().toLowerCase()) ?? null,
        indice_reajuste_id:
          indices.get((celulas.indiceReajuste ?? "").trim().toLowerCase()) ?? null,
        // Território: o cadastro é criado na etapa de lookups quando não existe.
        territorio_exibicao_id:
          territorios.get((celulas.territorioExibicao ?? "").trim().toLowerCase()) ?? null,
        custom_fields: (() => {
          const { patch, problemas: probCf } = customFieldsPatchDeCelulas(celulas, tiposCf);
          for (const problema of probCf)
            pendencias.push([importId, linha.linha, null, problema.campo, problema.mensagem]);
          return patch ? JSON.stringify(patch) : null;
        })(),
      };
      for (const [campo, valor] of Object.entries(campos)) {
        const col = CAMPO_PARA_COLUNA[campo];
        if (col) valores[col] = valor;
      }
      // Atributos do próprio conexo (1.4.13, migração 045).
      valores.observacoes = celulas.observacoes || null;
      valores.ordem = celulas.ordem || null;
      valores.data_base = parseDateISO((celulas.dataBase ?? "").trim()) ?? null;
      valores.orcamento_id = orcamentos.get((celulas.orcamento ?? "").trim().toLowerCase()) ?? null;

      const ctSa = linha.r_contrato_sa_id ? pctDoContrato.get(linha.r_contrato_sa_id) : undefined;
      const idVenda = linha.r_licenciamento_id
        ? contratoDoLicenciamento.get(linha.r_licenciamento_id)
        : undefined;
      const ctVenda = idVenda ? pctDoContrato.get(idVenda) : undefined;
      const pv = excecaoDePercentual(celulas.contratoVendaPercVenda, ctVenda?.pv);
      const pr = excecaoDePercentual(celulas.contratoSaPercReexibicao, ctSa?.pr);
      const prp = excecaoDePercentual(celulas.contratoSaPercReexibicaoParcial, ctSa?.prp);
      if (pv !== undefined) valores.perc_sobre_venda = pv;
      if (pr !== undefined) valores.perc_sobre_reexibicao = pr;
      if (prp !== undefined) valores.perc_sobre_reexibicao_parcial = prp;

      bloco.push(ORDEM_COLUNAS.map((col) => valores[col] ?? null));
      paresDoLote.push([String(linha.linha), String(valores.id)]);
      criados++;
    }

    if (bloco.length) {
      // O mapa do lote vai ANTES dos conexos dele (1.4.33). Até a 1.4.32 vinha
      // depois: uma queda entre os dois deixava até 20 mil conexos que o
      // desfazer não reconhecia como da carga — e por isso recusava desfazer.
      await gravarMapa(importId, "conexoNovo", paresDoLote);
      await bulkInsertRows("conexos", COLS_CONEXO, bloco);
    }
    await aoProgredir?.(Math.min(inicio + LOTE, alvos.length), alvos.length);
  }

  // Toda linha-alvo ou virou conexo ou foi recusada com motivo. Se a conta não
  // fecha, a carga termina em ERRO (com o desfazer disponível pelo mapa), nunca
  // num "sucesso" que perdeu linhas em silêncio — como até a 1.1.12.
  if (criados + ignorados !== alvos.length) {
    throw new Error(
      `A inclusão processou ${(criados + ignorados).toLocaleString("pt-BR")} de ` +
        `${alvos.length.toLocaleString("pt-BR")} linhas. A carga foi interrompida para não ` +
        `ficar incompleta sem aviso; desfaça-a pela Auditoria e importe de novo.`,
    );
  }

  for (const [campo, preenchidas] of calculadasPreenchidas) {
    pendencias.push([
      importId,
      preenchidas.primeira,
      null,
      campo,
      `"${campo}" ${CAMPOS_RECUSADOS[campo]}. O valor da planilha foi ignorado em ` +
        `${preenchidas.n.toLocaleString("pt-BR")} linha(s), a partir desta.`,
    ]);
  }
  if (pendencias.length) {
    for (let i = 0; i < pendencias.length; i += 20_000) {
      await bulkInsertRows(
        "conexos_import_pendencias",
        [
          { name: "import_id", type: "nvarchar", nullable: false },
          { name: "linha", type: "int", nullable: false },
          { name: "coluna", type: "int" },
          { name: "campo", type: "nvarchar" },
          { name: "mensagem", type: "nvarchar", nullable: false },
        ],
        pendencias.slice(i, i + 20_000),
      );
    }
  }

  // Depois de gravar, e só depois: a sequence tem de ficar à frente de todo id
  // que a planilha trouxe, senão a próxima inclusão automática caminha para
  // cima de um id já ocupado. Ver `garantirSequenceAdiante`.
  const sequenceEm = await garantirSequenceAdiante(maiorInformado);
  if (sequenceEm) {
    informar("importacao.sequence_empurrada", { para: sequenceEm });
  }

  await execute(
    `update l set l.r_conexo_id = m.valor
       from conexos_import_linhas l
       join conexos_import_mapa m on m.import_id = l.import_id and m.tipo = 'conexoNovo'
        and m.chave = cast(l.linha as nvarchar(350))
      where l.import_id = @p0`,
    [importId],
  );

  return { criados, ignorados, problemas: pendencias.length };
}
