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
import { calcValorBruto, calcValorLiquido } from "@/lib/contratos/types";
import { parseNumberBR, parseDateISO } from "./import";
import { gravarMapa, valoresDistintosDeLookup } from "./import-resolver";
import { novoId, COLS_PESSOA } from "./import-apply";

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
  { name: "venda_bruta", type: "float" },
  { name: "taxa_conversao", type: "float" },
  { name: "deducoes", type: "float" },
  { name: "valor_bruto_contrato", type: "float" },
  { name: "valor_liquido_repasse", type: "float" },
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
  vendaBruta?: number;
  taxaConversao?: number;
  deducoes?: number;
  valorBruto?: number;
  valorLiquido?: number;
  percVenda?: number;
  percVendaParcial?: number;
  temFinanceiroServicos: boolean;
  percReex?: number;
  percReexParcial?: number;
  partes: Array<{ pessoaId: string; papel: Papel }>;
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

/**
 * "s/n" e variações NÃO identificam um contrato — vários contratos distintos
 * usam esse mesmo placeholder, então nesses casos a deduplicação passa a ser
 * por CONTEÚDO.
 */
function ehPlaceholder(n: string): boolean {
  return /^s\s*\/?\s*n\.?(º|o)?$/i.test(n) || n.toLowerCase() === "sn" || n === "-";
}

