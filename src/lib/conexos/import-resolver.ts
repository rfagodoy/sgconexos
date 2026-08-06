/**
 * Resolução das entidades de uma importação, sobre a área de staging.
 *
 * DESENHO (híbrido, decidido depois de ler o `handleImportConfirm` original):
 *
 * - O casamento contra os cadastros é O(nº de linhas) e vai para o SQL: uma
 *   consulta devolve as CHAVES DISTINTAS já com o id existente ao lado. Para
 *   200 mil linhas isso são ~40 mil chaves distintas, não 200 mil.
 * - A criação/decisão é procedural e DEPENDE DA ORDEM das linhas (a planilha
 *   repete a mesma entidade em várias linhas e um campo pode só aparecer
 *   preenchido numa linha posterior). Essa parte roda em JS, como antes, mas
 *   guardando só os mapas de resolução — que são pequenos.
 * - Os ids resolvidos voltam para `conexos_import_linhas` por UPDATE ... FROM
 *   contra um mapa em tabela, e não linha a linha.
 *
 * Assim a semântica de resolução continua idêntica à da tela, sem nenhuma
 * coleção proporcional ao volume ficar em memória.
 */
import { query, execute, bulkInsertRows, type BulkColumn } from "@/db/client";
import type { TipoCadastro } from "@/lib/pessoas/types";

/** Só dígitos — os cadastros guardam CPF/CNPJ mascarados. */
const SO_DIGITOS = (col: string) =>
  `replace(replace(replace(replace(${col}, '.', ''), '-', ''), '/', ''), ' ', '')`;

/**
 * Chaves sob as quais uma pessoa já cadastrada pode ser encontrada. Espelha
 * `existingKeys` de import-xlsx.ts.
 */
const CHAVES_PESSOA = [
  `'nome:' + lower(ltrim(rtrim(pe.nome)))`,
  `case when pe.tipo_cadastro = 'PJ_BRASILEIRA' and pe.cnpj is not null
        then 'PJ_BRASILEIRA:' + ${SO_DIGITOS("pe.cnpj")} end`,
  `case when pe.tipo_cadastro = 'PF_BRASILEIRA' and pe.cpf is not null
        then 'PF_BRASILEIRA:' + ${SO_DIGITOS("pe.cpf")} end`,
  `case when pe.tipo_cadastro in ('PF_ESTRANGEIRA', 'PJ_ESTRANGEIRA')
             and pe.numero_identificacao is not null
        then pe.tipo_cadastro + ':' + lower(ltrim(rtrim(pe.numero_identificacao))) end`,
];

const COLS_MAPA: BulkColumn[] = [
  { name: "import_id", type: "nvarchar", nullable: false },
  { name: "tipo", type: "nvarchar", nullable: false },
  { name: "chave", type: "nvarchar", nullable: false },
  { name: "valor", type: "nvarchar", nullable: false },
];

/** Grava um mapa chave→id e devolve quantos pares foram gravados. */
export async function gravarMapa(
  importId: string,
  tipo: string,
  pares: Iterable<[string, string]>,
): Promise<number> {
  const linhas: unknown[][] = [];
  for (const [chave, valor] of pares) linhas.push([importId, tipo, chave.slice(0, 350), valor]);
  if (!linhas.length) return 0;
  // Lotes para não montar uma tabela TDS gigante de uma vez.
  for (let i = 0; i < linhas.length; i += 20_000) {
    await bulkInsertRows("conexos_import_mapa", COLS_MAPA, linhas.slice(i, i + 20_000));
  }
  return linhas.length;
}

/** Aplica um mapa já gravado a uma coluna resolvida das linhas. */
export async function aplicarMapa(
  importId: string,
  tipo: string,
  colunaChave: "participante_chave" | "empresa_chave" | "produto" | "funcao",
  colunaDestino: string,
): Promise<number> {
  // `produto` e `funcao` casam por nome em minúsculas; as chaves de pessoa já
  // vêm normalizadas da leitura.
  const chaveExpr =
    colunaChave === "produto" || colunaChave === "funcao"
      ? `lower(ltrim(rtrim(l.${colunaChave})))`
      : `l.${colunaChave}`;
  return await execute(
    `update l set l.${colunaDestino} = m.valor
       from conexos_import_linhas l
       join conexos_import_mapa m
         on m.import_id = l.import_id and m.tipo = @p1 and m.chave = ${chaveExpr}
      where l.import_id = @p0`,
    [importId, tipo],
  );
}

