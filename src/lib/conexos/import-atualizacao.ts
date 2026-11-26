/**
 * Etapa de ATUALIZAÇÃO da importação: linhas com ID de conexo preenchido.
 *
 * ⚠️ É a única etapa que ALTERA dado existente. As demais só criam, e criar
 * errado se desfaz apagando o que foi criado; sobrescrever, não. Por isso o
 * valor ANTERIOR de cada campo é lido e gravado em `conexos_import_alteracoes`
 * antes do UPDATE — é dali que `importar-planilha.ts --desfazer` restaura.
 *
 * ROTEAMENTO (portado de `applyEdit` + `applyImportedCell` de _app.conexos.tsx).
 * Cada coluna da planilha pertence a uma entidade, e o ALVO vem sempre do conexo
 * COMO ESTÁ NO BANCO antes de a linha ser aplicada — igual ao `raw` da tela, que
 * `applyEdit` lia mas nunca mutava:
 *
 *   conexo ......... o próprio conexo
 *   produto ........ conexo.produto_id
 *   contrato SA .... conexo.contrato_id
 *   contrato venda . licenciamentos[conexo.licenciamento_id].contrato_id
 *   licenciamento .. conexo.licenciamento_id
 *   reexibição ..... conexo.reexibicao_id
 *   pessoa ......... conexo.pessoa_id
 *   função ......... conexo.funcao_id (considerarFuncao altera o CADASTRO)
 *
 * ⚠️ Três colunas mudam cadastro COMPARTILHADO, não só a linha da planilha:
 * `produto` renomeia o produto, `participante` renomeia a pessoa e
 * `considerarFuncao` reclassifica a função para TODOS os conexos que a usam.
 * Era o que a tela fazia; o resultado agora conta essas alterações por entidade
 * para que apareçam no relatório em vez de passarem despercebidas.
 *
 * Nada é aplicado em silêncio: célula cujo alvo não existe (conexo sem
 * licenciamento, sem reexibição…), número/data inválidos ou lookup sem
 * correspondência viram PENDÊNCIA com o motivo.
 */
import { bulkInsertRows, query, queryConjuntos, execute } from "@/db/client";
import { identificadorSql } from "@/db/identificador";
import type { BulkColumn } from "@/db/client";
import { decimalDaPlanilha, fracaoDePercentual, parseNumberBR, parseDateISO } from "./import";
import { casasDoCampo } from "@/lib/decimal";
import { atribuirDecimal, COLUNAS_DECIMAL, lerDecimal, paramDecimal } from "@/lib/decimal-sql";
import { mapConsiderar } from "./import-apply";
import { customFieldsPatchDeCelulas, tiposDeColunasDeUsuario } from "./import-conexos";
import { mesmoValorImportado } from "./import-mesmo-valor";
import { COLS_TROCA } from "./troca-participante-entradas";
import { sqlParticipantePJ } from "./import-xlsx";
import { executorDireto, registrarVarias, type Registro } from "@/lib/historico/registrar";
import type { CadastroHistorico } from "@/lib/historico/cadastros";
import type { Fotografia } from "@/lib/historico/diferencas";
import { autorDaCarga, ORIGEM_IMPORTACAO, type AutorCarga } from "./import-historico";

type Alvo =
  | "conexo"
  | "produto"
  | "contratoSa"
  | "contratoVenda"
  | "licenciamento"
  | "reexibicao"
  | "pessoa"
  | "funcao";

/** Alvo declarado em CAMPOS. "contrato" é resolvido por linha. */
type AlvoDeclarado = Alvo | "contrato";

interface Destino {
  tabela: string;
  /** `licenciamentos` e `reexibicoes` não têm carimbo de atualização. */
  temAtualizadoEm: boolean;
  rotulo: string;
}

const DESTINOS: Record<Alvo, Destino> = {
  conexo: { tabela: "conexos", temAtualizadoEm: false, rotulo: "conexo" },
  produto: { tabela: "produtos", temAtualizadoEm: true, rotulo: "produto" },
  contratoSa: {
    tabela: "contratos",
    temAtualizadoEm: true,
    rotulo: "contrato de serviços artísticos",
  },
  contratoVenda: { tabela: "contratos", temAtualizadoEm: true, rotulo: "contrato de venda" },
  licenciamento: { tabela: "licenciamentos", temAtualizadoEm: false, rotulo: "licenciamento" },
  reexibicao: { tabela: "reexibicoes", temAtualizadoEm: false, rotulo: "reexibição" },
  pessoa: { tabela: "pessoas", temAtualizadoEm: true, rotulo: "pessoa" },
  funcao: { tabela: "funcoes", temAtualizadoEm: true, rotulo: "cadastro de funções" },
};

/** As tabelas que a atualização (e o desfazer dela) pode tocar — a lista branca do SQL. */
const TABELAS_ATUALIZAVEIS = Object.values(DESTINOS).map((destino) => destino.tabela);

interface Campo {
  alvo: AlvoDeclarado;
  coluna: string;
  tipo: "texto" | "numero" | "data" | "lookup";
  /** Mapa de lookup já resolvido pela etapa `aplicarLookups` (só tipo "lookup"). */
  mapa?: string;
  /** Vem da planilha como % e é gravada como fração (÷ 100). */
  fracao?: boolean;
}

/**
 * Coluna da planilha → entidade + coluna física + conversão.
 *
 * As conversões espelham `applyImportedCell`: NUMBER_IMPORT_COLS vira `numero`,
 * DATE_IMPORT_COLS vira `data` e as colunas de lista viram `lookup` (a planilha
 * traz o NOME; o id sai do mapa que `aplicarLookups` gravou).
 */
