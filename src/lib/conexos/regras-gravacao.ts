/**
 * Regras de gravação de conexos que o SERVIDOR aplica (1.4.31) — puro, sem banco.
 *
 * Um analista do cliente, autenticado, chamou os server functions direto (sem a
 * tela) e gravou o que a grade recusaria: campo que a grade não edita, valor
 * fora do tipo, cópia/estorno montados à mão. A permissão estava certa; faltava
 * o servidor aplicar as regras da tela e parar de confiar no que o navegador
 * calcula. Este arquivo reúne essas regras para poderem ser testadas sem banco
 * (`regras-gravacao.test.ts`):
 *
 *  - a LISTA BRANCA do que a edição de célula grava no próprio conexo, e a
 *    regra de valor de cada campo (data, texto com tamanho, decimal, id);
 *  - as colunas de usuário (`custom_fields`): só chave definida, valor do tipo
 *    da coluna, e MESCLA no JSON gravado em vez de trocá-lo inteiro;
 *  - a montagem da CÓPIA (colar como novas linhas) e do ESTORNO, que moravam no
 *    navegador (`store.ts`) e agora rodam no servidor;
 *  - a montagem das linhas da geração de conexos de um produto, a partir do
 *    elenco e do licenciamento/reexibição GRAVADOS.
 *
 * Só `zod` e `@/lib/decimal`: pode ser lido pela tela sem levar o banco junto.
 */
import { z } from "zod";
import { decimalDoBanco, negarDecimal } from "@/lib/decimal";
import { mesmoValor, type FalhaDeCampo } from "@/lib/validacao/alterados";
import type { Conexo } from "./types";

// ─── Edição de célula: lista branca e regras de valor ────────────────────────

/**
 * O que a grade grava no PRÓPRIO conexo (`gravar-celula.ts`, `saveConexo`) —
 * edição de uma célula, colar um bloco e o Ctrl+Z/Ctrl+Y, que passam pelo mesmo
 * caminho. Nada mais: participante, contratada, favorecido, obra, contrato,
 * licenciamento, reexibição, elenco, origem, datas de criação, complemento e as
 * colunas antigas não mudam por aqui (têm fluxo próprio, com regra própria, ou
 * não mudam nunca). Até a 1.4.30 o patch aceitava as 60 colunas.
 */
export const CAMPOS_EDITAVEIS_NA_GRADE = [
  "customFields",
  "percSobreVenda",
  "percSobreReexibicao",
  "percSobreReexibicaoParcial",
  "papel",
  "funcaoId",
  "origemDespesaId",
  "situacaoPagamentoId",
  "tipoSolicitacaoId",
  "totalMediaAplicacaoPeriodo",
  "totalPagoAplicacaoElenco",
  "vendaBruta",
  "taxaConversao",
  "deducoes",
  "capitulosReexibidos",
  "territorioExibicaoId",
  "dataBaseAtualizacao",
  "observacoes",
  "ordem",
  "dataBase",
  "orcamentoId",
  "aplicacaoInicio",
  "aplicacaoTermino",
  "variacao",
  "mediaUltimas12",
  "valorRetribuicaoMensal",
] as const;
export type CampoEditavelNaGrade = (typeof CAMPOS_EDITAVEIS_NA_GRADE)[number];

/**
 * Campos que apontam para um cadastro de apoio. Vínculo NOVO precisa ser de um
 * registro ATIVO (decisão de 26/11/2026); o que já apontava para um inativo
 * continua gravando. `tabela` é constante do código, nunca vinda do pedido.
 */
export const LOOKUPS_DO_CONEXO = {
  funcaoId: { tabela: "funcoes", rotulo: "Função" },
  origemDespesaId: { tabela: "origem_despesa", rotulo: "Origem da despesa" },
  situacaoPagamentoId: { tabela: "situacoes_pagamento", rotulo: "Situação do pagamento" },
  tipoSolicitacaoId: { tabela: "tipos_solicitacao", rotulo: "Tipo de solicitação" },
  territorioExibicaoId: { tabela: "paises", rotulo: "Território de exibição" },
  orcamentoId: { tabela: "orcamento", rotulo: "Orçamento" },
} as const satisfies Partial<Record<CampoEditavelNaGrade, { tabela: string; rotulo: string }>>;

