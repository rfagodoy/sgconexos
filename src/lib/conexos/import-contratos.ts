/**
 * Etapa de CONTRATOS da importação, sobre a área de staging.
 *
 * É a etapa mais delicada da carga. A planilha repete o MESMO contrato em
 * várias linhas, e um campo pode só vir preenchido numa linha POSTERIOR — o
 * contrato de Serviços Artísticos costuma nascer de uma linha de Venda com o
 * Índice em branco, e o Índice só aparece na linha de Reexibição seguinte. Por
 * isso as linhas são percorridas EM ORDEM e o contrato vai sendo completado:
 * preenche o que estava vazio, nunca troca um valor já presente.
 *
 * Em memória fica só o mapa de contratos (milhares), nunca as linhas.
 */
import { bulkInsertRows, execute, query, queryOne, type BulkColumn } from "@/db/client";
import { decimalDaPlanilha, parseDateISO } from "./import";
import type { Decimal } from "@/lib/decimal";
import { gravarMapa, valoresDistintosDeLookup } from "./import-resolver";
import { novoId, COLS_PESSOA } from "./import-apply";
import { executorDireto } from "@/lib/historico/registrar";
import { fotografiasDeContratos } from "@/lib/contratos/historico";
import {
  autorDaCarga,
  descricaoDeContrato,
  fotoDaLinha,
  registrarInclusoesDaCarga,
} from "./import-historico";
import {
  CONTRATO_SA,
  CONTRATO_VENDA,
  SQL_LINHA_DE_INCLUSAO,
  camposDaLinha,
  contratosDaLinha,
  ehPlaceholder,
  existentesDe,
} from "./import-cadastros";
import { varianteDaLinha, type Variante } from "./import-variantes";
import { origemBaseDeRotulo } from "./import-xlsx";

const COLS_CONTRATO: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_contrato", type: "nvarchar", nullable: false },
  { name: "numero_contrato", type: "nvarchar", nullable: false },
  { name: "instrumento_licenciamento", type: "nvarchar" },
  { name: "numero_contrato_suse_licenciamento", type: "nvarchar" },
  { name: "numero_contrato_suse", type: "nvarchar" },
  { name: "inicio_vigencia", type: "nvarchar", nullable: false },
  { name: "termino_vigencia", type: "nvarchar", nullable: false },
  { name: "data_assinatura", type: "nvarchar", nullable: false },
  // NVARCHAR(MAX) na tabela: declarar como "nvarchar" (450) faz o bulk copy TDS
  // recusar a coluna com "Invalid column type from bcp client".
  { name: "observacoes", type: "nvarcharmax" },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "indice_reajuste_id", type: "nvarchar" },
  { name: "moeda_id", type: "nvarchar", nullable: false },
  { name: "pais_origem_id", type: "nvarchar" },
  { name: "percentual_sobre_venda", type: "float" },
  { name: "percentual_sobre_venda_parcial", type: "float" },
  { name: "percentual_sobre_reexibicao", type: "float" },
  { name: "percentual_sobre_reexibicao_parcial", type: "float" },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];

const COLS_PARTE: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "contrato_id", type: "nvarchar", nullable: false },
  { name: "pessoa_id", type: "nvarchar", nullable: false },
  { name: "papel", type: "nvarchar", nullable: false },
];

type Papel = "CONTRATANTE" | "CONTRATADA" | "INTERVENIENTE";
type TipoContrato = "SERVICOS_ARTISTICOS" | "VENDA";

/** Contrato em construção — campos achatados como as colunas da tabela. */
/**
 * Número do financeiro: TEXTO decimal exato quando veio da planilha (é o que
 * vai para o DECIMAL(28,10) sem perder dígito), `number` quando é conta (o
 * bruto) ou o zero de partida.
 */
type Numero = number | Decimal;

/** `true` para valor presente e diferente de zero — em texto ou número. */
const naoZero = (numero: Numero | undefined): numero is Numero =>
  numero != null && Number(numero) !== 0;