export const CAMPOS: Record<string, Campo> = {
  // ── CONEXO ────────────────────────────────────────────────────────────────
  papel: { alvo: "conexo", coluna: "papel", tipo: "texto" },
  dataBaseAtualizacao: { alvo: "conexo", coluna: "data_base_atualizacao", tipo: "data" },
  aplicacaoInicio: { alvo: "conexo", coluna: "aplicacao_inicio", tipo: "data" },
  aplicacaoTermino: { alvo: "conexo", coluna: "aplicacao_termino", tipo: "data" },
  totalMediaAplicacaoPeriodo: {
    alvo: "conexo",
    coluna: "total_media_aplicacao_periodo",
    tipo: "numero",
  },
  mediaUltimas12: { alvo: "conexo", coluna: "media_ultimas_12", tipo: "numero" },
  valorRetribuicaoMensal: { alvo: "conexo", coluna: "valor_retribuicao_mensal", tipo: "numero" },
  // Variação vem da planilha como PERCENTUAL (2,32 = 2,32%) desde a 1.1.12, a
  // mesma convenção da inclusão (`import-xlsx.ts`), da exportação e da grade;
  // o banco guarda a fração. Da 1.1.5 à 1.1.11 a planilha trazia a fração.
  variacao: { alvo: "conexo", coluna: "variacao", tipo: "numero", fracao: true },
  // Do CONEXO desde a 1.3.0 (migração 036): eram do produto, do contrato de
  // venda e da reexibição, e a linha mudava o valor de todos os conexos do
  // cadastro. Agora muda só a sua.
  totalPagoElenco: { alvo: "conexo", coluna: "total_pago_aplicacao_elenco", tipo: "numero" },
  // A Venda bruta, desde a 1.4.6 (migração 040). Era do contrato de venda, e
  // conexo sem contrato (reexibição) a perdia.
  contratoVendaVendaBruta: { alvo: "conexo", coluna: "venda_bruta", tipo: "numero" },
  contratoVendaTaxaConversao: { alvo: "conexo", coluna: "taxa_conversao", tipo: "numero" },
  contratoVendaDeducoes: { alvo: "conexo", coluna: "deducoes", tipo: "numero" },
  capitulosReexibidos: { alvo: "conexo", coluna: "capitulos_reexibidos", tipo: "numero" },
  funcao: { alvo: "conexo", coluna: "funcao_id", tipo: "lookup", mapa: "funcao" },
  origemDespesa: {
    alvo: "conexo",
    coluna: "origem_despesa_id",
    tipo: "lookup",
    mapa: "origemDespesa",
  },
  situacao: { alvo: "conexo", coluna: "situacao_pagamento_id", tipo: "lookup", mapa: "situacao" },
  tipoSolicitacao: {
    alvo: "conexo",
    coluna: "tipo_solicitacao_id",
    tipo: "lookup",
    mapa: "tipoSolicitacao",
  },
  territorioExibicao: {
    alvo: "conexo",
    coluna: "territorio_exibicao_id",
    tipo: "lookup",
    mapa: "territorio",
  },

  // ── PRODUTO ───────────────────────────────────────────────────────────────
  produto: { alvo: "produto", coluna: "titulo", tipo: "texto" },
  numeroCapitulos: { alvo: "produto", coluna: "numero_capitulos", tipo: "numero" },
  dataInicioGravacao: { alvo: "produto", coluna: "data_inicio_gravacao", tipo: "data" },
  dataFimGravacao: { alvo: "produto", coluna: "data_fim_gravacao", tipo: "data" },
  dataInicioExibicao: { alvo: "produto", coluna: "data_inicio_exibicao", tipo: "data" },
  dataFimExibicao: { alvo: "produto", coluna: "data_fim_exibicao", tipo: "data" },
  tipoObra: { alvo: "produto", coluna: "tipo_obra_id", tipo: "lookup", mapa: "tipoObra" },

  // ── CONTRATO DE SERVIÇOS ARTÍSTICOS ───────────────────────────────────────
  numeroContrato: { alvo: "contratoSa", coluna: "numero_contrato", tipo: "texto" },
  numeroContratoSUse: { alvo: "contratoSa", coluna: "numero_contrato_suse", tipo: "texto" },
  contratoSaInicioVigencia: { alvo: "contratoSa", coluna: "inicio_vigencia", tipo: "data" },
  contratoSaTerminoVigencia: { alvo: "contratoSa", coluna: "termino_vigencia", tipo: "data" },
  // Data de assinatura é do CONTRATO: grava no de venda quando existe, senão no
  // de SA — mesma precedência com que a coluna é lida. Ver `moeda`, logo abaixo.
  dataAssinatura: { alvo: "contrato", coluna: "data_assinatura", tipo: "data" },
  contratoSaIndice: {
    alvo: "contratoSa",
    coluna: "indice_reajuste_id",
    tipo: "lookup",
    mapa: "indice",
  },
  contratoSaPais: { alvo: "contratoSa", coluna: "pais_origem_id", tipo: "lookup", mapa: "pais" },
  contratoSaObservacoes: { alvo: "contratoSa", coluna: "observacoes", tipo: "texto" },

  // ── CONTRATO DE VENDA ─────────────────────────────────────────────────────
  contratoVendaInstrumento: {
    alvo: "contratoVenda",
    coluna: "instrumento_licenciamento",
    tipo: "texto",
  },
  contratoVendaNumeroSUse: {
    alvo: "contratoVenda",
    coluna: "numero_contrato_suse_licenciamento",
    tipo: "texto",
  },
  contratoVendaInicioVigencia: { alvo: "contratoVenda", coluna: "inicio_vigencia", tipo: "data" },
  contratoVendaTerminoVigencia: { alvo: "contratoVenda", coluna: "termino_vigencia", tipo: "data" },
  // Moeda é do CONTRATO: grava no de venda quando existe, senão no de SA —
  // mesma precedência com que a coluna é lida.
  moeda: { alvo: "contrato", coluna: "moeda_id", tipo: "lookup", mapa: "moeda" },
  contratoVendaPais: {
    alvo: "contratoVenda",
    coluna: "pais_origem_id",
    tipo: "lookup",
    mapa: "pais",
  },
  contratoVendaObservacoes: { alvo: "contratoVenda", coluna: "observacoes", tipo: "texto" },

  // ── Do próprio conexo desde a 1.4.13 (migração 045) ───────────────────────
  // Gravavam no licenciamento ou na reexibição: uma linha da planilha alterava
  // todos os conexos dele.
  ordem: { alvo: "conexo", coluna: "ordem", tipo: "texto" },
  dataBase: { alvo: "conexo", coluna: "data_base", tipo: "data" },
  observacoes: { alvo: "conexo", coluna: "observacoes", tipo: "texto" },
  orcamento: { alvo: "conexo", coluna: "orcamento_id", tipo: "lookup", mapa: "orcamento" },

  // ── REEXIBIÇÃO (sem par do lado da venda) ─────────────────────────────────
  dataReexibicao: { alvo: "reexibicao", coluna: "data", tipo: "data" },

  // ── PESSOA ────────────────────────────────────────────────────────────────
  // `participante` SAIU daqui na 1.3.0. Era `pessoas.nome`: a linha RENOMEAVA a
  // pessoa no cadastro, e a mudança valia para todos os conexos dela, em todas
  // as obras. Agora é a TROCA do participante deste conexo — ver
  // `trocaDoParticipante`, adiante. O alvo "pessoa" continua em `DESTINOS` para
  // o desfazer de cargas antigas.
};

/**
 * O financeiro do contrato NÃO cabe em campo→coluna: os valores gravados
 * dependem dos ATUAIS (o cadastro monta o objeto inteiro e reescreve todas as
 * colunas do bloco). Fica fora de `CAMPOS`.
 *
 * Taxa de conversão e Deduções saíram daqui na 1.3.0, e a Venda bruta (com o
 * valor bruto do contrato, que era ela em Real) na 1.4.6: são do conexo, em
 * `CAMPOS`.
 */
export const FIN_VENDA = {
  contratoVendaPercVendaParcial: "percVendaParcial",
} as const;

/**
 * Percentuais que viraram EXCEÇÃO DO CONEXO na 1.1.5 (ver PCT_*_EFETIVO em
 * columns-sql.ts). Antes a atualização os gravava no CONTRATO — e mudar o %
 * de uma linha mudava o de todos os conexos daquele contrato. Agora a linha
 * grava no próprio conexo; se o valor for igual ao do contrato, a exceção é
 * limpa e o conexo volta a seguir o contrato.
 */
export const PCT_DO_CONEXO = {
  contratoSaPercReexibicao: {
    coluna: "perc_sobre_reexibicao",
    contrato: "contratoSa",
    doContrato: "percReex",
  },
  contratoSaPercReexibicaoParcial: {
    coluna: "perc_sobre_reexibicao_parcial",
    contrato: "contratoSa",
    doContrato: "percReexParcial",
  },
  contratoVendaPercVenda: {
    coluna: "perc_sobre_venda",
    contrato: "contratoVenda",
    doContrato: "percVenda",
  },
} as const;

/** "Considerar função" não é campo do conexo: reclassifica o CADASTRO da função. */
const COL_CONSIDERAR = "considerarFuncao";

/**
 * "Participante" (1.3.0) não é campo de cadastro: troca a PESSOA do conexo. A
 * pessoa da linha já vem resolvida pela etapa de pessoas (`r_pessoa_id`, pelo
 * documento ou pelo nome — e criada, se não existia).
 *
 * Decisão do Rafael (25/10/2026):
 *   - conexo que já teve o participante trocado mantém o do sistema — a troca
 *     registrada vale, e a linha vira só um aviso;
 *   - conexo nunca trocado troca a pessoa só nele, com motivo "importação" e o
 *     nome do arquivo. O cadastro de ninguém muda.
 */
const COL_PARTICIPANTE = "participante";

/**
 * "Contratado e/ou favorecido" (1.4.13): as mesmas regras do Participante, acima.
 * Pessoa diferente troca só naquele conexo (`favorecido_pessoa_id`), com motivo
 * "importação". O contrato não muda.
 */
const COL_CONTRATADO = "contratada";

/** Estado financeiro corrente de um contrato (base do merge, como no cadastro). */
interface EstadoContrato {
  percVenda: number | null;
  percVendaParcial: number | null;
  percReex: number | null;
  percReexParcial: number | null;
}