/** `aaaa-mm-dd` de um dia que existe (31/02 não passa). */
export function ehDataIso(texto: string): boolean {
  const casamento = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!casamento) return false;
  const [ano, mes, dia] = casamento.slice(1).map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return (
    data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia
  );
}

const vazio = z.union([z.literal(""), z.null()]);
/** Data da grade: o seletor e a colagem gravam `aaaa-mm-dd`; vazio limpa. */
const zData = z.union([vazio, z.string().refine(ehDataIso, "data inválida (use aaaa-mm-dd).")]);
/** Decimal como hoje: número (lido do banco, ou conta) ou texto decimal exato. */
const zDecimal = z.union([
  z.number().refine(Number.isFinite, "não é um número."),
  z.string().refine((texto) => decimalDoBanco(texto) !== null, "não é um número."),
  z.null(),
]);
const zTexto = (maximo: number) =>
  z.union([z.null(), z.string().max(maximo, `máximo de ${maximo} caracteres.`)]);
/** Id de cadastro: os ids da casa cabem em NVARCHAR(150). */
const zId = z.union([z.null(), z.literal(""), z.string().max(150, "id inválido.")]);

/** Observações do conexo: NVARCHAR(MAX) no banco, limite do de contrato (2000). */
export const MAX_OBSERVACOES = 2000;

/**
 * A regra de valor de cada campo editável. `papel` e `ordem` são NVARCHAR(150)
 * no banco — passar disso já falhava lá, com uma mensagem que não dizia o campo.
 * `customFields` não está aqui: tem conferência própria (`mesclarCustomFields`).
 */
export const REGRAS_CAMPOS_GRADE: Partial<Record<CampoEditavelNaGrade, z.ZodType>> = {
  percSobreVenda: zDecimal,
  percSobreReexibicao: zDecimal,
  percSobreReexibicaoParcial: zDecimal,
  totalMediaAplicacaoPeriodo: zDecimal,
  totalPagoAplicacaoElenco: zDecimal,
  vendaBruta: zDecimal,
  taxaConversao: zDecimal,
  deducoes: zDecimal,
  capitulosReexibidos: zDecimal,
  variacao: zDecimal,
  mediaUltimas12: zDecimal,
  valorRetribuicaoMensal: zDecimal,
  papel: zTexto(150),
  ordem: zTexto(150),
  observacoes: zTexto(MAX_OBSERVACOES),
  dataBase: zData,
  dataBaseAtualizacao: zData,
  aplicacaoInicio: zData,
  aplicacaoTermino: zData,
  funcaoId: zId,
  origemDespesaId: zId,
  situacaoPagamentoId: zId,
  tipoSolicitacaoId: zId,
  territorioExibicaoId: zId,
  orcamentoId: zId,
};

/** Rótulo de cada campo na recusa — o nome que a pessoa vê na grade. */
export const ROTULOS_CAMPOS_GRADE: Record<CampoEditavelNaGrade, string> = {
  customFields: "Colunas de usuário",
  percSobreVenda: "% sobre venda",
  percSobreReexibicao: "% sobre reexibição",
  percSobreReexibicaoParcial: "% sobre reexibição parcial",
  papel: "Papel",
  funcaoId: "Função",
  origemDespesaId: "Origem da despesa",
  situacaoPagamentoId: "Situação do pagamento",
  tipoSolicitacaoId: "Tipo de solicitação",
  totalMediaAplicacaoPeriodo: "Total/Média - Aplicação",
  totalPagoAplicacaoElenco: "Total pago ao elenco",
  vendaBruta: "Venda bruta",
  taxaConversao: "Taxa de conversão",
  deducoes: "Deduções",
  capitulosReexibidos: "Capítulos reexibidos",
  territorioExibicaoId: "Território de exibição",
  dataBaseAtualizacao: "Data base - atualização",
  observacoes: "Observações",
  ordem: "Ordem",
  dataBase: "Data base",
  orcamentoId: "Orçamento",
  aplicacaoInicio: "Aplicação - início",
  aplicacaoTermino: "Aplicação - término",
  variacao: "Variação",
  mediaUltimas12: "Média últimas 12",
  valorRetribuicaoMensal: "Valor retribuição mensal",
};