const num = (s?: string): number | undefined => {
  const v = (s ?? "").trim();
  if (!v) return undefined;
  const n = parseNumberBR(v);
  return Number.isFinite(n) ? n : undefined;
};
const dataISO = (s?: string): string | undefined => parseDateISO((s ?? "").trim()) ?? undefined;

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
    return new Map(linhas.map((l) => [l.chave, l.valor] as const));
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
  for (const n of nomesParte) {
    if (n.existenteId) {
      pessoaPorNome.set(n.valor.toLowerCase(), n.existenteId);
      continue;
    }
    const id = novoId("p");
    pessoaPorNome.set(n.valor.toLowerCase(), id);
    pessoasNovas.push([
      id,
      "PJ_BRASILEIRA",
      n.valor,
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
  for (let i = 0; i < pessoasNovas.length; i += 20_000) {
    await bulkInsertRows("pessoas", COLS_PESSOA, pessoasNovas.slice(i, i + 20_000));
  }

  const contratos = new Map<string, ContratoNovo>();
  const porLinhaSa: Array<[string, string]> = [];
  const porLinhaVenda: Array<[string, string]> = [];

  const parteDe = (nome: string | undefined, papel: Papel) => {
    const n = (nome ?? "").trim();
    if (!n) return undefined;
    const pid = pessoaPorNome.get(n.toLowerCase());
    return pid ? { pessoaId: pid, papel } : undefined;
  };

  const comuns = (
    c: Record<string, string>,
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
    const g = (suf: string) => c[`${grp}${suf}`];
    const partes: Array<{ pessoaId: string; papel: Papel }> = [];
    // CONTRATADA/INTERVENIENTE valem para os dois contratos. O CONTRATANTE é o
    // COMPRADOR e pertence SÓ ao contrato de Venda — aplicá-lo também ao de
    // Serviços Artísticos faria o cliente vazar para conexos de reexibição que
    // compartilham o mesmo número de contrato SA.
    if (grp === "contratoVenda") {
      const p = parteDe(c.contratante, "CONTRATANTE");
      if (p) partes.push(p);
    }
    const pc = contratadaId
      ? { pessoaId: contratadaId, papel: "CONTRATADA" as Papel }
      : parteDe(c.contratada, "CONTRATADA");
    if (pc) partes.push(pc);
    const pi = parteDe(c.interveniente, "INTERVENIENTE");
    if (pi) partes.push(pi);
    return {
      inicioVigencia: dataISO(g("InicioVigencia")),
      terminoVigencia: dataISO(g("TerminoVigencia")),
      // Data de assinatura e Moeda são atributos do CONTRATO e a planilha traz
      // uma coluna só de cada — os dois contratos que a linha possa criar (SA e
      // Venda) recebem o mesmo valor. Por isso nenhum dos dois usa `g()`, que
      // prefixaria com o grupo e procuraria uma coluna que não existe.
      dataAssinatura: dataISO(c.dataAssinatura),
      moedaId: moedas.get((c.moeda ?? "").trim().toLowerCase()),
      // Índice de reajuste pertence SÓ ao contrato de Serviços Artísticos —
      // contrato de Venda não reajusta por índice. Mesma lógica do CONTRATANTE
      // acima: campo que não é do tipo não é lido, nem que a planilha traga a
      // coluna à mão.
      indiceId:
        grp === "contratoSa" ? indices.get((g("Indice") ?? "").trim().toLowerCase()) : undefined,
      paisId: paises.get((g("Pais") ?? "").trim().toLowerCase()),
      observacoes: (g("Observacoes") ?? "").trim() || undefined,
      partes,
    };
  };

  /** Completa um contrato do lote sem sobrescrever valor já presente. */
  const mesclar = (alvo: ContratoNovo, ex: Comuns, extra: Partial<ContratoNovo>) => {
    if (extra.temFinanceiroServicos) {
      // `||` (e não `??`) reproduz o original: um 0 cede lugar a um valor real.
      alvo.percReex = alvo.percReex || extra.percReex || 0;
      alvo.percReexParcial = alvo.percReexParcial ?? extra.percReexParcial;
      alvo.temFinanceiroServicos = true;
    }
    if (extra.temFinanceiroVenda && !alvo.temFinanceiroVenda) {
      alvo.temFinanceiroVenda = true;
      alvo.vendaBruta = extra.vendaBruta;
      alvo.taxaConversao = extra.taxaConversao;
      alvo.deducoes = extra.deducoes;
      alvo.valorBruto = extra.valorBruto;
      alvo.valorLiquido = extra.valorLiquido;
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
    if (ex.partes.length && !alvo.partes.length) alvo.partes = ex.partes;
  };

  /** Número real identifica o contrato; placeholder deduplica por conteúdo. */
  const chaveDe = (tipo: TipoContrato, numero: string, ex: Comuns, extra: Partial<ContratoNovo>) =>
    ehPlaceholder(numero)
      ? `${tipo}|@conteudo|` +
        JSON.stringify({
          i: extra.instrumento ?? "",
          s: extra.suseLicenciamento ?? "",
          iv: ex.inicioVigencia ?? "",
          tv: ex.terminoVigencia ?? "",
          da: ex.dataAssinatura ?? "",
          m: ex.moedaId ?? "",
          p: ex.paisId ?? "",
          ir: ex.indiceId ?? "",
          fv: extra.temFinanceiroVenda
            ? [
                extra.vendaBruta,
                extra.taxaConversao,
                extra.deducoes,
                extra.percVenda,
                extra.percVendaParcial,
              ]
            : null,
          fs: extra.temFinanceiroServicos ? [extra.percReex, extra.percReexParcial] : null,
        })
      : `${tipo}|${numero.toLowerCase()}`;

  // Contratos JÁ cadastrados, por tipo+número. Só casam com número REAL: um
  // placeholder não identifica um contrato específico.
  const existentes = new Map<string, string>();
  for (const c of await query<{ id: string; tipo_contrato: string; numero_contrato: string }>(
    `select id, tipo_contrato, numero_contrato from contratos`,
  )) {
    const k = `${c.tipo_contrato}|${(c.numero_contrato ?? "").toLowerCase()}`;
    if (!existentes.has(k)) existentes.set(k, c.id);
  }

  const resolver = (
    tipo: TipoContrato,
    numero: string | undefined,
    ex: Comuns,
    extra: Partial<ContratoNovo>,
  ): string | undefined => {
    const n = (numero ?? "").trim();
    if (!n) return undefined;
    if (!ehPlaceholder(n)) {
      const jaExiste = existentes.get(`${tipo}|${n.toLowerCase()}`);
      if (jaExiste) return jaExiste;
    }
    const chave = chaveDe(tipo, n, ex, extra);
    const emLote = contratos.get(chave);
    if (emLote) {
      mesclar(emLote, ex, extra);
      return emLote.id;
    }
    const id = novoId("c");
    contratos.set(chave, {
      id,
      tipo,
      numero: n,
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
      vendaBruta: extra.vendaBruta,
      taxaConversao: extra.taxaConversao,
      deducoes: extra.deducoes,
      valorBruto: extra.valorBruto,
      valorLiquido: extra.valorLiquido,
      percVenda: extra.percVenda,
      percVendaParcial: extra.percVendaParcial,
      temFinanceiroServicos: extra.temFinanceiroServicos ?? false,
      percReex: extra.percReex,
      percReexParcial: extra.percReexParcial,
      partes: ex.partes,
    });
    return id;
  };

  // ── Passe pelas linhas, EM ORDEM ──────────────────────────────────────────
  const LOTE_LEITURA = 20_000;
  for (let offset = 0; ; offset += LOTE_LEITURA) {
    const linhas = await query<{ linha: number; celulas: string; r_empresa_id: string | null }>(
      `select linha, celulas, r_empresa_id from conexos_import_linhas where import_id = @p0
        order by linha offset ${offset} rows fetch next ${LOTE_LEITURA} rows only`,
      [importId],
    );
    if (!linhas.length) break;

    for (const l of linhas) {
      const c = JSON.parse(l.celulas) as Record<string, string>;
      const contratadaId = l.r_empresa_id ?? undefined;

      // Serviços artísticos
      const exSa = comuns(c, "contratoSa", contratadaId);
      const pReex = num(c.contratoSaPercReexibicao);
      const pReexP = num(c.contratoSaPercReexibicaoParcial);
      const saId = resolver("SERVICOS_ARTISTICOS", c.numeroContrato, exSa, {
        suse: c.numeroContratoSUse,
        temFinanceiroServicos: pReex != null || pReexP != null,
        percReex: pReex ?? 0,
        percReexParcial: pReexP,
      });
      if (saId) porLinhaSa.push([String(l.linha), saId]);

      // Venda
      const exV = comuns(c, "contratoVenda", contratadaId);
      const vb = num(c.contratoVendaVendaBruta);
      const tc = num(c.contratoVendaTaxaConversao);
      const ded = num(c.contratoVendaDeducoes);
      const pv = num(c.contratoVendaPercVenda);
      const pvp = num(c.contratoVendaPercVendaParcial);
      let extraVenda: Partial<ContratoNovo> = {
        instrumento: c.contratoVendaInstrumento,
        suseLicenciamento: c.contratoVendaNumeroSUse,
      };
      if ([vb, tc, ded, pv, pvp].some((x) => x != null)) {
        const nomeMoeda = (c.moeda ?? "").trim().toLowerCase();
        const isBRL = nomeMoeda === "brl" || nomeMoeda.includes("real");
        const bruto = calcValorBruto(vb ?? 0, tc ?? 0, isBRL);
        extraVenda = {
          ...extraVenda,
          temFinanceiroVenda: true,
          vendaBruta: vb ?? 0,
          taxaConversao: tc ?? 0,
          deducoes: ded ?? 0,
          valorBruto: bruto,
          valorLiquido: calcValorLiquido(bruto, ded ?? 0),
          percVenda: pv ?? 0,
          percVendaParcial: pvp,
        };
      }
      const vendaId = resolver("VENDA", c.contratoVendaInstrumento, exV, extraVenda);
      if (vendaId) porLinhaVenda.push([String(l.linha), vendaId]);
    }
  }

  // ── Persistência ──────────────────────────────────────────────────────────
  const novos = [...contratos.values()];
  const linhasContrato = novos.map((c) => [
    c.id,
    c.tipo,
    c.numero,
    c.instrumento ?? null,
    c.suseLicenciamento ?? null,
    c.suse ?? null,
    c.inicioVigencia,
    c.terminoVigencia,
    c.dataAssinatura,
    c.observacoes ?? null,
    "ATIVO",
    c.indiceId ?? null,
    c.moedaId,
    c.paisId ?? null,
    c.vendaBruta ?? null,
    c.taxaConversao ?? null,
    c.deducoes ?? null,
    c.valorBruto ?? null,
    c.valorLiquido ?? null,
    c.percVenda ?? null,
    c.percVendaParcial ?? null,
    c.percReex ?? null,
    c.percReexParcial ?? null,
    agora,
    agora,
  ]);
  for (let i = 0; i < linhasContrato.length; i += 10_000) {
    await bulkInsertRows("contratos", COLS_CONTRATO, linhasContrato.slice(i, i + 10_000));
  }

  const linhasParte: unknown[][] = [];
  for (const c of novos)
    for (const p of c.partes) linhasParte.push([novoId("cp"), c.id, p.pessoaId, p.papel]);
  for (let i = 0; i < linhasParte.length; i += 20_000) {
    await bulkInsertRows("contrato_partes", COLS_PARTE, linhasParte.slice(i, i + 20_000));
  }

  // O contrato de Venda não vira coluna da linha: quem o consome é o
  // licenciamento, na etapa de produtos, que lê o mapa direto.
  await gravarMapa(importId, "contratoSaPorLinha", porLinhaSa);
  await gravarMapa(importId, "contratoVendaPorLinha", porLinhaVenda);
  // Só os CRIADOS — os mapas por linha apontam também para contratos que já
  // existiam, então não servem para desfazer a importação.
  await gravarMapa(
    importId,
    "contratoNovo",
    novos.map((c) => [c.id, c.id] as [string, string]),
  );
  await gravarMapa(
    importId,
    "pessoaNova",
    pessoasNovas.map((l) => [String(l[0]), String(l[0])] as [string, string]),
  );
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