export interface PessoaChave {
  chave: string;
  /** Id da pessoa já cadastrada que casou; ausente = precisa criar. */
  existenteId?: string;
  /** Células da PRIMEIRA linha com essa chave (fonte dos dados do cadastro). */
  celulas: Record<string, string>;
  /** Prefixo das colunas de pessoa nessa linha. */
  prefixo: "participante" | "empresaContratada";
  nome: string;
}

/**
 * Devolve as chaves DISTINTAS de pessoa da importação, já com o id existente
 * quando casou. Só as chaves distintas trafegam — e as células vêm da primeira
 * linha de cada chave, que é a mesma regra do `resolveImportPessoa` original
 * (o primeiro a chegar define o cadastro).
 */
export async function chavesDePessoa(importId: string): Promise<PessoaChave[]> {
  const linhas = await query<{
    chave: string;
    prefixo: string;
    nome: string;
    celulas: string;
    existente_id: string | null;
  }>(
    `with chaves as (
       select l.participante_chave as chave, 'participante' as prefixo,
              l.participante as nome, l.celulas, l.linha
         from conexos_import_linhas l
        where l.import_id = @p0 and l.participante_chave is not null
       union all
       select l.empresa_chave, 'empresaContratada', l.empresa_contratada, l.celulas, l.linha
         from conexos_import_linhas l
        where l.import_id = @p0 and l.empresa_chave is not null
     ),
     primeira as (
       select *, row_number() over (partition by chave order by linha) as rn from chaves
     )
     select p.chave, p.prefixo, p.nome, p.celulas,
            (select top 1 pe.id from pessoas pe
              where p.chave in (${CHAVES_PESSOA.join(", ")})
              order by pe.id) as existente_id
       from primeira p
      where p.rn = 1`,
    [importId],
  );

  return linhas.map((l) => ({
    chave: l.chave,
    existenteId: l.existente_id ?? undefined,
    celulas: JSON.parse(l.celulas) as Record<string, string>,
    prefixo: l.prefixo as "participante" | "empresaContratada",
    nome: l.nome ?? "",
  }));
}

/** Títulos DISTINTOS de produto, já com o id existente quando casou. */
export async function titulosDeProduto(
  importId: string,
): Promise<Array<{ titulo: string; existenteId?: string; celulas: Record<string, string> }>> {
  const linhas = await query<{
    produto: string;
    celulas: string;
    existente_id: string | null;
  }>(
    `with primeira as (
       select l.produto, l.celulas, l.linha,
              row_number() over (partition by lower(ltrim(rtrim(l.produto))) order by l.linha) as rn
         from conexos_import_linhas l
        where l.import_id = @p0 and l.produto is not null
     )
     select p.produto, p.celulas,
            (select top 1 pr.id from produtos pr
              where lower(pr.titulo) = lower(ltrim(rtrim(p.produto))) order by pr.id) as existente_id
       from primeira p
      where p.rn = 1`,
    [importId],
  );
  return linhas.map((l) => ({
    titulo: l.produto,
    existenteId: l.existente_id ?? undefined,
    celulas: JSON.parse(l.celulas) as Record<string, string>,
  }));
}

/** Campos do cadastro de pessoa lidos das células, por prefixo. */
export interface DadosPessoa {
  nome: string;
  tipoCadastro?: TipoCadastro;
  cnpj?: string;
  cpf?: string;
  numeroIdentificacao?: string;
  codigoSap?: string;
  email?: string;
  dataNascimento?: string;
  participanteFalecido?: string;
  telefonesCelular?: string[];
  telefonesFixo?: string[];
}