// ─── Ctrl+Z: o valor que a edição tinha sobrescrito (1.4.31) ────────────────

/**
 * O pedido declara que `valor` é o que a edição desfeita tinha SOBRESCRITO
 * (`antes`, mandado só pelo Ctrl+Z — ver `use-edicao-celula.ts`)?
 *
 * Decisão de 26/11/2026: o Ctrl+Z pode pôr de volta o que a tela diz que
 * estava lá — um vínculo com cadastro que foi inativado depois, ou um valor da
 * carga que não segue a regra de hoje. Sem isso, desfazer a troca de uma
 * Função inativa (ou de uma data antiga em outro formato) era recusado, e o
 * lote inteiro do Ctrl+Z ia junto.
 *
 * ⚠️ Buraco ACEITO: o `antes` vem do cliente, e o servidor não tem como provar
 * que aquele era mesmo o valor sobrescrito. Uma chamada direta que declare
 * `antes` igual ao `patch` grava um vínculo inativo ou um valor fora da regra
 * de VALOR. Não passa disso: a lista branca, o tipo do campo no schema, o
 * registro existir, a permissão, a trava e a versão continuam valendo. A
 * edição normal (sem `antes`) segue recusando os dois.
 */
export function valorRestaurado(
  antes: Record<string, unknown> | null | undefined,
  campo: string,
  valor: unknown,
): boolean {
  if (!antes || !Object.hasOwn(antes, campo)) return false;
  return mesmoValor(antes[campo], valor);
}

// ─── Colunas de usuário (`custom_fields`) ────────────────────────────────────

/** A definição de uma coluna de usuário, como está em `conexos_colunas_usuario`. */
export interface DefinicaoColunaUsuario {
  tipo: string;
  tamanhoMax: number | null;
  opcoes: string[] | null;
}

/** Texto sem tamanho definido: o padrão do gerenciador para "texto" (255). */
const TAMANHO_TEXTO_PADRAO = 255;

/** `null` quando o valor serve à coluna; a frase da recusa quando não. */
export function conferirValorDeColuna(
  definicao: DefinicaoColunaUsuario,
  valor: unknown,
): string | null {
  const tamanho = definicao.tamanhoMax ?? TAMANHO_TEXTO_PADRAO;
  switch (definicao.tipo) {
    case "numero":
    case "valor":
      return typeof valor === "number" && Number.isFinite(valor) ? null : "não é um número.";
    case "data":
      return typeof valor === "string" && ehDataIso(valor) ? null : "data inválida (aaaa-mm-dd).";
    case "datahora":
      return typeof valor === "string" &&
        ehDataIso(valor.slice(0, 10)) &&
        /^.{10}(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?)?$/.test(valor)
        ? null
        : "data/hora inválida.";
    case "hora":
      return typeof valor === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor)
        ? null
        : "hora inválida (hh:mm).";
    case "checkbox":
      return valor === "Sim" || valor === "Não" ? null : 'use "Sim" ou "Não".';
    case "lista":
      return typeof valor === "string" && (definicao.opcoes ?? []).includes(valor)
        ? null
        : "valor fora das opções da lista.";
    default:
      if (typeof valor !== "string") return "valor inválido.";
      return valor.length > tamanho ? `máximo de ${tamanho} caracteres.` : null;
  }
}

/**
 * Aplica o `customFields` do pedido sobre o JSON gravado (1.4.31).
 *
 * Até a 1.4.30 o servidor trocava o JSON INTEIRO pelo que o navegador mandava —
 * uma chamada com `{}` apagava todas as colunas de usuário do conexo, e uma
 * aba com o JSON velho desfazia o que outra pessoa tinha gravado em outra
 * coluna. Agora:
 *
 *  - chave do pedido com o MESMO valor gravado não é mudança: passa sem
 *    conferência (a tela manda o JSON da linha, com chaves antigas);
 *  - chave que muda precisa ser uma coluna definida, com valor do tipo dela;
 *  - `null` tira a chave; chave AUSENTE do pedido fica como está;
 *  - chave cujo valor é o que o Ctrl+Z declarou estar RESTAURANDO
 *    (`restaurando`, ver `valorRestaurado`) passa sem conferir a definição: é
 *    o valor que estava gravado antes da edição — o legado fora da regra
 *    inclusive (1.4.31).
 */