interface ContratoNovo {
  id: string;
  tipo: TipoContrato;
  numero: string;
  instrumento?: string;
  suseLicenciamento?: string;
  suse?: string;
  inicioVigencia: string;
  terminoVigencia: string;
  dataAssinatura: string;
  observacoes?: string;
  indiceId?: string;
  moedaId: string;
  paisId?: string;
  temFinanceiroVenda: boolean;
  // Venda bruta (1.4.6), Taxa de conversão e Deduções (1.3.0) são de cada
  // conexo (`import-conexos.ts`); o contrato não as guarda mais.
  percVenda?: Numero;
  percVendaParcial?: Numero;
  temFinanceiroServicos: boolean;
  percReex?: Numero;
  percReexParcial?: Numero;
  partes: Array<{ pessoaId: string; papel: Papel }>;
  /** Papéis que as linhas trouxeram com pessoas diferentes (só contrato de venda). */
  partesEmConflito?: Set<Papel>;
}

interface Comuns {
  inicioVigencia?: string;
  terminoVigencia?: string;
  dataAssinatura?: string;
  moedaId?: string;
  indiceId?: string;
  paisId?: string;
  observacoes?: string;
  partes: Array<{ pessoaId: string; papel: Papel }>;
}

/** Número EXATO da célula (texto decimal), ou `undefined` se vazio/inválido. */
const num = (texto?: string): Decimal | undefined => {
  const valor = (texto ?? "").trim();
  if (!valor) return undefined;
  return decimalDaPlanilha(valor) ?? undefined;
};
const dataISO = (texto?: string): string | undefined =>
  parseDateISO((texto ?? "").trim()) ?? undefined;

/**
 * Histórico dos contratos criados (1.4.30), na MESMA fotografia do cadastro e
 * da grade (`fotografiasDeContratos`: a linha mais as partes, com papel, nome
 * e id da pessoa), lida de volta depois do bulk copy em blocos de 1.000 ids.
 */
async function registrarContratosNovos(
  autor: Awaited<ReturnType<typeof autorDaCarga>>,
  ids: string[],
): Promise<void> {
  if (!ids.length) return;
  const fotos = await fotografiasDeContratos(executorDireto, ids);
  await registrarInclusoesDaCarga(
    autor,
    "contratos",
    [...fotos].map(([id, foto]) => ({ id, foto, descricao: descricaoDeContrato(foto) })),
  );
}

export interface ResultadoContratos {
  criados: number;
  partes: number;
  pessoasDePartes: number;
  linhasComContratoSa: number;
}