const COLS_PENDENCIA: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "linha", type: "int", nullable: false },
  { name: "coluna", type: "int" },
  { name: "campo", type: "nvarchar" },
  { name: "mensagem", type: "nvarchar", nullable: false },
];

/** Rastro por CAMPO alterado — a base do desfazer. `id` é IDENTITY. */
const COLS_ALTERACAO: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "linha", type: "int", nullable: false },
  { name: "entidade", type: "nvarchar", nullable: false },
  { name: "tabela", type: "nvarchar", nullable: false },
  { name: "registro_id", type: "nvarchar", nullable: false },
  { name: "campo", type: "nvarchar", nullable: false },
  { name: "valor_anterior", type: "nvarcharmax" },
  { name: "valor_novo", type: "nvarcharmax" },
];

export interface ResultadoAtualizacao {
  /** Linhas com ID de conexo existente: as que a etapa leu e gravou. */
  linhas: number;
  /** Delas, as que mudaram ao menos um campo (1.2.2). */
  linhasAlteradas: number;
  camposAplicados: number;
  /** Célula cujo alvo não existe no conexo (sem licenciamento, sem reexibição…). */
  camposSemAlvo: number;
  /** Número/data que não converteram, ou lookup sem correspondência. */
  camposInvalidos: number;
  idsDesconhecidos: number;
  /** Campos aplicados por entidade — expõe o alcance de cada carga. */
  porEntidade: Record<string, number>;
  /** Registros de cadastro COMPARTILHADO alterados (produto/pessoa/função). */
  cadastrosCompartilhados: { produtos: number; pessoas: number; funcoes: number };
}

