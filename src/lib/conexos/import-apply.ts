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
import { bulkInsertRows, query, queryOne, withTransaction, type BulkColumn } from "@/db/client";
import { gravarRastro } from "./import-rastro";
import { identificadorSql } from "@/db/identificador";
import type { CadastroHistorico } from "@/lib/historico/cadastros";
import { executorDireto, registrarVarias } from "@/lib/historico/registrar";
import {
  autorDaCarga,
  fotoDaLinha,
  ORIGEM_IMPORTACAO,
  registrarInclusoesDaCarga,
} from "./import-historico";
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

  for (const chave of chaves) {
    const dados = dadosPessoaDeCelulas(chave.celulas, chave.prefixo, chave.nome);

    if (chave.existenteId) {
      mapa.push([chave.chave, chave.existenteId]);
      // Patch de atualização: só os campos preenchidos.
      const campos: Array<[string, unknown]> = [];
      if (dados.nome) campos.push(["nome", dados.nome]);
      if (dados.tipoCadastro) campos.push(["tipo_cadastro", dados.tipoCadastro]);
      if (dados.cnpj) campos.push(["cnpj", dados.cnpj]);
      if (dados.cpf) campos.push(["cpf", dados.cpf]);
      if (dados.numeroIdentificacao)
        campos.push(["numero_identificacao", dados.numeroIdentificacao]);
      if (dados.codigoSap) campos.push(["codigo_sap", dados.codigoSap]);
      if (dados.email) campos.push(["email", dados.email]);
      if (dados.dataNascimento) campos.push(["data_nascimento", dados.dataNascimento]);
      if (dados.participanteFalecido)
        campos.push(["participante_falecido", dados.participanteFalecido]);
      if (dados.telefonesCelular?.length)
        campos.push(["telefones_celular", JSON.stringify(dados.telefonesCelular)]);
      if (dados.telefonesFixo?.length)
        campos.push(["telefones_fixo", JSON.stringify(dados.telefonesFixo)]);
      if (campos.length) patches.push({ id: chave.existenteId, campos });
      continue;
    }

    const id = novoId("p");
    mapa.push([chave.chave, id]);
    novas.push([
      id,
      // Sem tipo na planilha (nem documento de onde tirá-lo): quem aparece como
      // Participante nasce pessoa física, porque participante é sempre PF
      // (1.4.16). Até a 1.4.15 todos nasciam PJ brasileira, o padrão da tela,
      // e o participante sem CPF virava pessoa jurídica. Só contratada mantém PJ.
      dados.tipoCadastro ?? (chave.participante ? "PF_BRASILEIRA" : "PJ_BRASILEIRA"),
      dados.nome,
      dados.numeroIdentificacao ?? null,
      dados.cnpj ?? null,
      dados.cpf ?? null,
      dados.dataNascimento ?? null,
      dados.participanteFalecido ?? null,
      dados.codigoSap ?? "",
      dados.email ?? "",
      JSON.stringify(dados.telefonesCelular ?? []),
      JSON.stringify(dados.telefonesFixo ?? []),
      "ATIVO",
      agora,
      agora,
    ]);
  }

  // O mapa do que a carga CRIA é gravado ANTES da inclusão (1.4.33). Até a
  // 1.4.32 vinha depois: uma queda entre os dois deixava registros criados
  // que o desfazer não reconhecia como da carga. Mapa de um registro que não
  // chegou a entrar é inofensivo — o desfazer só não acha o que apagar.
  // O mapa `pessoa` (mais abaixo) guarda também quem JÁ existia e não serve
  // para desfazer: apagar por ele destruiria cadastro bom.
  await gravarMapa(
    importId,
    "pessoaNova",
    novas.map((linha) => [String(linha[0]), String(linha[0])] as [string, string]),
  );
  const autor = await autorDaCarga(importId);
  for (let i = 0; i < novas.length; i += 20_000) {
    const bloco = novas.slice(i, i + 20_000);
    await bulkInsertRows("pessoas", COLS_PESSOA, bloco);
    // Histórico logo depois do bloco: ver `import-historico.ts`.
    await registrarInclusoesDaCarga(
      autor,
      "pessoas",
      bloco.map((linha) => ({ id: String(linha[0]), foto: fotoDaLinha(COLS_PESSOA, linha) })),
    );
  }

  // Atualizações: um UPDATE por pessoa que casou e trouxe campo novo. São
  // poucas em relação ao volume (só as pessoas JÁ cadastradas que a planilha
  // completa), então não compensa a complexidade de uma tabela temporária.
  // O valor anterior sai do próprio UPDATE (`output deleted`), sem SELECT a
  // mais, para o histórico (1.4.30); campo trazido igual ao do banco não vira
  // linha de histórico (`registrarVarias` descarta alteração sem diferença).
  //
  // Os UPDATEs e o rastro deles gravam na MESMA transação (1.4.33): até a
  // 1.4.32 o rastro ia para o banco só depois de todas as pessoas, e uma carga
  // interrompida no meio deixava pessoas alteradas sem volta (ver
  // `import-rastro.ts`). Em blocos de `PESSOAS_POR_TRANSACAO`, e não uma
  // transação por pessoa: numa recarga grande quase toda pessoa já cadastrada
  // vira um UPDATE, e abrir e fechar uma transação para cada uma triplicava as
  // idas ao banco.
  const PESSOAS_POR_TRANSACAO = 100;
  const alteradas: Parameters<typeof registrarVarias>[1] = [];
  for (let inicio = 0; inicio < patches.length; inicio += PESSOAS_POR_TRANSACAO) {
    const bloco = patches.slice(inicio, inicio + PESSOAS_POR_TRANSACAO);
    const doBloco = await withTransaction(async (tx) => {
      const rastro: unknown[][] = [];
      const gravadas: Array<{ patch: (typeof bloco)[number]; antes: Record<string, unknown> }> = [];
      for (const patch of bloco) {
        const params: unknown[] = [patch.id];
        const sets = patch.campos.map(([col, val]) => {
          params.push(val);
          return `${col} = @p${params.length - 1}`;
        });
        params.push(agora);
        sets.push(`atualizado_em = @p${params.length - 1}`);
        const [anterior] = await tx.query<Record<string, unknown>>(
          `update pessoas set ${sets.join(", ")}
             output deleted.nome as __nome, ${patch.campos.map(([col]) => `deleted.${col}`).join(", ")}
            where id = @p0`,
          params,
        );
        if (!anterior) continue;
        // Rastro para o DESFAZER (1.4.30): o mesmo de
        // `conexos_import_alteracoes` que a importação de atualização grava,
        // lido por `desfazerAtualizacoes`. Até a 1.4.29 o desfazer não voltava
        // estes campos: a pessoa ficava com o que a carga escreveu. Só o que
        // mudou de fato entra.
        for (const [coluna, valorNovo] of patch.campos) {
          const valorAntes =
            anterior[coluna] instanceof Date
              ? (anterior[coluna] as Date).toISOString()
              : (anterior[coluna] ?? null);
          if (JSON.stringify(valorAntes) === JSON.stringify(valorNovo ?? null)) continue;
          rastro.push([
            importId,
            0,
            "pessoa",
            "pessoas",
            patch.id,
            coluna,
            JSON.stringify(valorAntes),
            JSON.stringify(valorNovo ?? null),
          ]);
        }
        gravadas.push({ patch, antes: anterior });
      }
      await gravarRastro(tx, rastro);
      return gravadas;
    });
    for (const { patch, antes } of doBloco) {
      const { __nome: nomeAntes, ...valoresAntes } = antes;
      alteradas.push({
        autor,
        cadastro: "pessoas",
        registroId: patch.id,
        antes: valoresAntes,
        depois: Object.fromEntries(patch.campos),
        descricao:
          String(patch.campos.find(([col]) => col === "nome")?.[1] ?? nomeAntes ?? "") || null,
        origem: ORIGEM_IMPORTACAO,
      });
    }
    if (alteradas.length >= 200) await registrarVarias(executorDireto, alteradas.splice(0));
  }
  await registrarVarias(executorDireto, alteradas);

  await gravarMapa(importId, "pessoa", mapa);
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
export function mapConsiderar(texto?: string): string | undefined {
  const valor = (texto ?? "").trim().toLowerCase();
  if (!valor) return undefined;
  // "Direção/criação – Base elenco" contém "elenco" E "dire": testar primeiro.
  if (
    valor === "direcao_criacao_base_elenco" ||
    (valor.includes("base") && valor.includes("elenco"))
  )
    return "DIRECAO_CRIACAO_BASE_ELENCO";
  if (valor === "elenco_artistico" || valor.includes("elenco")) return "ELENCO_ARTISTICO";
  if (valor === "direcao_criacao" || valor.includes("dire") || valor.includes("cria"))
    return "DIRECAO_CRIACAO";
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

const LOOKUP_FUNCAO = LOOKUPS.find((lookup) => lookup.tipo === "funcao")!;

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
  ).filter((valor) => !valor.existenteId);
  // O "Considerar" lê o JSON de cada linha (segundos em 50 mil linhas); sem
  // função nova, não há o que classificar — que é o caso comum.
  if (!novas.length) return [];
  const considerar = await considerarPorFuncao(importId);
  return novas
    .filter((valor) => !considerarDaFuncaoNova(considerar, valor.valor))
    .map((valor) => valor.valor);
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
  const autor = await autorDaCarga(importId);
  const considerar = await considerarPorFuncao(importId);
  const funcoesSemConsiderar: string[] = [];

  for (const esp of LOOKUPS) {
    const valores = await valoresDistintosDeLookup(importId, esp.campos, esp.tabela);
    const mapa: Array<[string, string]> = [];
    const novos: unknown[][] = [];

    // Código sequencial continua de onde o cadastro parou.
    let proximo = 0;
    if (esp.codigoAuto && valores.some((valor) => !valor.existenteId)) {
      const resultado = await queryOne<{ maximo: number }>(
        `select max(try_cast(codigo as int)) as maximo from ${identificadorSql(esp.tabela)}`,
      );
      proximo = Number(resultado?.maximo ?? 0);
    }

    for (const valor of valores) {
      const chave = valor.valor.toLowerCase();
      if (valor.existenteId) {
        mapa.push([chave, valor.existenteId]);
        continue;
      }
      if (!esp.criar) continue; // sem correspondência: fica sem vínculo

      let extra: string | null = null;
      if (esp.tipo === "funcao") {
        const cons = considerarDaFuncaoNova(considerar, valor.valor);
        if (!cons) {
          funcoesSemConsiderar.push(valor.valor);
          continue; // não cria; a importação será recusada
        }
        extra = JSON.stringify({ considerar: cons });
      }

      const id = novoId(esp.tipo);
      mapa.push([chave, id]);
      novos.push([
        id,
        esp.codigoAuto ? String(++proximo).padStart(2, "0") : "",
        valor.valor,
        "ATIVO",
        extra,
        agora,
        agora,
      ]);
    }

    if (funcoesSemConsiderar.length) continue; // não grava nada se vai recusar

    if (novos.length) {
      // id → tabela dos lookups CRIADOS, para a importação ser desfazível. O
      // mapa `esp.tipo` inclui os que já existiam e não serve para isso.
      // Gravado ANTES da inclusão (1.4.33): ver a nota em `aplicarPessoas`.
      await gravarMapa(
        importId,
        "lookupNovo",
        novos.map((linha) => [String(linha[0]), esp.tabela] as [string, string]),
      );
      await bulkInsertRows(esp.tabela, COLS_LOOKUP, novos);
      // Histórico logo depois do bulk: ver `import-historico.ts`. A chave do
      // cadastro no histórico é o nome da tabela (`CADASTROS_HISTORICO`).
      await registrarInclusoesDaCarga(
        autor,
        esp.tabela as CadastroHistorico,
        novos.map((linha) => ({ id: String(linha[0]), foto: fotoDaLinha(COLS_LOOKUP, linha) })),
      );
    }
    await gravarMapa(importId, esp.tipo, mapa);
    criados[esp.tipo] = novos.length;
  }

  if (funcoesSemConsiderar.length) return { criados: {}, funcoesSemConsiderar };

  // Só a função tem coluna própria na linha; os demais são lidos do mapa pelas
  // etapas de contratos/produtos.
  await aplicarMapa(importId, "funcao", "funcao", "r_funcao_id");
  return { criados, funcoesSemConsiderar: [] };
}