export function mesclarCustomFields(
  gravado: Record<string, unknown> | null | undefined,
  pedido: Record<string, unknown> | null,
  definicoes: ReadonlyMap<string, DefinicaoColunaUsuario>,
  restaurando?: Record<string, unknown> | null,
): { resultado: Record<string, unknown>; falhas: FalhaDeCampo[]; mudou: boolean } {
  const resultado: Record<string, unknown> = { ...(gravado ?? {}) };
  const falhas: FalhaDeCampo[] = [];
  let mudou = false;
  if (pedido === null) {
    // `customFields: null` inteiro era "apagar todas". A grade nunca manda isso.
    falhas.push({ campo: "customFields", mensagem: "envie as colunas uma a uma." });
    return { resultado, falhas, mudou };
  }
  for (const [chave, valor] of Object.entries(pedido)) {
    if (valor === undefined) continue;
    const antes = resultado[chave];
    if (valor === null ? antes === undefined || antes === null : mesmoValor(antes, valor)) {
      continue;
    }
    const restaurado = valorRestaurado(restaurando, chave, valor);
    const definicao = definicoes.get(chave);
    if (!definicao && !restaurado) {
      falhas.push({ campo: `cf:${chave}`, mensagem: "coluna de usuário inexistente." });
      continue;
    }
    if (valor === null) {
      delete resultado[chave];
      mudou = true;
      continue;
    }
    const problema = definicao && !restaurado ? conferirValorDeColuna(definicao, valor) : null;
    if (problema) {
      falhas.push({ campo: `cf:${chave}`, mensagem: problema });
      continue;
    }
    resultado[chave] = valor;
    mudou = true;
  }
  return { resultado, falhas, mudou };
}

/**
 * Opções de uma coluna "Lista de opções" como vão para o banco (1.4.31): sem
 * espaço nas pontas, sem vazias, sem repetidas, na ordem em que vieram. O teto
 * de quantidade e tamanho fica em `colunas-usuario-actions.ts`.
 */
export function normalizarOpcoes(opcoes: readonly string[] | null | undefined): string[] {
  const vistas = new Set<string>();
  for (const opcao of opcoes ?? []) {
    const limpa = opcao.trim();
    if (limpa) vistas.add(limpa);
  }
  return [...vistas];
}

// ─── Cópia e estorno (moravam em `store.ts`, no navegador) ───────────────────

/**
 * Troca cada campo numérico pelo seu TEXTO exato (`_exatos`), quando o número
 * ainda é o que veio do banco. As colunas são DECIMAL(28,10) e a linha NOVA
 * gravada a partir de `number` sairia arredondada no 16º dígito — a cópia de
 * 1.234.567,1234567891 viraria 1.234.567,1234567892. Campo que foi mudado
 * (estorno, rateio) já não bate com o texto e segue como número: é conta.
 */
export function comValoresExatos(conexo: Conexo): Conexo {
  const exatos = conexo._exatos;
  if (!exatos) return conexo;
  const out: Record<string, unknown> = { ...conexo };
  delete out._exatos;
  for (const [campo, texto] of Object.entries(exatos)) {
    if (typeof out[campo] === "number" && Number(texto) === out[campo]) out[campo] = texto;
  }
  return out as unknown as Conexo;
}

/**
 * Campos de usuário (`custom_fields`) que a cópia NÃO leva — são do pagamento
 * da linha original, como o Número AP e a Data de Solicitação nativos.
 */
export const CAMPOS_USUARIO_NAO_COPIADOS = ["id_data_de_solicitacao", "id_numero_ap"];