export async function aplicarAtualizacoes(
  importId: string,
  /** Chamado a cada lote com as linhas já vistas (1.1.13: andamento na tela). */
  aoProgredir?: (feitas: number) => Promise<void>,
): Promise<ResultadoAtualizacao> {
  const agora = new Date();
  /**
   * Carimbo ANTERIOR dos registros que a planilha trouxe sem nenhuma mudança
   * (1.2.2), por tabela: o UPDATE carimba `atualizado_em` de qualquer jeito, e
   * no fim da etapa estes voltam ao que eram. O carimbo é a VERSÃO que a grade
   * usa na gravação condicional (migração 014): carimbar sem mudar nada faria
   * quem está com a tela aberta esbarrar num conflito que não existe.
   */
  const carimboAntes = new Map<string, Map<string, { antes: string; depois: string }>>();
  /** Registros que mudaram nesta carga: nunca voltam o carimbo. */
  const mudaramDeVerdade = new Set<string>();

  const mapaDe = async (tipo: string) =>
    new Map(
      (
        await query<{ chave: string; valor: string }>(
          `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = @p1`,
          [importId, tipo],
        )
      ).map((linha) => [linha.chave, linha.valor] as const),
    );
  // Tipos das colunas de usuário: uma leitura por carga, para converter as
  // células `cf:` pelo tipo declarado (data vira ISO, número vira número).
  const tiposCf = await tiposDeColunasDeUsuario();
  const lookups: Record<string, Map<string, string>> = {};
  for (const nome of new Set(
    Object.values(CAMPOS)
      .map((campo) => campo.mapa)
      .filter((mapa): mapa is string => !!mapa),
  )) {
    lookups[nome] = await mapaDe(nome);
  }

  // ── Gravação em PACOTES (1.4.24) ─────────────────────────────────────────
  // Cada linha da planilha vira até oito UPDATEs, um por entidade tocada, e
  // cada um era uma ida ao banco: numa atualização de 168 mil linhas, quase um
  // milhão de idas, e o tempo era o da rede, não o do SQL Server (estimativa
  // de 2,5 a 3 horas). Os UPDATEs agora se acumulam e vão juntos, até 200 por
  // ida. Cada instrução é a MESMA de antes, na MESMA ordem — o que muda é só
  // quando ela viaja —, e o valor anterior continua saindo do próprio UPDATE
  // (`OUTPUT deleted`), agora marcado com a posição dela no pacote (`__i`).
  //
  // O pacote inteiro roda numa transação: se uma instrução falha, ou a
  // conexão cai no meio e o cliente repete o envio, nenhuma das anteriores
  // ficou gravada — o "valor anterior" do rastro nunca é o de uma gravação
  // repetida.
  const pacote: Array<{
    sql: string;
    aoVoltar: (antes: Record<string, unknown> | undefined) => void;
  }> = [];
  let paramsDoPacote: unknown[] = [];
  /** O T-SQL aceita 2.100 parâmetros por requisição; a folga é para a instrução que fecha o pacote. */
  const LIMITE_PARAMS = 1_500;
  const LIMITE_INSTRUCOES = 200;
  /** Linhas da planilha que mudaram alguma coisa. */
  const linhasQueMudaram = new Set<number>();
  const descarregar = async () => {
    if (!pacote.length) return;
    const conjuntos = await queryConjuntos<Record<string, unknown>>(
      `begin try
         begin transaction;
         ${pacote.map((item) => item.sql).join(";\n")};
         commit transaction;
       end try
       begin catch
         if @@trancount > 0 rollback transaction;
         throw;
       end catch`,
      paramsDoPacote,
    );
    const porPosicao = new Map<number, Record<string, unknown>>();
    for (const conjunto of conjuntos)
      for (const linha of conjunto) porPosicao.set(Number(linha.__i), linha);
    pacote.forEach((item, i) => item.aoVoltar(porPosicao.get(i)));
    pacote.length = 0;
    paramsDoPacote = [];
  };

  // ── Caches de leitura ─────────────────────────────────────────────────────
  // Durante a importação somos o único escritor, então o estado em cache
  // acompanha o que já gravamos: linhas seguintes que tocam o mesmo contrato
  // enxergam o valor novo, que é a semântica sequencial da tela.
  const estados = new Map<string, EstadoContrato>();
  const estadoContrato = async (cid: string): Promise<EstadoContrato | null> => {
    const emCache = estados.get(cid);
    if (emCache) return emCache;
    // A leitura enxerga o que já foi gravado: o pacote pendente vai antes.
    await descarregar();
    const [percentuais] = await query<{
      percentual_sobre_venda: number | null;
      percentual_sobre_venda_parcial: number | null;
      percentual_sobre_reexibicao: number | null;
      percentual_sobre_reexibicao_parcial: number | null;
    }>(
      `select percentual_sobre_venda, percentual_sobre_venda_parcial,
              percentual_sobre_reexibicao, percentual_sobre_reexibicao_parcial
         from contratos where id = @p0`,
      [cid],
    );
    if (!percentuais) return null;
    const est: EstadoContrato = {
      percVenda: percentuais.percentual_sobre_venda,
      percVendaParcial: percentuais.percentual_sobre_venda_parcial,
      percReex: percentuais.percentual_sobre_reexibicao,
      percReexParcial: percentuais.percentual_sobre_reexibicao_parcial,
    };
    estados.set(cid, est);
    return est;
  };

  // Quem fez e de que arquivo: vão para o histórico das trocas de participante.
  const [carga] = await query<{
    arquivo_nome: string | null;
    usuario: string | null;
    usuario_nome: string | null;
  }>(`select arquivo_nome, usuario, usuario_nome from conexos_import where id = @p0`, [importId]);
  const trocas: unknown[][] = [];

  const pendencias: unknown[][] = [];
  const alteracoes: unknown[][] = [];
  const porEntidade: Record<string, number> = {};
  const produtosTocados = new Set<string>();
  const pessoasTocadas = new Set<string>();
  const funcoesTocadas = new Set<string>();
  let linhas = 0;
  let linhasAlteradas = 0;
  let camposAplicados = 0;
  /** Campos de cadastro compartilhado já gravados nesta carga (vale a primeira linha). */
  const jaGravado = new Set<string>();
  let camposSemAlvo = 0;
  let camposInvalidos = 0;
  let idsDesconhecidos = 0;

  // As linhas de atualização são apuradas UMA vez, antes do laço (1.4.17), como
  // as da inclusão (`aplicarConexos`, 1.1.13). Até a 1.4.16 cada lote repetia
  // a consulta inteira com OFFSET, inclusive o "não é conexo criado por esta
  // carga" — que procura o ID no mapa pelo valor. Na carga de 167.912 linhas de
  // 10/11/2026, todas incluídas, a primeira dessas consultas passou de 300 s no
  // servidor do cliente. Agora o teste roda uma vez, com o índice da migração
  // 047, e os lotes vêm pela lista de linhas. A lista não muda durante o laço:
  // o mapa `conexoNovo` já está completo quando esta etapa começa.
  const alvos = (
    await query<{ linha: number }>(
      `select l.linha from conexos_import_linhas l
        where l.import_id = @p0 and l.conexo_id is not null
          -- Conexo CRIADO por esta mesma carga não é atualização.
          --
          -- O casamento é pelo ID criado (m.valor), não pela linha que o criou,
          -- e isso cobre dois casos:
          --   1. a própria linha da inclusão, que chega aqui com o conexo já
          --      gravado e passaria por "existe" — seria reaplicada sobre si
          --      mesma, gravando rastro em conexos_import_alteracoes e sujando
          --      o desfazer com um "valor anterior" que nunca existiu;
          --   2. outra linha repetindo o MESMO id. Ela já foi recusada na
          --      inclusão como duplicada, e o usuário viu a pendência; deixá-la
          --      virar atualização silenciosa contrariaria o que foi avisado.
          and not exists (
            select 1 from conexos_import_mapa m
             where m.import_id = l.import_id and m.tipo = 'conexoNovo'
               and m.valor = l.conexo_id)
        order by l.linha`,
      [importId],
    )
  ).map((linha) => linha.linha);

  const LOTE = 5_000;
  for (let offset = 0; offset < alvos.length; offset += LOTE) {
    const linhasLote = await query<{
      linha: number;
      conexo_id: string;
      celulas: string;
      existe: number;
      produto_id: string | null;
      contrato_id: string | null;
      pessoa_id: string | null;
      funcao_id: string | null;
      licenciamento_id: string | null;
      reexibicao_id: string | null;
      contrato_venda_id: string | null;
      origem: string | null;
      r_pessoa_id: string | null;
      r_empresa_id: string | null;
      contratado_id: string | null;
      participante_pj: number;
      r_pessoa_tipo: string | null;
      pessoa_nome: string | null;
    }>(
      // `contratado_id`: a pessoa que a grade mostra hoje, na precedência de
      // `PARTE_CAMPO` (columns-sql.ts): favorecido, venda, serviços artísticos.
      `select l.linha, l.conexo_id, l.celulas, l.r_pessoa_id, l.r_empresa_id,
              case when c.id is null then 0 else 1 end as existe,
              case when ${sqlParticipantePJ("l")} then 1 else 0 end as participante_pj,
              (select rp.tipo_cadastro from pessoas rp where rp.id = l.r_pessoa_id) as r_pessoa_tipo,
              (select pa.nome from pessoas pa where pa.id = c.pessoa_id) as pessoa_nome,
              c.produto_id, c.contrato_id, c.pessoa_id, c.funcao_id,
              c.licenciamento_id, c.reexibicao_id, c.origem,
              lic.contrato_id as contrato_venda_id,
              coalesce(c.favorecido_pessoa_id,
                (select top 1 cpv.pessoa_id from contrato_partes cpv
                   join pessoas pv on pv.id = cpv.pessoa_id
                  where cpv.contrato_id = lic.contrato_id and cpv.papel = 'CONTRATADA'
                  order by cpv.id),
                (select top 1 cps.pessoa_id from contrato_partes cps
                   join pessoas ps on ps.id = cps.pessoa_id
                  where cps.contrato_id = c.contrato_id and cps.papel = 'CONTRATADA'
                  order by cps.id)) as contratado_id
         from conexos_import_linhas l
         left join conexos c on c.id = l.conexo_id
         left join licenciamentos lic on lic.id = c.licenciamento_id
        where l.import_id = @p0
          and l.linha in (select cast(value as int) from openjson(@p1))
        order by l.linha`,
      [importId, JSON.stringify(alvos.slice(offset, offset + LOTE))],
    );
    if (!linhasLote.length) break;
    await aoProgredir?.(offset + linhasLote.length);

    // A troca mais recente de cada conexo do lote que já teve o participante
    // trocado — é o que decide entre trocar e só avisar.
    const trocasAnteriores = await query<{
      conexo_id: string;
      alvo: string;
      quando: string;
      motivo: string;
      nome: string | null;
    }>(
      `select t.conexo_id, t.alvo, convert(varchar(10), t.criado_em, 103) as quando, t.motivo, pn.nome
         from (select conexo_id, alvo, max(id) as id from conexos_trocas_participante
                where conexo_id in (select value from openjson(@p0)) group by conexo_id, alvo) u
         join conexos_trocas_participante t on t.id = u.id
         left join pessoas pn on pn.id = t.pessoa_nova_id`,
      [JSON.stringify(linhasLote.map((linha) => linha.conexo_id))],
    );
    const jaTrocados = new Map(
      trocasAnteriores
        .filter((troca) => troca.alvo === "PARTICIPANTE")
        .map((troca) => [troca.conexo_id, troca] as const),
    );
    const contratadoJaTrocado = new Map(
      trocasAnteriores
        .filter((troca) => troca.alvo === "CONTRATADO")
        .map((troca) => [troca.conexo_id, troca] as const),
    );

    for (const linha of linhasLote) {
      if (!linha.existe) {
        // Chegar aqui ficou raro: id inexistente normalmente vira INCLUSÃO com
        // aquele id. Sobra quem não pôde ser criado — linha sem produto
        // resolvido, sem origem decidível ou com id recusado —, e nesses casos
        // o motivo real já está registrado como pendência pela fase anterior.
        idsDesconhecidos++;
        pendencias.push([
          importId,
          linha.linha,
          null,
          "id",
          `Conexo "${linha.conexo_id}" não existe e não pôde ser criado. ` +
            `Confira as outras pendências desta linha.`,
        ]);
        continue;
      }
      linhas++;
      const celulas = JSON.parse(linha.celulas) as Record<string, string>;

      const idDoAlvo: Record<Alvo, string | null> = {
        conexo: linha.conexo_id,
        produto: linha.produto_id,
        contratoSa: linha.contrato_id,
        contratoVenda: linha.contrato_venda_id,
        licenciamento: linha.licenciamento_id,
        reexibicao: linha.reexibicao_id,
        pessoa: linha.pessoa_id,
        funcao: linha.funcao_id,
      };

      const pendencia = (campo: string, mensagem: string) =>
        pendencias.push([importId, linha.linha, null, campo, mensagem]);
      const semAlvo = (campo: string, alvo: Alvo) => {
        camposSemAlvo++;
        pendencia(
          campo,
          `Conexo sem ${DESTINOS[alvo].rotulo} vinculado — valor ignorado.`.slice(0, 400),
        );
      };

      /** Colunas a gravar nesta linha, agrupadas por entidade de destino. */
      const porAlvo = new Map<Alvo, Array<[string, unknown]>>();
      const gravar = (alvo: Alvo, coluna: string, valor: unknown) => {
        const lista = porAlvo.get(alvo);
        if (lista) lista.push([coluna, valor]);
        else porAlvo.set(alvo, [[coluna, valor]]);
      };

      // ── Colunas de USUÁRIO (cf:) ──────────────────────────────────────────
      // Viram UMA escrita no JSON `conexos.custom_fields`, chave a chave, via
      // JSON_MODIFY — ver o caso especial na montagem do UPDATE, adiante. O
      // helper já ignora célula vazia (mesma regra dos campos simples) e
      // valida o nome técnico, que vira caminho JSON literal.
      const cf = customFieldsPatchDeCelulas(celulas, tiposCf);
      for (const problema of cf.problemas) {
        camposInvalidos++;
        pendencia(problema.campo, problema.mensagem.slice(0, 400));
      }
      if (cf.patch) gravar("conexo", "custom_fields", cf.patch);

      // ── Campos simples (campo → coluna) ───────────────────────────────────
      for (const [coluna, bruto] of Object.entries(celulas)) {
        if (coluna === "id") continue;
        const texto = (bruto ?? "").trim();
        // Célula vazia NUNCA sobrescreve — mesma regra da tela.
        if (!texto) continue;
        // Financeiro e "Considerar função" têm tratamento próprio, adiante.
        if (coluna in PCT_DO_CONEXO || coluna in FIN_VENDA || coluna === COL_CONSIDERAR) continue;

        const campo = CAMPOS[coluna];
        if (!campo) continue; // coluna calculada/desconhecida: ignorada, como na tela

        const alvo: Alvo =
          campo.alvo === "contrato"
            ? // A data de assinatura é do contrato de serviços artísticos
              // quando o conexo tem um (1.1.6); a moeda segue a venda.
              coluna === "dataAssinatura"
              ? idDoAlvo.contratoSa
                ? "contratoSa"
                : "contratoVenda"
              : idDoAlvo.contratoVenda
                ? "contratoVenda"
                : "contratoSa"
            : campo.alvo;

        if (!idDoAlvo[alvo]) {
          semAlvo(coluna, alvo);
          continue;
        }

        if (campo.tipo === "lookup") {
          const id = lookups[campo.mapa!]?.get(texto.toLowerCase());
          if (!id) {
            camposInvalidos++;
            pendencia(coluna, `Sem correspondência no cadastro: "${texto}".`.slice(0, 400));
            continue;
          }
          gravar(alvo, campo.coluna, id);
        } else if (campo.tipo === "numero") {
          // O TEXTO exato vai para o banco (DECIMAL(28,10), migração 019; a
          // Taxa de Conversão em DECIMAL(34,16), migração 043); o `number`
          // perderia a partir do 16º dígito.
          const decimal = decimalDaPlanilha(texto, casasDoCampo(campo.coluna));
          if (decimal === null) {
            camposInvalidos++;
            pendencia(coluna, `Valor não numérico: "${texto}".`.slice(0, 400));
            continue;
          }
          const valor = campo.fracao ? fracaoDePercentual(decimal) : decimal;
          gravar(alvo, campo.coluna, COLUNAS_DECIMAL.has(campo.coluna) ? valor : Number(valor));
        } else if (campo.tipo === "data") {
          const iso = parseDateISO(texto);
          if (!iso) {
            camposInvalidos++;
            pendencia(coluna, `Data inválida: "${texto}".`.slice(0, 400));
            continue;
          }
          gravar(alvo, campo.coluna, iso);
        } else {
          gravar(alvo, campo.coluna, texto);
        }
      }

      // ── Financeiro do contrato ────────────────────────────────────────────
      // Lê os cinco/dois percentuais da linha e, se algum veio preenchido,
      // reescreve o BLOCO inteiro a partir do estado atual do contrato — que é
      // o que `patchFinVenda`/`patchFinServicos` faziam ao remontar o objeto
      // aninhado antes de mandar o cadastro gravar.
      const numeroDaCelula = (coluna: string): number | undefined => {
        const texto = (celulas[coluna] ?? "").trim();
        if (!texto) return undefined;
        const numero = parseNumberBR(texto);
        if (!Number.isFinite(numero)) {
          camposInvalidos++;
          pendencia(coluna, `Valor não numérico: "${texto}".`.slice(0, 400));
          return undefined;
        }
        return numero;
      };

      /** Texto exato de cada campo financeiro que a planilha trouxe. */
      const exato: Record<string, string | number> = {};

      // Percentuais: exceção do CONEXO sobre o do contrato (PCT_DO_CONEXO).
      for (const [coluna, def] of Object.entries(PCT_DO_CONEXO)) {
        const texto = (celulas[coluna] ?? "").trim();
        if (!texto) continue;
        const decimal = decimalDaPlanilha(texto);
        if (decimal === null) {
          camposInvalidos++;
          pendencia(coluna, `Valor não numérico: "${texto}".`.slice(0, 400));
          continue;
        }
        const idContrato = idDoAlvo[def.contrato];
        const est = idContrato ? await estadoContrato(idContrato) : null;
        const doContrato = est?.[def.doContrato];
        gravar(
          "conexo",
          def.coluna,
          doContrato != null && doContrato === Number(decimal) ? null : decimal,
        );
      }

      // Venda: o % parcial reescreve o bloco financeiro do contrato.
      const editVenda: Partial<Record<(typeof FIN_VENDA)[keyof typeof FIN_VENDA], number>> = {};
      let temEditVenda = false;
      for (const [coluna, chave] of Object.entries(FIN_VENDA)) {
        if (!(celulas[coluna] ?? "").trim()) continue;
        if (!idDoAlvo.contratoVenda) {
          semAlvo(coluna, "contratoVenda");
          continue;
        }
        const numero = numeroDaCelula(coluna);
        if (numero === undefined) continue;
        editVenda[chave] = numero;
        exato[chave] = decimalDaPlanilha(celulas[coluna] ?? "") ?? numero;
        temEditVenda = true;
      }
      if (temEditVenda && idDoAlvo.contratoVenda) {
        const est = await estadoContrato(idDoAlvo.contratoVenda);
        if (est) {
          // Sem % sobre venda o contrato não tem financeiro de venda, e o
          // bloco parte de zeros (até a 1.4.5 a guia era a venda bruta).
          const tinha = est.percVenda != null;
          // O % sobre venda NÃO é mais editado aqui (virou exceção do conexo):
          // o contrato segue com o dele.
          const percVenda = tinha ? (est.percVenda ?? 0) : 0;
          const percVendaParcial =
            editVenda.percVendaParcial ?? (tinha ? est.percVendaParcial : null);

          // O que a planilha trouxe vai EXATO (texto); o que veio do estado
          // atual vai como número e a guarda de `atribuirDecimal` mantém o
          // valor gravado.
          gravar("contratoVenda", "percentual_sobre_venda", percVenda);
          gravar(
            "contratoVenda",
            "percentual_sobre_venda_parcial",
            exato.percVendaParcial ?? percVendaParcial ?? null,
          );

          est.percVenda = percVenda;
          est.percVendaParcial = percVendaParcial ?? null;
        }
      }

      // ── "Considerar função" ───────────────────────────────────────────────
      // Atributo da própria FUNÇÃO: reclassifica o cadastro e reflete em todos
      // os conexos daquela função. Vale a função ORIGINAL do conexo, mesmo que
      // a linha também troque a função — `applyEdit` lia `raw.funcaoId`, que
      // não era mutado pela edição.
      const textoConsiderar = (celulas[COL_CONSIDERAR] ?? "").trim();
      if (textoConsiderar) {
        if (!idDoAlvo.funcao) {
          semAlvo(COL_CONSIDERAR, "funcao");
        } else {
          const valor = mapConsiderar(textoConsiderar);
          if (!valor) {
            camposInvalidos++;
            pendencia(
              COL_CONSIDERAR,
              `Classificação de função não reconhecida: "${textoConsiderar}".`.slice(0, 400),
            );
          } else {
            gravar("funcao", "extra", JSON.stringify({ considerar: valor }));
          }
        }
      }

      // ── "Participante": troca da pessoa do conexo (1.3.0) ────────────────
      // Ver `COL_PARTICIPANTE`. Sem pessoa resolvida (célula vazia) ou com a
      // mesma pessoa de hoje, não há o que fazer.
      //
      // Participante é sempre pessoa física (1.4.16), como na troca pela tela
      // (`trocarParticipante`): a planilha que descreve o participante como PJ,
      // ou cuja pessoa já está cadastrada como PJ, não troca — vira aviso.
      const participantePJ =
        !!linha.participante_pj || (linha.r_pessoa_tipo ?? "").startsWith("PJ_");
      const textoParticipante = (celulas[COL_PARTICIPANTE] ?? "").trim();
      // A linha PJ não tem pessoa resolvida (a etapa de pessoas a deixa de
      // fora); se ela repete o nome do participante de hoje, não pede troca.
      const mesmoNome =
        textoParticipante.toLowerCase() === (linha.pessoa_nome ?? "").trim().toLowerCase();
      const trocaPedida =
        !!textoParticipante &&
        (linha.participante_pj
          ? !mesmoNome
          : !!linha.r_pessoa_id && linha.r_pessoa_id !== linha.pessoa_id);
      const trocaDoParticipante =
        trocaPedida && !participantePJ && linha.r_pessoa_id ? linha.r_pessoa_id : null;
      if (trocaPedida && participantePJ) {
        pendencia(
          COL_PARTICIPANTE,
          (
            `Participante não trocado: "${textoParticipante}" está como pessoa jurídica, e ` +
            `participante é sempre pessoa física. Os outros campos da linha foram atualizados.`
          ).slice(0, 400),
        );
      }
      if (trocaDoParticipante) {
        const anterior = jaTrocados.get(linha.conexo_id);
        if (anterior) {
          pendencia(
            COL_PARTICIPANTE,
            `Participante mantido: este conexo teve o participante trocado em ${anterior.quando} ` +
              `para ${anterior.nome ?? "outra pessoa"}, e a troca registrada vale. ` +
              `A planilha traz "${(celulas[COL_PARTICIPANTE] ?? "").trim()}".`.slice(0, 400),
          );
        } else {
          gravar("conexo", "pessoa_id", trocaDoParticipante);
          trocas.push([
            linha.conexo_id,
            linha.pessoa_id,
            trocaDoParticipante,
            "IMPORTACAO",
            (carga?.arquivo_nome ?? "").slice(0, 500) || null,
            "IMPORTACAO",
            null,
            importId,
            carga?.usuario ?? "importacao",
            carga?.usuario_nome ?? null,
            "PARTICIPANTE",
          ]);
        }
      }

      // ── "Contratado e/ou favorecido": troca só neste conexo (1.4.13) ─────
      // Ver `COL_CONTRATADO`. Sem pessoa resolvida ou com a mesma de hoje, nada.
      const trocaDoContratado =
        (celulas[COL_CONTRATADO] ?? "").trim() &&
        linha.r_empresa_id &&
        linha.r_empresa_id !== linha.contratado_id
          ? linha.r_empresa_id
          : null;
      if (trocaDoContratado) {
        const anterior = contratadoJaTrocado.get(linha.conexo_id);
        if (anterior) {
          pendencia(
            COL_CONTRATADO,
            `Contratado mantido: este conexo teve o contratado trocado em ${anterior.quando} ` +
              `para ${anterior.nome ?? "outra pessoa"}, e a troca registrada vale. ` +
              `A planilha traz "${(celulas[COL_CONTRATADO] ?? "").trim()}".`.slice(0, 400),
          );
        } else {
          gravar("conexo", "favorecido_pessoa_id", trocaDoContratado);
          trocas.push([
            linha.conexo_id,
            linha.contratado_id,
            trocaDoContratado,
            "IMPORTACAO",
            (carga?.arquivo_nome ?? "").slice(0, 500) || null,
            "IMPORTACAO",
            null,
            importId,
            carga?.usuario ?? "importacao",
            carga?.usuario_nome ?? null,
            "CONTRATADO",
          ]);
        }
      }

      // ── Gravação: um UPDATE por entidade tocada nesta linha ───────────────
      for (const [alvo, todos] of porAlvo) {
        const alvoId = idDoAlvo[alvo]!;
        // Cadastro COMPARTILHADO (produto, contrato, pessoa…): vale a PRIMEIRA
        // linha da planilha que grava o campo, como na inclusão
        // (`aplicarContratos`, `aplicarProdutos`). Antes cada linha regravava
        // e ficava a ÚLTIMA — 596 linhas trocando o número de capítulos do
        // mesmo produto, e o resultado dependia da ordem da planilha, ao
        // contrário da inclusão. A conferência já avisou das divergências.
        const sets =
          alvo === "conexo"
            ? todos
            : todos.filter(([coluna]) => {
                const chave = `${alvo} ${alvoId} ${coluna}`;
                if (jaGravado.has(chave)) return false;
                jaGravado.add(chave);
                return true;
              });
        if (!sets.length) continue;
        const destino = DESTINOS[alvo];

        // Os parâmetros entram no pacote; `pId` é o do `where id =`.
        const params = paramsDoPacote;
        const pId = params.length;
        params.push(alvoId);
        const posicao = pacote.length;
        const linhaDaPlanilha = linha.linha;
        const atribuicoes = sets.map(([coluna, valor]) => {
          // Colunas de usuário: o valor é um PATCH {nomeTecnico: texto} e a
          // escrita é uma cadeia de JSON_MODIFY sobre o JSON atual — mesclar no
          // banco dispensa ler o valor antes e não apaga as chaves que a
          // planilha não trouxe. Os nomes vêm validados por
          // `customFieldsPatchDeCelulas` (só [a-z0-9_]), o que os torna seguros
          // como caminho JSON literal; os VALORES vão por parâmetro.
          if (coluna === "custom_fields") {
            let expr = `coalesce(custom_fields, '{}')`;
            for (const [nome, texto] of Object.entries(valor as Record<string, string>)) {
              params.push(texto);
              expr = `json_modify(${expr}, '$.${nome}', @p${params.length - 1})`;
            }
            return `custom_fields = ${expr}`;
          }
          if (COLUNAS_DECIMAL.has(coluna)) {
            params.push(paramDecimal(valor, coluna));
            return atribuirDecimal(coluna, `@p${params.length - 1}`, valor);
          }
          params.push(valor);
          return `${identificadorSql(coluna)} = @p${params.length - 1}`;
        });
        if (destino.temAtualizadoEm) {
          params.push(agora);
          atribuicoes.push(`atualizado_em = @p${params.length - 1}`);
        }

        // O estado ANTERIOR sai do PRÓPRIO UPDATE, por `OUTPUT deleted.*`, em
        // vez de um SELECT antes: o custo desta etapa é dominado por ida-e-volta
        // ao banco, e assim são metade delas (medido em 2.000 linhas × 5
        // entidades: 212s → 117s). De quebra, ler o valor antigo e gravar o novo
        // viram uma operação só, sem janela entre as duas.
        const instrucao = `update ${identificadorSql(destino.tabela, TABELAS_ATUALIZAVEIS)} set ${atribuicoes.join(", ")}
              output ${posicao} as __i, ${sets
                .map(([coluna]) =>
                  // DECIMAL sai como TEXTO: é o valor que o desfazer devolve, e
                  // como `number` ele voltaria arredondado no 16º dígito.
                  COLUNAS_DECIMAL.has(coluna)
                    ? `${lerDecimal(`deleted.${coluna}`)} as ${coluna}`
                    : `deleted.${coluna}`,
                )
                .join(", ")}${
                // Texto, e não `Date`: o JavaScript guarda só milissegundos, e
                // devolver o carimbo truncado já mudaria a versão do registro.
                destino.temAtualizadoEm
                  ? `, cast(deleted.atualizado_em as varchar(40)) as __carimbo_antes` +
                    `, cast(inserted.atualizado_em as varchar(40)) as __carimbo_depois`
                  : ""
              }
            where id = @p${pId}`;
        pacote.push({
          sql: instrucao,
          aoVoltar: (antes) => {
            // Um registro de rastro por campo QUE MUDOU (1.2.2), com o valor em
            // JSON para número/texto/nulo voltarem intactos no desfazer. O campo
            // que a planilha trouxe igual ao do banco fica fora do rastro e da
            // contagem: era ruído na Auditoria ("30000.0000000000 → 30000").
            let mudaram = 0;
            for (const [coluna, valorNovo] of sets) {
              if (
                mesmoValorImportado(coluna, antes?.[coluna], valorNovo, COLUNAS_DECIMAL.has(coluna))
              )
                continue;
              mudaram++;
              alteracoes.push([
                importId,
                linha.linha,
                alvo,
                destino.tabela,
                alvoId,
                coluna,
                JSON.stringify(antes?.[coluna] ?? null),
                JSON.stringify(valorNovo ?? null),
              ]);
            }

            const chave = `${destino.tabela} ${alvoId}`;
            if (!mudaram) {
              if (destino.temAtualizadoEm && !mudaramDeVerdade.has(chave)) {
                const porTabela =
                  carimboAntes.get(destino.tabela) ??
                  new Map<string, { antes: string; depois: string }>();
                carimboAntes.set(destino.tabela, porTabela);
                // Só o PRIMEIRO: um segundo UPDATE do mesmo registro já leria o
                // carimbo desta carga.
                if (!porTabela.has(alvoId) && antes?.__carimbo_antes != null)
                  porTabela.set(alvoId, {
                    antes: String(antes.__carimbo_antes),
                    depois: String(antes.__carimbo_depois),
                  });
              }
              return;
            }
            mudaramDeVerdade.add(chave);
            carimboAntes.get(destino.tabela)?.delete(alvoId);
            linhasQueMudaram.add(linhaDaPlanilha);
            camposAplicados += mudaram;
            porEntidade[alvo] = (porEntidade[alvo] ?? 0) + mudaram;
            if (alvo === "produto") produtosTocados.add(alvoId);
            if (alvo === "pessoa") pessoasTocadas.add(alvoId);
            if (alvo === "funcao") funcoesTocadas.add(alvoId);
          },
        });
        if (params.length >= LIMITE_PARAMS || pacote.length >= LIMITE_INSTRUCOES)
          await descarregar();
      }
    }
    // O próximo lote LÊ o estado dos conexos: o que está pendente vai antes.
    await descarregar();
  }
  linhasAlteradas = linhasQueMudaram.size;

  // Devolve o carimbo de quem veio sem mudança, em lotes, um UPDATE por
  // tabela. A guarda compara com o carimbo que ESTA carga gravou (como texto,
  // o mesmo do OUTPUT): uma edição feita pela tela depois do UPDATE não é
  // desfeita. Comparar com `agora` não serve: o parâmetro vai como DATETIME e
  // não bate, na igualdade, com o DATETIMEOFFSET que ele gerou.
  for (const [tabela, porId] of carimboAntes) {
    const itens = [...porId].map(([id, carimbo]) => ({ id, ...carimbo }));
    for (let i = 0; i < itens.length; i += 5_000)
      await execute(
        `update t set atualizado_em = cast(j.antes as datetimeoffset)
           from ${identificadorSql(tabela, TABELAS_ATUALIZAVEIS)} t
           join openjson(@p0) with (id nvarchar(150), antes varchar(40), depois varchar(40)) j
             on j.id = t.id
          where cast(t.atualizado_em as varchar(40)) = j.depois`,
        [JSON.stringify(itens.slice(i, i + 5_000))],
      );
  }

  if (pendencias.length) {
    for (let i = 0; i < pendencias.length; i += 20_000)
      await bulkInsertRows(
        "conexos_import_pendencias",
        COLS_PENDENCIA,
        pendencias.slice(i, i + 20_000),
      );
  }
  for (let i = 0; i < alteracoes.length; i += 20_000)
    await bulkInsertRows(
      "conexos_import_alteracoes",
      COLS_ALTERACAO,
      alteracoes.slice(i, i + 20_000),
    );
  // Histórico de alterações dos cadastros (1.4.30): sai do rastro acima, que
  // já tem o antes e o depois de cada campo — sem leitura a mais por registro.
  await registrarHistoricoDeCadastros(
    await autorDaCarga(importId),
    // Só os cadastros: os conexos (a maior parte do rastro) nem são lidos.
    alteracoes
      .filter((linha) => String(linha[3]) in CADASTRO_DA_TABELA)
      .map((linha) => ({
        tabela: String(linha[3]),
        id: String(linha[4]),
        campo: String(linha[5]),
        antes: JSON.parse(String(linha[6])) as unknown,
        depois: JSON.parse(String(linha[7])) as unknown,
      })),
  );
  // Histórico das trocas de participante, com o `import_id`: o desfazer da
  // carga devolve a pessoa (pelo rastro acima) e apaga estas linhas.
  for (let i = 0; i < trocas.length; i += 20_000)
    await bulkInsertRows("conexos_trocas_participante", COLS_TROCA, trocas.slice(i, i + 20_000));

  return {
    linhas,
    linhasAlteradas,
    camposAplicados,
    camposSemAlvo,
    camposInvalidos,
    idsDesconhecidos,
    porEntidade,
    cadastrosCompartilhados: {
      produtos: produtosTocados.size,
      pessoas: pessoasTocadas.size,
      funcoes: funcoesTocadas.size,
    },
  };
}

