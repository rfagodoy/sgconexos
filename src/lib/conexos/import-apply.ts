/**
 * Aplicação de uma importação a partir da área de staging.
 *
 * Cada etapa cria/atualiza uma entidade e devolve os ids para as linhas por
 * `gravarMapa` + `aplicarMapa`, de modo que a etapa seguinte já encontre tudo
 * resolvido na própria linha. Nenhuma coleção proporcional ao volume da
 * planilha fica em memória: o que circula são as CHAVES DISTINTAS (milhares),
 * não as linhas (centenas de milhares).
 *
 * Espelha a semântica do `handleImportConfirm` que rodava na tela.
 */
import { bulkInsertRows, execute, queryOne, type BulkColumn } from "@/db/client";
import { identificadorSql } from "@/db/identificador";
import { dadosPessoaDeCelulas } from "./import-xlsx";
import {
  chavesDePessoa,
  gravarMapa,
  aplicarMapa,
  valoresDistintosDeLookup,
  considerarPorFuncao,
} from "./import-resolver";

/** Ids no mesmo formato dos gerados pela tela (`genId`). */
let seq = 0;
export function novoId(prefixo: string): string {
  return `${prefixo}-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

/** Colunas de `pessoas` para bulk copy — mesma ordem de PESSOA_INSERT_COLS. */
export const COLS_PESSOA: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "tipo_cadastro", type: "nvarchar", nullable: false },
  { name: "nome", type: "nvarchar", nullable: false },
  { name: "numero_identificacao", type: "nvarchar" },
  { name: "cnpj", type: "nvarchar" },
  { name: "cpf", type: "nvarchar" },
  { name: "data_nascimento", type: "nvarchar" },
  { name: "participante_falecido", type: "nvarchar" },
  { name: "codigo_sap", type: "nvarchar", nullable: false },
  { name: "email", type: "nvarchar", nullable: false },
  { name: "telefones_celular", type: "nvarcharmax", nullable: false },
  { name: "telefones_fixo", type: "nvarcharmax", nullable: false },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];

export interface ResultadoPessoas {
  criadas: number;
  atualizadas: number;
  linhasComParticipante: number;
  linhasComEmpresa: number;
}

/**
 * Resolve as pessoas da importação: cria as que não existem e completa (merge)
 * as que casaram, sem apagar dado bom — só campos PREENCHIDOS na planilha
 * sobrescrevem, que é a regra do `toPessoaPatch` original.
 */
export async function aplicarPessoas(importId: string): Promise<ResultadoPessoas> {
  const chaves = await chavesDePessoa(importId);
  const agora = new Date();

  const novas: unknown[][] = [];
  const mapa: Array<[string, string]> = [];
  const patches: Array<{ id: string; campos: Array<[string, unknown]> }> = [];

  for (const k of chaves) {
    const d = dadosPessoaDeCelulas(k.celulas, k.prefixo, k.nome);

    if (k.existenteId) {
      mapa.push([k.chave, k.existenteId]);
      // Patch de atualização: só os campos preenchidos.
      const campos: Array<[string, unknown]> = [];
      if (d.nome) campos.push(["nome", d.nome]);
      if (d.tipoCadastro) campos.push(["tipo_cadastro", d.tipoCadastro]);
      if (d.cnpj) campos.push(["cnpj", d.cnpj]);
      if (d.cpf) campos.push(["cpf", d.cpf]);
      if (d.numeroIdentificacao) campos.push(["numero_identificacao", d.numeroIdentificacao]);
      if (d.codigoSap) campos.push(["codigo_sap", d.codigoSap]);
      if (d.email) campos.push(["email", d.email]);
      if (d.dataNascimento) campos.push(["data_nascimento", d.dataNascimento]);
      if (d.participanteFalecido) campos.push(["participante_falecido", d.participanteFalecido]);
      if (d.telefonesCelular?.length)
        campos.push(["telefones_celular", JSON.stringify(d.telefonesCelular)]);
      if (d.telefonesFixo?.length) campos.push(["telefones_fixo", JSON.stringify(d.telefonesFixo)]);
      if (campos.length) patches.push({ id: k.existenteId, campos });
      continue;
    }

    const id = novoId("p");
    mapa.push([k.chave, id]);
    novas.push([
      id,
      // Sem tipo na planilha (nem documento de onde tirá-lo): quem aparece como
      // Participante nasce pessoa física, porque participante é sempre PF
      // (1.4.16). Até a 1.4.15 todos nasciam PJ brasileira, o padrão da tela,
      // e o participante sem CPF virava pessoa jurídica. Só contratada mantém PJ.
      d.tipoCadastro ?? (k.participante ? "PF_BRASILEIRA" : "PJ_BRASILEIRA"),
      d.nome,
      d.numeroIdentificacao ?? null,
      d.cnpj ?? null,
      d.cpf ?? null,
      d.dataNascimento ?? null,
      d.participanteFalecido ?? null,
      d.codigoSap ?? "",
      d.email ?? "",
      JSON.stringify(d.telefonesCelular ?? []),
      JSON.stringify(d.telefonesFixo ?? []),
      "ATIVO",
      agora,
      agora,
    ]);
  }

  for (let i = 0; i < novas.length; i += 20_000) {
    await bulkInsertRows("pessoas", COLS_PESSOA, novas.slice(i, i + 20_000));
  }

  // Atualizações: um UPDATE por pessoa que casou e trouxe campo novo. São
  // poucas em relação ao volume (só as pessoas JÁ cadastradas que a planilha
  // completa), então não compensa a complexidade de uma tabela temporária.
  for (const p of patches) {
    const params: unknown[] = [p.id];
    const sets = p.campos.map(([col, val]) => {
      params.push(val);
      return `${col} = @p${params.length - 1}`;
    });
    params.push(agora);
    sets.push(`atualizado_em = @p${params.length - 1}`);
    await execute(`update pessoas set ${sets.join(", ")} where id = @p0`, params);
  }

  await gravarMapa(importId, "pessoa", mapa);
  // Registra o que foi CRIADO (e não apenas resolvido). O mapa `pessoa` guarda
  // também os ids de quem JÁ existia, então ele não serve para desfazer uma
  // importação — apagar por ele destruiria cadastro bom.
  await gravarMapa(
    importId,
    "pessoaNova",
    novas.map((l) => [String(l[0]), String(l[0])] as [string, string]),
  );
  const linhasComParticipante = await aplicarMapa(
    importId,
    "pessoa",
    "participante_chave",
    "r_pessoa_id",
  );
  const linhasComEmpresa = await aplicarMapa(importId, "pessoa", "empresa_chave", "r_empresa_id");

  return {
    criadas: novas.length,
    atualizadas: patches.length,
    linhasComParticipante,
    linhasComEmpresa,
  };
}

// ─── Lookups ─────────────────────────────────────────────────────────────────

/** Todas as tabelas de lookup têm a mesma forma. */
const COLS_LOOKUP: BulkColumn[] = [
  { name: "id", type: "nvarchar", nullable: false },
  { name: "codigo", type: "nvarchar", nullable: false },
  { name: "nome", type: "nvarchar", nullable: false },
  { name: "status", type: "nvarchar", nullable: false },
  { name: "extra", type: "nvarcharmax" },
  { name: "criado_em", type: "datetimeoffset", nullable: false },
  { name: "atualizado_em", type: "datetimeoffset", nullable: false },
];

interface EspecLookup {
  /** Nome do mapa (as etapas seguintes leem por ele). */
  tipo: string;
  tabela: string;
  /** Ids de célula que alimentam este lookup. */
  campos: string[];
  /**
   * `false` = só casa, nunca cria. É o caso do Território de exibição: país é
   * cadastro de código manual, e criar a partir de texto livre da planilha
   * deixaria um país sem código. Sem correspondência, o conexo fica sem
   * território — mesmo comportamento do `matchPaisId` da tela.
   */
  criar: boolean;
  /**
   * `true` = código sequencial de 2 dígitos (stores em modo "auto").
   * `false` = código em branco, como o `create({ nome })` dos stores em modo
   * manual (paises/moedas/indices) já faz hoje. Preservado para não mudar
   * comportamento; não há unique em `codigo`, então não colide.
   */
  codigoAuto: boolean;
}

const LOOKUPS: EspecLookup[] = [
  { tipo: "funcao", tabela: "funcoes", campos: ["funcao"], criar: true, codigoAuto: true },
  { tipo: "tipoObra", tabela: "tipos_obra", campos: ["tipoObra"], criar: true, codigoAuto: true },
  {
    tipo: "orcamento",
    tabela: "orcamento",
    // Coluna unificada: o lado (licenciamento ou reexibição) sai da origem.
    campos: ["orcamento"],
    criar: true,
    codigoAuto: true,
  },
  {
    tipo: "tipoSolicitacao",
    tabela: "tipos_solicitacao",
    campos: ["tipoSolicitacao"],
    criar: true,
    codigoAuto: true,
  },
  {
    tipo: "situacao",
    tabela: "situacoes_pagamento",
    campos: ["situacao"],
    criar: true,
    codigoAuto: true,
  },
  {
    tipo: "origemDespesa",
    tabela: "origem_despesa",
    campos: ["origemDespesa"],
    criar: true,
    codigoAuto: true,
  },
  {
    tipo: "moeda",
    tabela: "moedas",
    // Coluna unificada: moeda é do contrato, não do tipo de contrato.
    campos: ["moeda"],
    criar: true,
    codigoAuto: false,
  },
  {
    tipo: "pais",
    tabela: "paises",
    campos: ["contratoSaPais", "contratoVendaPais"],
    criar: true,
    codigoAuto: false,
  },
  {
    tipo: "indice",
    tabela: "indices_reajuste",
    // Sem "contratoVendaIndice": índice é exclusivo de Serviços Artísticos.
    campos: ["contratoSaIndice", "indiceReajuste"],
    criar: true,
    codigoAuto: false,
  },
  // Território de exibição: mesmo cadastro de países. CRIA desde a 1.1.5, como
  // moeda, país e índice: antes só casava o que já existia, e um território
  // novo ("Record Internacional (EUROPA)", 352 linhas na carga do cliente)
  // deixava o conexo sem território e sem uma linha de aviso.
  {
    tipo: "territorio",
    tabela: "paises",
    campos: ["territorioExibicao"],
    criar: true,
    codigoAuto: false,
  },
];

/** Normaliza "Considerar função" (rótulo ou código) → valor canônico. Espelha
 *  `mapConsiderar` da tela. */
export function mapConsiderar(s?: string): string | undefined {
  const v = (s ?? "").trim().toLowerCase();
  if (!v) return undefined;
  // "Direção/criação – Base elenco" contém "elenco" E "dire": testar primeiro.
  if (v === "direcao_criacao_base_elenco" || (v.includes("base") && v.includes("elenco")))
    return "DIRECAO_CRIACAO_BASE_ELENCO";
  if (v === "elenco_artistico" || v.includes("elenco")) return "ELENCO_ARTISTICO";
  if (v === "direcao_criacao" || v.includes("dire") || v.includes("cria")) return "DIRECAO_CRIACAO";
  return undefined;
}

/**
 * "Considerar função" de uma função NOVA, já normalizado; `undefined` = a
 * planilha não classificou a função (ou escreveu algo irreconhecível), e ela
 * impede a carga. É a regra única: `aplicarLookups` decide por ela, e a
 * conferência (`funcoesNovasSemConsiderar`) também — as duas não podem
 * divergir, senão a tela liberaria uma carga que a aplicação recusa.
 */
export function considerarDaFuncaoNova(
  considerar: Map<string, string>,
  valor: string,
): string | undefined {
  return mapConsiderar(considerar.get(valor.toLowerCase()));
}

const LOOKUP_FUNCAO = LOOKUPS.find((l) => l.tipo === "funcao")!;

/**
 * As funções da planilha que NÃO existem no cadastro e vieram sem "Considerar
 * função" — TODAS, na ordem em que o banco as devolve. Só leitura: é o que a
 * conferência mostra antes de aplicar (1.1.7). Até a 1.1.6 isso só aparecia
 * no Aplicar, uma recusa com até 10 nomes, e o usuário descobria o resto da
 * planilha uma importação por vez.
 */
export async function funcoesNovasSemConsiderar(importId: string): Promise<string[]> {
  const novas = (
    await valoresDistintosDeLookup(importId, LOOKUP_FUNCAO.campos, LOOKUP_FUNCAO.tabela)
  ).filter((v) => !v.existenteId);
  // O "Considerar" lê o JSON de cada linha (segundos em 50 mil linhas); sem
  // função nova, não há o que classificar — que é o caso comum.
  if (!novas.length) return [];
  const considerar = await considerarPorFuncao(importId);
  return novas.filter((v) => !considerarDaFuncaoNova(considerar, v.valor)).map((v) => v.valor);
}

export interface ResultadoLookups {
  criados: Record<string, number>;
  /** Funções novas sem "Considerar função" — impedem a importação. */
  funcoesSemConsiderar: string[];
}

/**
 * Resolve todos os lookups da planilha: casa por nome e cria os que faltam,
 * gravando o mapa nome→id que as etapas de contratos/produtos/conexos leem.
 *
 * Uma função NOVA sem "Considerar função" não é criada: a importação inteira é
 * recusada, como na tela — sem essa classificação o RF007 não sabe se a linha
 * entra como elenco ou como direção.
 */
export async function aplicarLookups(importId: string): Promise<ResultadoLookups> {
  const agora = new Date();
  const criados: Record<string, number> = {};
  const considerar = await considerarPorFuncao(importId);
  const funcoesSemConsiderar: string[] = [];

  for (const esp of LOOKUPS) {
    const valores = await valoresDistintosDeLookup(importId, esp.campos, esp.tabela);
    const mapa: Array<[string, string]> = [];
    const novos: unknown[][] = [];

    // Código sequencial continua de onde o cadastro parou.
    let proximo = 0;
    if (esp.codigoAuto && valores.some((v) => !v.existenteId)) {
      const r = await queryOne<{ maximo: number }>(
        `select max(try_cast(codigo as int)) as maximo from ${identificadorSql(esp.tabela)}`,
      );
      proximo = Number(r?.maximo ?? 0);
    }

    for (const v of valores) {
      const chave = v.valor.toLowerCase();
      if (v.existenteId) {
        mapa.push([chave, v.existenteId]);
        continue;
      }
      if (!esp.criar) continue; // sem correspondência: fica sem vínculo

      let extra: string | null = null;
      if (esp.tipo === "funcao") {
        const cons = considerarDaFuncaoNova(considerar, v.valor);
        if (!cons) {
          funcoesSemConsiderar.push(v.valor);
          continue; // não cria; a importação será recusada
        }
        extra = JSON.stringify({ considerar: cons });
      }

      const id = novoId(esp.tipo);
      mapa.push([chave, id]);
      novos.push([
        id,
        esp.codigoAuto ? String(++proximo).padStart(2, "0") : "",
        v.valor,
        "ATIVO",
        extra,
        agora,
        agora,
      ]);
    }

    if (funcoesSemConsiderar.length) continue; // não grava nada se vai recusar

    if (novos.length) await bulkInsertRows(esp.tabela, COLS_LOOKUP, novos);
    await gravarMapa(importId, esp.tipo, mapa);
    // id → tabela dos lookups CRIADOS, para a importação ser desfazível. O mapa
    // `esp.tipo` inclui os que já existiam e não serve para isso.
    await gravarMapa(
      importId,
      "lookupNovo",
      novos.map((l) => [String(l[0]), esp.tabela] as [string, string]),
    );
    criados[esp.tipo] = novos.length;
  }

  if (funcoesSemConsiderar.length) return { criados: {}, funcoesSemConsiderar };

  // Só a função tem coluna própria na linha; os demais são lidos do mapa pelas
  // etapas de contratos/produtos.
  await aplicarMapa(importId, "funcao", "funcao", "r_funcao_id");
  return { criados, funcoesSemConsiderar: [] };
}