function semCamposNaoCopiados(cf: Conexo["customFields"]): Conexo["customFields"] {
  if (!cf) return cf;
  const out = { ...cf };
  for (const campo of CAMPOS_USUARIO_NAO_COPIADOS) delete out[campo];
  return out;
}

/**
 * Colar como novas linhas. Copia o conexo, MENOS o que é do pagamento e da
 * atualização da linha original (pedido do cliente): Situação (e com ela o
 * D.C. Pagos, que é calculado), Data de Solicitação, Número AP, Data Base -
 * Atualização, Variação, Venda Bruta, Deduções, Taxa de Conversão e os campos
 * de usuário ID_:Data de Solicitação e ID_:Número AP. O resultado já vem com o
 * texto exato dos decimais (`comValoresExatos`).
 */
export function montarCopia(original: Conexo, id: string, agora: string): Conexo {
  return comValoresExatos({
    ...original,
    id,
    criadoEm: agora,
    bloqueado: false,
    complementoDeId: undefined,
    motivoComplemento: undefined,
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
    dataBaseAtualizacao: undefined,
    variacao: undefined,
    vendaBruta: undefined,
    deducoes: undefined,
    taxaConversao: undefined,
    customFields: semCamposNaoCopiados(original.customFields),
  });
}

/** Motivo do estorno quando a pessoa não escreve outro. */
export const MOTIVO_ESTORNO_PADRAO = "Estorno por pagamento a maior";

/** Campos que o estorno grava com o SINAL trocado. */
export const CAMPOS_INVERTIDOS_NO_ESTORNO = [
  "baseCalculo",
  "mediaCriacaoDirecao",
  "mediaUltimas12",
  "valorRetribuicaoMensal",
  "totalPagoAplicacao",
  "totalPagoAplicacaoElenco",
  "totalPagarReexibicao",
  "totalPagarVenda",
  "valorPagarReexibicaoDirCriacao",
  "valorPagarReexibicaoElenco",
  "valorPagarVendaDirCriacao",
  "valorPagarVendaElenco",
  "valorAtualizadoReexibicao",
  "valorAtualizadoReexibicaoMesCorrente",
  "valorAtualizadoVenda",
  "valorVariacaoReexibicao",
  "valorVariacaoVenda",
  "dcBruto",
  "dcPagos",
] as const satisfies ReadonlyArray<keyof Conexo>;

/**
 * O estorno de um conexo: cópia complementar (`complementoDeId` = o original)
 * com os valores do pagamento em branco e os financeiros com o sinal trocado —
 * sem conta, sobre o texto exato quando há.
 */
export function montarEstorno(
  original: Conexo,
  id: string,
  agora: string,
  motivo?: string,
): Conexo {
  const inv = (numero: unknown) =>
    typeof numero === "number" && Number.isFinite(numero) ? -numero : numero;
  const invertidos: Record<string, unknown> = {};
  for (const campo of CAMPOS_INVERTIDOS_NO_ESTORNO) invertidos[campo] = inv(original[campo]);
  const estorno = {
    ...original,
    id,
    criadoEm: agora,
    bloqueado: false,
    complementoDeId: original.id,
    motivoComplemento: motivo ?? MOTIVO_ESTORNO_PADRAO,
    situacaoPagamentoId: undefined,
    valorPago: undefined,
    numeroAP: undefined,
    dataSolicitacao: undefined,
    observacoes: `Estorno do conexo ${original.id}. ${motivo ?? ""}`.trim(),
    ...invertidos,
  } as Conexo;
  // Os campos invertidos acima levam o texto exato invertido; os copiados
  // levam o texto exato como está.
  const exatos: Record<string, string> = { ...(original._exatos ?? {}) };
  for (const campo of Object.keys(exatos)) {
    const orig = (original as unknown as Record<string, unknown>)[campo];
    const agoraValor = (estorno as unknown as Record<string, unknown>)[campo];
    if (
      typeof orig === "number" &&
      typeof agoraValor === "number" &&
      agoraValor === -orig &&
      orig !== 0
    ) {
      exatos[campo] = negarDecimal(exatos[campo]);
    }
  }
  return comValoresExatos({ ...estorno, _exatos: exatos });
}