/**
 * Onde cada tabela que a atualização escreve aparece no histórico de cadastros
 * (1.4.30). `conexos` fica de fora: tem o rastro próprio da carga. Licenciamento
 * e reexibição são parte da ficha do produto, e o campo leva o prefixo
 * (`licenciamento.ordem`) para dizer de qual lista ele é.
 */
const CADASTRO_DA_TABELA: Record<string, { cadastro: CadastroHistorico; prefixo?: string }> = {
  produtos: { cadastro: "produtos" },
  contratos: { cadastro: "contratos" },
  pessoas: { cadastro: "pessoas" },
  funcoes: { cadastro: "funcoes" },
  licenciamentos: { cadastro: "produtos", prefixo: "licenciamento" },
  reexibicoes: { cadastro: "produtos", prefixo: "reexibicao" },
};

/** Coluna com o nome legível de cada tabela de cadastro, para a descrição. */
const COLUNA_NOME: Record<string, string> = {
  produtos: "titulo",
  contratos: "numero_contrato",
  pessoas: "nome",
  funcoes: "nome",
};

interface CampoMudado {
  tabela: string;
  id: string;
  campo: string;
  antes: unknown;
  depois: unknown;
}

/**
 * Uma alteração de histórico por registro de cadastro: de cada campo, o PRIMEIRO
 * "antes" e o ÚLTIMO "depois" (uma carga pode gravar o mesmo campo mais de uma
 * vez). Os nomes legíveis — e o produto de cada licenciamento/reexibição — vêm
 * de uma consulta por tabela e bloco de 1.000 ids, nunca por registro.
 */