export async function aplicarContratos(importId: string): Promise<ResultadoContratos> {
  const agora = new Date();

  const mapaDe = async (tipo: string) => {
    const linhas = await query<{ chave: string; valor: string }>(
      `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = @p1`,
      [importId, tipo],
    );
    return new Map(linhas.map((linha) => [linha.chave, linha.valor] as const));
  };
  const moedas = await mapaDe("moeda");
  const paises = await mapaDe("pais");
  const indices = await mapaDe("indice");

  // Os contratos nascem com a moeda padrão quando a planilha não informa.
  const moedaPadrao = await queryOne<{ id: string }>(`select top 1 id from moedas order by id`);
  const moedaPadraoId = moedaPadrao?.id ?? "";

  // Pessoas das PARTES: casa por nome; sem correspondência, cria como PJ
  // brasileira — mesmo padrão do `resolvePartePessoaId` da tela.
  const nomesParte = await valoresDistintosDeLookup(
    importId,
    ["contratante", "contratada", "interveniente"],
    "pessoas",
  );
  const pessoaPorNome = new Map<string, string>();
  const pessoasNovas: unknown[][] = [];
  for (const nomeParte of nomesParte) {
    if (nomeParte.existenteId) {
      pessoaPorNome.set(nomeParte.valor.toLowerCase(), nomeParte.existenteId);
      continue;
    }
    const id = novoId("p");
    pessoaPorNome.set(nomeParte.valor.toLowerCase(), id);
    pessoasNovas.push([
      id,
      "PJ_BRASILEIRA",
      nomeParte.valor,
      null,
      null,
      null,
      null,
      null,
      "",
      "",
      "[]",
      "[]",
      "ATIVO",
      agora,
      agora,
    ]);
  }
  // O mapa do que a carga CRIA é gravado ANTES da inclusão (1.4.33). Até a
  // 1.4.32 vinha depois: uma queda entre os dois deixava registros criados
  // que o desfazer não reconhecia como da carga. Mapa de um registro que não
  // chegou a entrar é inofensivo — o desfazer só não acha o que apagar.
  await gravarMapa(
    importId,
    "pessoaNova",
    pessoasNovas.map((linha) => [String(linha[0]), String(linha[0])] as [string, string]),
  );
  const autor = await autorDaCarga(importId);
  for (let i = 0; i < pessoasNovas.length; i += 20_000) {
    const bloco = pessoasNovas.slice(i, i + 20_000);
    await bulkInsertRows("pessoas", COLS_PESSOA, bloco);
    // Histórico logo depois do bloco: ver `import-historico.ts`.
    await registrarInclusoesDaCarga(
      autor,
      "pessoas",
      bloco.map((linha) => ({ id: String(linha[0]), foto: fotoDaLinha(COLS_PESSOA, linha) })),
    );
  }

  const contratos = new Map<string, ContratoNovo>();
  const porLinhaSa: Array<[string, string]> = [];
  const porLinhaVenda: Array<[string, string]> = [];

  const parteDe = (nome: string | undefined, papel: Papel) => {
    const nomeLimpo = (nome ?? "").trim();
    if (!nomeLimpo) return undefined;
    const pid = pessoaPorNome.get(nomeLimpo.toLowerCase());
    return pid ? { pessoaId: pid, papel } : undefined;
  };

  const comuns = (
    celulas: Record<string, string>,
    grp: "contratoSa" | "contratoVenda",
    // Pessoa da CONTRATADA já resolvida pela etapa de pessoas (`r_empresa_id`),
    // que roda ANTES desta. É ela que traz o cadastro completo — CNPJ, CPF,
    // código SAP — vindo das colunas "(Contratada)" da planilha. O caminho por
    // NOME abaixo continua valendo para contratante e interveniente, e como
    // reserva: ele cria a pessoa como PJ brasileira SEM documento nenhum, então
    // usá-lo aqui faria a mesma empresa nascer duas vezes — uma com documentos,
    // outra sem.
    contratadaId?: string,
  ): Comuns => {
    const campoDoGrupo = (suf: string) => celulas[`${grp}${suf}`];
    const partes: Array<{ pessoaId: string; papel: Papel }> = [];
    // CONTRATADA/INTERVENIENTE valem para os dois contratos. O CONTRATANTE é o
    // COMPRADOR e pertence SÓ ao contrato de Venda — aplicá-lo também ao de
    // Serviços Artísticos faria o cliente vazar para conexos de reexibição que
    // compartilham o mesmo número de contrato SA.
    if (grp === "contratoVenda") {
      const parte = parteDe(celulas.contratante, "CONTRATANTE");
      if (parte) partes.push(parte);
    }
    const pc = contratadaId
      ? { pessoaId: contratadaId, papel: "CONTRATADA" as Papel }
      : parteDe(celulas.contratada, "CONTRATADA");
    if (pc) partes.push(pc);
    const pi = parteDe(celulas.interveniente, "INTERVENIENTE");
    if (pi) partes.push(pi);
    return {
      inicioVigencia: dataISO(campoDoGrupo("InicioVigencia")),
      terminoVigencia: dataISO(campoDoGrupo("TerminoVigencia")),
      // Data de assinatura e Moeda são atributos do CONTRATO e a planilha traz
      // uma coluna só de cada. Nenhum dos dois usa `campoDoGrupo()`, que prefixaria com o
      // grupo e procuraria uma coluna que não existe.
      //
      // A DATA é do contrato de serviços artísticos quando a linha tem um; o de
      // licenciamento só a recebe quando a linha não tem contrato de serviços
      // artísticos. Até a 1.1.5 ia para os dois — e as 352 linhas do "187 V 5"
      // da carga do cliente, cada uma com a data do contrato do participante,
      // davam ao licenciamento a data da primeira, que a grade mostrava em
      // todas. Decisão da 1.1.6 (ver `import-cadastros.ts`).
      dataAssinatura:
        grp === "contratoSa" || !contratosDaLinha(celulas).sa
          ? dataISO(celulas.dataAssinatura)
          : undefined,
      moedaId: moedas.get((celulas.moeda ?? "").trim().toLowerCase()),
      // Índice de reajuste pertence SÓ ao contrato de Serviços Artísticos —
      // contrato de Venda não reajusta por índice. Mesma lógica do CONTRATANTE
      // acima: campo que não é do tipo não é lido, nem que a planilha traga a
      // coluna à mão.
      indiceId:
        grp === "contratoSa"
          ? indices.get((campoDoGrupo("Indice") ?? "").trim().toLowerCase())
          : undefined,
      paisId: paises.get((campoDoGrupo("Pais") ?? "").trim().toLowerCase()),
      observacoes: (campoDoGrupo("Observacoes") ?? "").trim() || undefined,
      partes,
    };
  };

  /** Completa um contrato do lote sem sobrescrever valor já presente. */
  const mesclar = (alvo: ContratoNovo, ex: Comuns, extra: Partial<ContratoNovo>) => {
    if (extra.temFinanceiroServicos) {
      // `||` (e não `??`) reproduz o original: um 0 cede lugar a um valor real.
      alvo.percReex = naoZero(alvo.percReex)
        ? alvo.percReex
        : naoZero(extra.percReex)
          ? extra.percReex
          : 0;
      alvo.percReexParcial = alvo.percReexParcial ?? extra.percReexParcial;
      alvo.temFinanceiroServicos = true;
    }
    if (extra.temFinanceiroVenda && !alvo.temFinanceiroVenda) {
      alvo.temFinanceiroVenda = true;
      alvo.percVenda = extra.percVenda;
      alvo.percVendaParcial = extra.percVendaParcial;
    }
    if (ex.indiceId && !alvo.indiceId) alvo.indiceId = ex.indiceId;
    if (ex.paisId && !alvo.paisId) alvo.paisId = ex.paisId;
    if (ex.inicioVigencia && !alvo.inicioVigencia) alvo.inicioVigencia = ex.inicioVigencia;
    if (ex.terminoVigencia && !alvo.terminoVigencia) alvo.terminoVigencia = ex.terminoVigencia;
    if (ex.dataAssinatura && !alvo.dataAssinatura) alvo.dataAssinatura = ex.dataAssinatura;
    if (ex.observacoes && !alvo.observacoes) alvo.observacoes = ex.observacoes;
    // Moeda nasce com o padrão; só troca se ainda for o padrão.
    if (ex.moedaId && (!alvo.moedaId || alvo.moedaId === moedaPadraoId)) alvo.moedaId = ex.moedaId;
    // Partes: preenche apenas quando o contrato ainda não tinha nenhuma.
    if (ex.partes.length && !alvo.partes.length && !alvo.partesEmConflito?.size) {
      alvo.partes = ex.partes;
    }
    // Contrato de VENDA dividido por linhas com CONTRATADA (ou interveniente)
    // diferente: a parte não é do contrato, é de cada participante. O "187 V 5"
    // da carga do cliente tinha 344 participantes de empresas diferentes, e
    // ficava com a contratada da primeira linha — que a grade mostrava em
    // todas (a parte unificada dá precedência ao contrato de venda). Sem a
    // parte no contrato de venda, a grade mostra a do contrato de serviços
    // artísticos de cada linha.
    if (alvo.tipo === "VENDA") {
      for (const papel of ["CONTRATADA", "INTERVENIENTE"] as const) {
        const atual = alvo.partes.find((parte) => parte.papel === papel)?.pessoaId;
        const nova = ex.partes.find((parte) => parte.papel === papel)?.pessoaId;
        if (atual && nova && atual !== nova) {
          alvo.partes = alvo.partes.filter((parte) => parte.papel !== papel);
          (alvo.partesEmConflito ??= new Set()).add(papel);
        }
      }
    }
  };

  /**
   * Contratada do contrato: entra na chave do de SERVIÇOS ARTÍSTICOS.
   *
   * O número sozinho não identificava o contrato: na planilha do cliente,
   * "RPCI" aparece em 721 linhas de 661 participantes e "Termo de participação
   * PJ" em 73 de 67 — são rótulos de TIPO de documento, não números. Juntar
   * pelo número fazia um contrato só, com a contratada, o sUse e os % da
   * PRIMEIRA linha, e os das outras 660 pessoas sumiam em silêncio. Contrato
   * de serviços artísticos é de UMA contratada: mesmo número com contratada
   * diferente é outro contrato. O de VENDA (licenciamento) continua pelo
   * instrumento — ele é, de fato, um contrato só para todos os participantes.
   */
  const contratadaDe = (tipo: TipoContrato, ex: Comuns) =>
    tipo === "SERVICOS_ARTISTICOS"
      ? (ex.partes.find((parte) => parte.papel === "CONTRATADA")?.pessoaId ?? "")
      : "";

  /** Cliente (CONTRATANTE) do contrato de VENDA — o de serviços não tem. */
  const clienteDe = (tipo: TipoContrato, ex: Comuns) =>
    tipo === "VENDA"
      ? (ex.partes.find((parte) => parte.papel === "CONTRATANTE")?.pessoaId ?? "")
      : "";

  /** Número real identifica o contrato; placeholder deduplica por conteúdo. */
  const chaveDe = (tipo: TipoContrato, numero: string, ex: Comuns, extra: Partial<ContratoNovo>) =>
    ehPlaceholder(numero)
      ? `${tipo}|@conteudo|` +
        JSON.stringify({
          ct: contratadaDe(tipo, ex),
          // Cliente (1.4.9): duas vendas "s/n" para clientes diferentes são
          // dois contratos — antes viravam um, com o Cliente da primeira linha.
          cl: clienteDe(tipo, ex),
          i: extra.instrumento ?? "",
          s: extra.suseLicenciamento ?? "",
          iv: ex.inicioVigencia ?? "",
          tv: ex.terminoVigencia ?? "",
          da: ex.dataAssinatura ?? "",
          m: ex.moedaId ?? "",
          p: ex.paisId ?? "",
          ir: ex.indiceId ?? "",
          fv: extra.temFinanceiroVenda ? [extra.percVenda, extra.percVendaParcial] : null,
          fs: extra.temFinanceiroServicos ? [extra.percReex, extra.percReexParcial] : null,
        })
      : `${tipo}|${numero.toLowerCase()}|${contratadaDe(tipo, ex)}`;

  // ── Qual contrato serve a esta linha ──────────────────────────────────────
  //
  // Mesmo número (e, no de serviços artísticos, mesma contratada) já não basta
  // desde a 1.1.6: a linha só reaproveita um contrato — do lote ou do banco —
  // quando nenhum campo discorda. O "7573 B" da Rickli vinha com a data de
  // 2021 numa linha e a de 2017 em outra, e virava um contrato só, com 2021.
  // Agora são dois. Ver `import-variantes.ts`.
  type Dado = { id: string; novo?: ContratoNovo };
  const variantes = new Map<string, Variante<Dado>[]>();
  const semear = (
    tipo: TipoContrato,
    lista: Array<{ id: string; chave: string; campos: Record<string, string> }>,
  ) => {
    for (const existente of lista) {
      const chave = `${tipo}|${existente.chave}`;
      const vs = variantes.get(chave) ?? [];
      vs.push({ campos: existente.campos, existente: true, dado: { id: existente.id } });
      variantes.set(chave, vs);
    }
  };
  semear("SERVICOS_ARTISTICOS", await existentesDe(importId, CONTRATO_SA, true));
  semear("VENDA", await existentesDe(importId, CONTRATO_VENDA));
  const novos: ContratoNovo[] = [];

  const criarContrato = (
    tipo: TipoContrato,
    numero: string,
    ex: Comuns,
    extra: Partial<ContratoNovo>,
  ): ContratoNovo => {
    const novo: ContratoNovo = {
      id: novoId("c"),
      tipo,
      numero: numero,
      instrumento: extra.instrumento,
      suseLicenciamento: extra.suseLicenciamento,
      suse: extra.suse,
      inicioVigencia: ex.inicioVigencia ?? "",
      terminoVigencia: ex.terminoVigencia ?? "",
      dataAssinatura: ex.dataAssinatura ?? "",
      observacoes: ex.observacoes,
      indiceId: ex.indiceId,
      moedaId: ex.moedaId ?? moedaPadraoId,
      paisId: ex.paisId,
      temFinanceiroVenda: extra.temFinanceiroVenda ?? false,
      percVenda: extra.percVenda,
      percVendaParcial: extra.percVendaParcial,
      temFinanceiroServicos: extra.temFinanceiroServicos ?? false,
      percReex: extra.percReex,
      percReexParcial: extra.percReexParcial,
      partes: ex.partes,
    };
    novos.push(novo);
    return novo;
  };

  const resolver = (
    tipo: TipoContrato,
    numero: string | undefined,
    ex: Comuns,
    extra: Partial<ContratoNovo>,
    celulas: Record<string, string>,
  ): string | undefined => {
    const numeroLimpo = (numero ?? "").trim();
    if (!numeroLimpo) return undefined;
    const criar = () => criarContrato(tipo, numeroLimpo, ex, extra);

    // Marcador ("s/n") não identifica contrato: junta por conteúdo completo.
    if (ehPlaceholder(numeroLimpo)) {
      const chave = chaveDe(tipo, numeroLimpo, ex, extra);
      const emLote = contratos.get(chave);
      if (emLote) {
        mesclar(emLote, ex, extra);
        return emLote.id;
      }
      const novo = criar();
      contratos.set(chave, novo);
      return novo.id;
    }

    const chave = `${tipo}|${numeroLimpo.toLowerCase()}${tipo === "SERVICOS_ARTISTICOS" ? `|${contratadaDe(tipo, ex)}` : ""}`;
    const vs = variantes.get(chave) ?? [];
    variantes.set(chave, vs);
    const campos = camposDaLinha(tipo === "VENDA" ? CONTRATO_VENDA : CONTRATO_SA, celulas);
    const variante = varianteDaLinha(vs, campos);
    if (variante) {
      if (variante.dado.novo) mesclar(variante.dado.novo, ex, extra);
      return variante.dado.id;
    }
    const novo = criar();
    vs.push({ campos: { ...campos }, existente: false, dado: { id: novo.id, novo } });
    return novo.id;
  };

  /**
   * Contrato de VENDA AVULSO (1.4.9): linha de venda SEM Instrumento de
   * licenciamento, mas COM Cliente. Sem instrumento não havia contrato, e o
   * Cliente — que é parte do contrato de venda (CONTRATANTE) — se perdia: na
   * carga de 21/10/2026, 62 conexos de "13044 - YSU TV CANAL CUATRO". Decisão
   * do Rafael (30/10/2026): criar um contrato de venda sem instrumento só para
   * guardar o Cliente.
   *
   * Um por obra + Cliente + os demais campos da venda, e só dentro da carga
   * (nunca reaproveita contrato do banco: o desfazer apaga exatamente o que a
   * carga criou). Leva SÓ o Cliente como parte: com a contratada, a grade
   * passaria a ler a contratada dele no lugar da do contrato de serviços.
   * Número e instrumento ficam vazios — a grade mostra "Ctr. s/n", como o
   * SharePoint.
   *
   * Linha de reexibição não entra: ela não tem licenciamento, e o contrato
   * ficaria sem conexo (decisão do Rafael: a reexibição continua sem Cliente).
   */
  const avulsos = new Map<string, ContratoNovo>();
  const avulso = (
    produto: string | null,
    ex: Comuns,
    extra: Partial<ContratoNovo>,
  ): string | undefined => {
    const cliente = ex.partes.find((parte) => parte.papel === "CONTRATANTE");
    if (!cliente) return undefined;
    const exAvulso: Comuns = { ...ex, partes: [cliente] };
    const extraAvulso: Partial<ContratoNovo> = { ...extra, instrumento: undefined };
    const chave = JSON.stringify({
      o: (produto ?? "").trim().toLowerCase(),
      cl: cliente.pessoaId,
      s: extra.suseLicenciamento ?? "",
      iv: ex.inicioVigencia ?? "",
      tv: ex.terminoVigencia ?? "",
      da: ex.dataAssinatura ?? "",
      m: ex.moedaId ?? "",
      p: ex.paisId ?? "",
      ir: ex.indiceId ?? "",
      ob: ex.observacoes ?? "",
      fv: extra.temFinanceiroVenda ? [extra.percVenda, extra.percVendaParcial] : null,
    });
    let novo = avulsos.get(chave);
    if (!novo) {
      novo = criarContrato("VENDA", "", exAvulso, extraAvulso);
      avulsos.set(chave, novo);
    }
    return novo.id;
  };

  // ── Passe pelas linhas, EM ORDEM ──────────────────────────────────────────
  // Leitura por CHAVE (1.4.21), e não por OFFSET: ver `import-produtos.ts`.
  const LOTE_LEITURA = 20_000;
  for (let ultimaLinha = 0; ; ) {
    // Só as linhas de INCLUSÃO: a de atualização (ID que já existe) não cria
    // contrato — ela altera o do conexo, em `import-atualizacao.ts`. Antes
    // passava por aqui também e podia deixar contrato criado sem conexo.
    const linhas = await query<{
      linha: number;
      celulas: string;
      r_empresa_id: string | null;
      produto: string | null;
      origem_despesa: string | null;
    }>(
      `select l.linha, l.celulas, l.r_empresa_id, l.produto, l.origem_despesa
         from conexos_import_linhas l
        where l.import_id = @p0 and l.linha > @p1 and ${SQL_LINHA_DE_INCLUSAO}
        order by l.linha offset 0 rows fetch next ${LOTE_LEITURA} rows only`,
      [importId, ultimaLinha],
    );
    if (!linhas.length) break;
    ultimaLinha = linhas[linhas.length - 1].linha;

    for (const linha of linhas) {
      const celulas = JSON.parse(linha.celulas) as Record<string, string>;
      const contratadaId = linha.r_empresa_id ?? undefined;

      // Serviços artísticos
      const exSa = comuns(celulas, "contratoSa", contratadaId);
      const pReex = num(celulas.contratoSaPercReexibicao);
      const pReexP = num(celulas.contratoSaPercReexibicaoParcial);
      const saId = resolver(
        "SERVICOS_ARTISTICOS",
        celulas.numeroContrato,
        exSa,
        {
          suse: celulas.numeroContratoSUse,
          temFinanceiroServicos: pReex != null || pReexP != null,
          percReex: pReex ?? 0,
          percReexParcial: pReexP,
        },
        celulas,
      );
      if (saId) porLinhaSa.push([String(linha.linha), saId]);

      // Venda
      const exV = comuns(celulas, "contratoVenda", contratadaId);
      // Venda bruta (1.4.6), Taxa de conversão e Deduções (1.3.0) da linha vão
      // para o CONEXO.
      const pv = num(celulas.contratoVendaPercVenda);
      const pvp = num(celulas.contratoVendaPercVendaParcial);
      let extraVenda: Partial<ContratoNovo> = {
        instrumento: celulas.contratoVendaInstrumento,
        suseLicenciamento: celulas.contratoVendaNumeroSUse,
      };
      if ([pv, pvp].some((percentual) => percentual != null)) {
        extraVenda = {
          ...extraVenda,
          temFinanceiroVenda: true,
          percVenda: pv ?? 0,
          percVendaParcial: pvp,
        };
      }
      const vendaId =
        resolver("VENDA", celulas.contratoVendaInstrumento, exV, extraVenda, celulas) ??
        (origemBaseDeRotulo((linha.origem_despesa ?? "").trim()) === "VENDA"
          ? avulso(linha.produto, exV, extraVenda)
          : undefined);
      if (vendaId) porLinhaVenda.push([String(linha.linha), vendaId]);
    }
  }

  // ── Persistência ──────────────────────────────────────────────────────────
  const linhasContrato = novos.map((contrato) => [
    contrato.id,
    contrato.tipo,
    contrato.numero,
    contrato.instrumento ?? null,
    contrato.suseLicenciamento ?? null,
    contrato.suse ?? null,
    contrato.inicioVigencia,
    contrato.terminoVigencia,
    contrato.dataAssinatura,
    contrato.observacoes ?? null,
    "ATIVO",
    contrato.indiceId ?? null,
    contrato.moedaId,
    contrato.paisId ?? null,
    contrato.percVenda ?? null,
    contrato.percVendaParcial ?? null,
    contrato.percReex ?? null,
    contrato.percReexParcial ?? null,
    agora,
    agora,
  ]);
  // Só os CRIADOS — os mapas por linha apontam também para contratos que já
  // existiam, então não servem para desfazer a importação. Gravado ANTES da
  // inclusão (1.4.33): ver a nota das pessoas, acima.
  await gravarMapa(
    importId,
    "contratoNovo",
    novos.map((contrato) => [contrato.id, contrato.id] as [string, string]),
  );
  for (let i = 0; i < linhasContrato.length; i += 10_000) {
    await bulkInsertRows("contratos", COLS_CONTRATO, linhasContrato.slice(i, i + 10_000));
  }

  const linhasParte: unknown[][] = [];
  for (const contrato of novos)
    for (const parte of contrato.partes)
      linhasParte.push([novoId("cp"), contrato.id, parte.pessoaId, parte.papel]);
  for (let i = 0; i < linhasParte.length; i += 20_000) {
    await bulkInsertRows("contrato_partes", COLS_PARTE, linhasParte.slice(i, i + 20_000));
  }

  // Histórico (1.4.30): um registro por contrato criado. Vai DEPOIS das
  // partes: o contrato só está inteiro quando elas entraram.
  await registrarContratosNovos(
    autor,
    novos.map((contrato) => contrato.id),
  );

  // O contrato de Venda não vira coluna da linha: quem o consome é o
  // licenciamento, na etapa de produtos, que lê o mapa direto.
  await gravarMapa(importId, "contratoSaPorLinha", porLinhaSa);
  await gravarMapa(importId, "contratoVendaPorLinha", porLinhaVenda);
  const linhasComContratoSa = await execute(
    `update l set l.r_contrato_sa_id = m.valor
       from conexos_import_linhas l
       join conexos_import_mapa m on m.import_id = l.import_id
        and m.tipo = 'contratoSaPorLinha' and m.chave = cast(l.linha as nvarchar(350))
      where l.import_id = @p0`,
    [importId],
  );

  return {
    criados: novos.length,
    partes: linhasParte.length,
    pessoasDePartes: pessoasNovas.length,
    linhasComContratoSa,
  };
}