// ─── Geração de conexos de um produto (`substituirConexos`) ──────────────────

/** Um item do elenco como está no banco. */
export interface ElencoGravado {
  id: string;
  contratoId: string | null;
  pessoaId: string | null;
  funcaoId: string | null;
  papel: string | null;
}

/** O licenciamento (venda) ou a reexibição gravados de onde a geração parte. */
export interface FonteDaGeracao {
  id: string;
  orcamentoId: string | null;
  ordem: string | null;
  dataBase: string | null;
  observacoes: string | null;
}

/** Uma linha nova da geração, antes do número, da data e do `conexoSchema`. */
export interface LinhaGerada {
  produtoId: string;
  origem: "VENDA" | "REEXIBICAO";
  contratoId: string | null;
  elencoItemId: string;
  pessoaId: string | null;
  funcaoId: string | null;
  papel: string | null;
  origemDespesaId: string | null;
  licenciamentoId: string | null;
  reexibicaoId: string | null;
  observacoes: string | null;
  ordem: string | null;
  dataBase: string | null;
  orcamentoId: string | null;
}

/**
 * Monta as linhas da geração a partir do que está GRAVADO (1.4.31): o elenco
 * da obra e o licenciamento (venda: um só, ou nenhum) ou as reexibições.
 *
 * Até a 1.4.30 quem montava era o navegador, com o elenco da tela, e o
 * servidor gravava o que viesse. No começo da 1.4.31 o servidor passou a
 * conferir as linhas da tela contra o banco — e o "Gerar" recusava 409 sempre
 * que os dois diferiam num detalhe (o papel com espaço no fim, que o banco
 * grava aparado) ou quando a gravação do produto ainda não tinha chegado.
 * Montando aqui, a divergência deixa de existir por construção, e o navegador
 * manda só ids.
 *
 * Os textos vêm como estão no banco, sem regra de tamanho: a Observação da
 * carga com mais de 2000 caracteres é copiada inteira (a coluna é
 * NVARCHAR(MAX)); o limite de 2000 vale para o que se DIGITA.
 */
export function montarLinhasGeradas(parametros: {
  produtoId: string;
  origem: "VENDA" | "REEXIBICAO";
  elenco: readonly ElencoGravado[];
  fontes: readonly FonteDaGeracao[];
  origemDespesaId: string | null;
}): LinhaGerada[] {
  const { produtoId, origem, elenco, fontes, origemDespesaId } = parametros;
  const linha = (item: ElencoGravado, fonte: FonteDaGeracao | undefined): LinhaGerada => ({
    produtoId,
    origem,
    contratoId: item.contratoId,
    elencoItemId: item.id,
    pessoaId: item.pessoaId,
    funcaoId: item.funcaoId,
    papel: item.papel,
    origemDespesaId,
    licenciamentoId: origem === "VENDA" ? (fonte?.id ?? null) : null,
    reexibicaoId: origem === "REEXIBICAO" ? (fonte?.id ?? null) : null,
    // Ponto de partida: depois de criados, os quatro são de cada conexo (1.4.13).
    observacoes: fonte?.observacoes ?? null,
    ordem: fonte?.ordem ?? null,
    dataBase: fonte?.dataBase ?? null,
    orcamentoId: fonte?.orcamentoId ?? null,
  });
  if (origem === "VENDA") return elenco.map((item) => linha(item, fontes[0]));
  return fontes.flatMap((fonte) => elenco.map((item) => linha(item, fonte)));
}

/**
 * A "Origem da despesa" da geração, pelo nome ("venda", "reexib"), entre os
 * cadastros ATIVOS: o de nome igual, senão o primeiro que contém o termo. Até
 * a 1.4.30 era a tela que escolhia, na lista inteira — inativos inclusive.
 */
export function escolherOrigemDespesa(
  ativos: readonly { id: string; nome: string }[],
  termo: string,
): string | null {
  const norm = (texto: string) => texto.trim().toLowerCase();
  return (
    ativos.find((item) => norm(item.nome) === termo)?.id ??
    ativos.find((item) => norm(item.nome).includes(termo))?.id ??
    null
  );
}