export async function registrarHistoricoDeCadastros(
  autor: AutorCarga,
  campos: CampoMudado[],
): Promise<void> {
  const porRegistro = new Map<
    string,
    { tabela: string; id: string; antes: Fotografia; depois: Fotografia }
  >();
  for (const mudanca of campos) {
    if (!CADASTRO_DA_TABELA[mudanca.tabela]) continue;
    const chave = `${mudanca.tabela}\u0000${mudanca.id}`;
    const registro = porRegistro.get(chave) ?? {
      tabela: mudanca.tabela,
      id: mudanca.id,
      antes: {},
      depois: {},
    };
    if (!(mudanca.campo in registro.antes)) registro.antes[mudanca.campo] = mudanca.antes;
    registro.depois[mudanca.campo] = mudanca.depois;
    porRegistro.set(chave, registro);
  }
  if (!porRegistro.size) return;

  // tabela → id → { nome, produto (licenciamento/reexibição) }
  const idsPorTabela = new Map<string, string[]>();
  for (const registro of porRegistro.values()) {
    const ids = idsPorTabela.get(registro.tabela) ?? [];
    ids.push(registro.id);
    idsPorTabela.set(registro.tabela, ids);
  }
  const info = new Map<string, { nome: string | null; produtoId?: string }>();
  for (const [tabela, ids] of idsPorTabela) {
    const filho = tabela === "licenciamentos" || tabela === "reexibicoes";
    // Tabela e coluna são constantes deste arquivo (lista branca acima).
    const sql = filho
      ? `select t.id, p.titulo as nome, t.produto_id from ${identificadorSql(tabela, TABELAS_ATUALIZAVEIS)} t
           left join produtos p on p.id = t.produto_id
          where t.id in (select value from openjson(@p0))`
      : `select id, ${COLUNA_NOME[tabela]} as nome from ${identificadorSql(tabela, TABELAS_ATUALIZAVEIS)}
          where id in (select value from openjson(@p0))`;
    for (let i = 0; i < ids.length; i += 1_000)
      for (const linha of await query<{ id: string; nome: string | null; produto_id?: string }>(
        sql,
        [JSON.stringify(ids.slice(i, i + 1_000))],
      ))
        info.set(`${tabela}\u0000${linha.id}`, {
          nome: linha.nome,
          produtoId: linha.produto_id,
        });
  }

  const registros: Registro[] = [];
  for (const [chave, registro] of porRegistro) {
    const { cadastro, prefixo } = CADASTRO_DA_TABELA[registro.tabela];
    const dados = info.get(chave);
    const prefixar = (foto: Fotografia): Fotografia =>
      prefixo
        ? Object.fromEntries(
            Object.entries(foto).map(([campo, valor]) => [`${prefixo}.${campo}`, valor]),
          )
        : foto;
    registros.push({
      autor,
      cadastro,
      // O licenciamento é da ficha do produto: o registro é o produto.
      registroId: prefixo ? (dados?.produtoId ?? registro.id) : registro.id,
      antes: prefixar(registro.antes),
      depois: prefixar(registro.depois),
      descricao: cadastro === "contratos" && !dados?.nome ? "s/n" : (dados?.nome ?? null),
      origem: ORIGEM_IMPORTACAO,
    });
  }
  await registrarVarias(executorDireto, registros);
}

/** Tabelas que a etapa de atualização pode escrever — e, portanto, reverter. */
const TABELAS_REVERSIVEIS = new Set(Object.values(DESTINOS).map((destino) => destino.tabela));

export interface ResultadoDesfazerAtualizacoes {
  registros: number;
  campos: number;
}

/**
 * Reverte as atualizações de uma importação, devolvendo a cada campo o valor
 * que tinha ANTES da carga.
 *
 * De cada (tabela, registro, campo) vale o PRIMEIRO rastro gravado: os
 * seguintes são reescritas dentro da própria importação, e o estado original é
 * o anterior à primeira delas.
 *
 * ⚠️ Reverte o VALOR, não o histórico: `atualizado_em` fica com o carimbo da
 * importação, porque o registro de fato foi mexido. E, se alguém editou o campo
 * pela tela DEPOIS da importação, esta função sobrescreve essa edição — é uma
 * volta ao estado anterior à carga, não um merge.
 *
 * Deve rodar ANTES de apagar o que a importação criou: uma atualização pode ter
 * apontado um conexo para um lookup novo, e restaurar primeiro evita esbarrar
 * na FK ao remover esse lookup.
 */
export async function desfazerAtualizacoes(
  importId: string,
  // `manterRastro` (1.4.21): o desfazer da carga ainda precisa do rastro para
  // saber o que recalcular, e o apaga ele mesmo no fim. `autor` (1.4.30): quem
  // desfaz, para o histórico de cadastros; omitido = o próprio sistema.
  opcoes?: { manterRastro?: boolean; autor?: AutorCarga },
): Promise<ResultadoDesfazerAtualizacoes> {
  const rastro = await query<{
    tabela: string;
    registro_id: string;
    campo: string;
    valor_anterior: string | null;
  }>(
    `with primeiro as (
       select tabela, registro_id, campo, valor_anterior,
              row_number() over (partition by tabela, registro_id, campo order by id) as rn
         from conexos_import_alteracoes
        where import_id = @p0
     )
     select tabela, registro_id, campo, valor_anterior from primeiro where rn = 1
      order by tabela, registro_id`,
    [importId],
  );
  // As trocas de participante que a carga fez (1.3.0): a pessoa volta pelo
  // rastro, logo abaixo; a linha do histórico deixa de ter razão de existir.
  await execute(`delete from conexos_trocas_participante where import_id = @p0`, [importId]);
  if (!rastro.length) return { registros: 0, campos: 0 };

  // Um UPDATE por registro, com todos os campos dele de uma vez.
  const porRegistro = new Map<
    string,
    { tabela: string; id: string; campos: Array<[string, unknown]> }
  >();
  for (const entrada of rastro) {
    // Nomes vêm do nosso próprio mapa de destinos, mas entram em texto de SQL:
    // a checagem impede que um rastro adulterado no banco vire injeção.
    if (!TABELAS_REVERSIVEIS.has(entrada.tabela)) continue;
    if (!/^[a-z_][a-z0-9_]*$/.test(entrada.campo)) continue;
    const chave = `${entrada.tabela}\u0000${entrada.registro_id}`;
    const alvo = porRegistro.get(chave) ?? {
      tabela: entrada.tabela,
      id: entrada.registro_id,
      campos: [],
    };
    alvo.campos.push([entrada.campo, JSON.parse(entrada.valor_anterior ?? "null")]);
    porRegistro.set(chave, alvo);
  }

  // Em PACOTES, como a gravação (1.4.24, ver `aplicarAtualizacoes`): um UPDATE
  // por registro, até 200 por ida ao banco, cada pacote numa transação.
  //
  // Nos CADASTROS (não nos conexos), o UPDATE devolve o valor que estava lá
  // (`output deleted`) para o histórico (1.4.30): o desfazer sobrescreve até
  // uma edição feita pela tela depois da carga, e o histórico mostra isso.
  let campos = 0;
  let instrucoes: string[] = [];
  let params: unknown[] = [];
  let restaurados: Array<{ tabela: string; id: string; campos: Array<[string, unknown]> }> = [];
  const mudancas: CampoMudado[] = [];
  const descarregar = async () => {
    if (!instrucoes.length) return;
    const conjuntos = await queryConjuntos<Record<string, unknown>>(
      `begin try
         begin transaction;
         ${instrucoes.join(";\n")};
         commit transaction;
       end try
       begin catch
         if @@trancount > 0 rollback transaction;
         throw;
       end catch`,
      params,
    );
    for (const conjunto of conjuntos)
      for (const linha of conjunto) {
        const restaurado = restaurados[Number(linha.__i)];
        if (!restaurado) continue;
        for (const [campo, valor] of restaurado.campos)
          mudancas.push({
            tabela: restaurado.tabela,
            id: restaurado.id,
            campo,
            antes: linha[campo],
            depois: valor,
          });
      }
    instrucoes = [];
    params = [];
    restaurados = [];
  };
  for (const alvo of porRegistro.values()) {
    const pId = params.length;
    params.push(alvo.id);
    // Tabela e coluna vêm do RASTRO gravado no banco, não de constante do
    // código: passam pela lista branca antes de entrar no SQL (issue #34).
    const tabela = identificadorSql(alvo.tabela, TABELAS_ATUALIZAVEIS);
    const atribuicoes = alvo.campos.map(([nomeColuna, valor]) => {
      const coluna = identificadorSql(nomeColuna);
      // Rastro gravado a partir da 1.1.5 traz o DECIMAL como texto exato;
      // o de antes, como número — e aí a guarda evita arredondar à toa.
      if (COLUNAS_DECIMAL.has(coluna)) {
        params.push(paramDecimal(valor, coluna));
        return atribuirDecimal(coluna, `@p${params.length - 1}`, valor);
      }
      params.push(valor);
      return `${coluna} = @p${params.length - 1}`;
    });
    const saida = CADASTRO_DA_TABELA[alvo.tabela]
      ? ` output ${restaurados.length} as __i, ${alvo.campos
          .map(([nomeColuna]) => {
            const coluna = identificadorSql(nomeColuna);
            return COLUNAS_DECIMAL.has(coluna)
              ? `${lerDecimal(`deleted.${coluna}`)} as ${coluna}`
              : `deleted.${coluna}`;
          })
          .join(", ")}`
      : "";
    if (saida) restaurados.push(alvo);
    instrucoes.push(`update ${tabela} set ${atribuicoes.join(", ")}${saida} where id = @p${pId}`);
    campos += alvo.campos.length;
    if (params.length >= 1_500 || instrucoes.length >= 200) await descarregar();
  }
  await descarregar();
  await registrarHistoricoDeCadastros(opcoes?.autor ?? null, mudancas);

  if (!opcoes?.manterRastro)
    await execute(`delete from conexos_import_alteracoes where import_id = @p0`, [importId]);
  return { registros: porRegistro.size, campos };
}
