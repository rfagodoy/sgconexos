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
import { identificadorSql } from "@/db/identificador";
import type { TipoCadastro } from "@/lib/pessoas/types";
import { sqlParticipantePJ } from "./import-xlsx";

/** Só dígitos — os cadastros guardam CPF/CNPJ mascarados. */
const SO_DIGITOS = (col: string) =>
  `replace(replace(replace(replace(${col}, '.', ''), '-', ''), '/', ''), ' ', '')`;

/**
 * Chaves sob as quais uma pessoa já cadastrada pode ser encontrada. Espelha
 * `existingKeys` de import-xlsx.ts.
 */
const CHAVES_PESSOA = [
  `'nome:' + lower(ltrim(rtrim(pe.nome)))`,
  // Documento só de zeros ("0") não identifica ninguém — ver `documentoValido`.
  `case when pe.tipo_cadastro = 'PJ_BRASILEIRA' and ${SO_DIGITOS("pe.cnpj")} like '%[1-9]%'
        then 'PJ_BRASILEIRA:' + ${SO_DIGITOS("pe.cnpj")} end`,
  `case when pe.tipo_cadastro = 'PF_BRASILEIRA' and ${SO_DIGITOS("pe.cpf")} like '%[1-9]%'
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
  prefixo: "participante" | "contratada";
  /** A chave aparece como Participante em alguma linha (1.4.16). */
  participante: boolean;
  nome: string;
}

/**
 * Devolve as chaves DISTINTAS de pessoa da importação, já com o id existente
 * quando casou. Só as chaves distintas trafegam — e as células vêm da primeira
 * linha de cada chave, que é a mesma regra do `resolveImportPessoa` original
 * (o primeiro a chegar define o cadastro).
 */
/** Sufixos das colunas de cadastro de pessoa (`participanteCpf`, `contratadaCpf`…). */
const CAMPOS_DE_PESSOA = [
  "TipoCadastro",
  "Cnpj",
  "Cpf",
  "NumeroIdentificacao",
  "CodigoSap",
  "Email",
  "DataNascimento",
  "Falecido",
  "TelefoneCelular",
  "TelefoneFixo",
] as const;

/** Os campos que disputam "o valor mais frequente" — os de cadastro e o nome. */
const CAMPOS_MODA = [...CAMPOS_DE_PESSOA, "Nome"] as const;

export async function chavesDePessoa(importId: string): Promise<PessoaChave[]> {
  const jsonDe = (prefixo: string) =>
    CAMPOS_DE_PESSOA.map(
      (sufixo) => `JSON_VALUE(l.celulas, '$.${prefixo}${sufixo}') as f_${sufixo}`,
    ).join(",\n");

  const linhas = await query<{
    chave: string;
    prefixo: string;
    nome: string;
    participa: number;
    celulas: string;
    existente_id: string | null;
    [campo: `m_${string}`]: string | null;
  }>(
    // Um lote com tabela temporária: os campos saem do JSON UMA vez, para uma
    // tabela estreita, e tudo o mais trabalha sobre ela. `ordem` junta a linha
    // e o prefixo (participante antes de contratada na mesma linha) num número
    // só, único por chave.
    `set nocount on;
     drop table if exists #pc;
     select chave, prefixo, nome, linha * 2 + case prefixo when 'participante' then 0 else 1 end as ordem,
            f_Nome, ${CAMPOS_DE_PESSOA.map((sufixo) => `f_${sufixo}`).join(", ")}
       into #pc
       from (
         select l.participante_chave as chave, 'participante' as prefixo,
                l.participante as nome, l.linha, ltrim(rtrim(l.participante)) as f_Nome,
                ${jsonDe("participante")}
           from conexos_import_linhas l
          where l.import_id = @p0 and l.participante_chave is not null
            -- Participante PJ (1.4.16): a linha fica de fora, e a pessoa dela
            -- não é criada nem tem o cadastro alterado por ela.
            and not ${sqlParticipantePJ("l")}
         union all
         select l.empresa_chave, 'contratada', l.empresa_contratada, l.linha,
                ltrim(rtrim(l.empresa_contratada)),
                ${jsonDe("contratada")}
           from conexos_import_linhas l
          where l.import_id = @p0 and l.empresa_chave is not null
       ) x;

     with longo as (
       select c.chave, c.ordem, v.campo, v.valor
         from #pc c
        cross apply (values ${CAMPOS_MODA.map((sufixo) => `('${sufixo}', c.f_${sufixo})`).join(", ")}) v(campo, valor)
     ),
     contagem as (
       -- Quantas linhas trazem cada valor: com a pessoa aparecendo com dados
       -- diferentes (duas datas de nascimento para o mesmo CPF), fica o valor
       -- PREENCHIDO (no documento, diferente de "0") que aparece em MAIS
       -- linhas; no empate, o da primeira. Decisão da 1.1.6.
       --
       -- Um agrupamento só para os 11 campos. Até a 1.2.3 eram 22 janelas
       -- (contagem + escolha por campo), cada uma uma ordenação de todas as
       -- linhas da carga: 167 mil linhas levavam minutos e estouravam os 300 s.
       select chave, campo, valor, count(*) as n, min(ordem) as ordem
         from longo
        group by chave, campo, valor
     ),
     escolha as (
       select chave, campo, ordem,
              row_number() over (partition by chave, campo order by
                case when nullif(ltrim(rtrim(valor)), '') is not null
                      and (campo not in ('Cnpj', 'Cpf') or ${SO_DIGITOS("valor")} like '%[1-9]%')
                     then 0 else 1 end,
                n desc, ordem) as rn
         from contagem
     ),
     modas as (
       -- O valor volta da LINHA que o escolheu (chave + ordem), e não do
       -- agrupamento: o agrupamento junta "Ana@x.com" e "ana@x.com" (a
       -- comparação ignora caixa), e a grafia que vale é a da primeira linha.
       select e.chave,
              ${CAMPOS_MODA.map((sufixo) => `max(case when e.campo = '${sufixo}' then c.f_${sufixo} end) as m_${sufixo}`).join(",\n")}
         from escolha e
         join #pc c on c.chave = e.chave and c.ordem = e.ordem
        where e.rn = 1
        group by e.chave
     ),
     primeira as (
       select chave, prefixo, nome, ordem, row_number() over (partition by chave order by ordem) as rn,
              max(case when prefixo = 'participante' then 1 else 0 end) over (partition by chave) as participa
         from #pc
     ),
     -- Cada chave sob a qual uma pessoa já cadastrada pode ser achada, com o
     -- menor id quando mais de uma casa (o mesmo "top 1 ... order by id" de
     -- antes). Calculado UMA vez e casado por hash: a subconsulta correlata que
     -- havia aqui varria o cadastro inteiro para cada chave da planilha.
     existentes as (
       select v.chave, min(pe.id) as id
         from pessoas pe
        cross apply (values ${CHAVES_PESSOA.map((chave) => `(${chave})`).join(", ")}) v(chave)
        where v.chave is not null
        group by v.chave
     )
     select p.chave, p.prefixo, p.nome, p.participa, l.celulas, e.id as existente_id,
            ${CAMPOS_MODA.map((sufixo) => `m.m_${sufixo}`).join(", ")}
       from primeira p
       join modas m on m.chave = p.chave
       -- As células (o JSON da linha inteira) só entram aqui, na linha escolhida.
       join conexos_import_linhas l on l.import_id = @p0 and l.linha = p.ordem / 2
       left join existentes e on e.chave = p.chave
      where p.rn = 1;

     drop table #pc;`,
    [importId],
  );

  return linhas.map((linha) => {
    const prefixo = linha.prefixo as "participante" | "contratada";
    const celulas = JSON.parse(linha.celulas) as Record<string, string>;
    // Cada campo do cadastro vem do valor PREENCHIDO (e, no documento,
    // diferente de "0") que aparece em mais linhas — não da primeira linha da
    // pessoa. Antes a primeira linha decidia tudo: se ela trazia CPF "0" e a
    // décima o CPF certo, ficava o "0".
    for (const suf of CAMPOS_DE_PESSOA) {
      const valor = linha[`m_${suf}`];
      if (typeof valor === "string" && valor.trim()) celulas[`${prefixo}${suf}`] = valor;
    }
    return {
      chave: linha.chave,
      existenteId: linha.existente_id ?? undefined,
      celulas,
      prefixo,
      participante: !!linha.participa,
      nome: (linha.m_Nome as string | null) ?? linha.nome ?? "",
    };
  });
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
    // Mesmo desenho de `chavesDePessoa`: o casamento com o cadastro sai de um
    // agrupamento único (não de uma subconsulta por título) e as células só
    // entram na linha escolhida.
    `with primeira as (
       select l.produto, l.linha, lower(ltrim(rtrim(l.produto))) as chave,
              row_number() over (partition by lower(ltrim(rtrim(l.produto))) order by l.linha) as rn
         from conexos_import_linhas l
        where l.import_id = @p0 and l.produto is not null
     ),
     existentes as (
       select lower(pr.titulo) as chave, min(pr.id) as id
         from produtos pr
        group by lower(pr.titulo)
     )
     select p.produto, l.celulas, e.id as existente_id
       from primeira p
       join conexos_import_linhas l on l.import_id = @p0 and l.linha = p.linha
       left join existentes e on e.chave = p.chave
      where p.rn = 1`,
    [importId],
  );
  return linhas.map((linha) => ({
    titulo: linha.produto,
    existenteId: linha.existente_id ?? undefined,
    celulas: JSON.parse(linha.celulas) as Record<string, string>,
  }));
}

/**
 * Valores DISTINTOS de um conjunto de campos da planilha, já com o id do
 * registro de lookup que casou por nome (quando existe).
 *
 * Os campos vêm do JSON de células, exceto os promovidos a coluna. O SQL Server
 * 2016 exige caminho LITERAL em JSON_VALUE, então os nomes de campo são
 * validados como identificadores antes de entrar no texto — nunca há entrada de
 * usuário aqui, mas a checagem impede que uma coluna nova mal nomeada vire
 * injeção.
 */
export async function valoresDistintosDeLookup(
  importId: string,
  campos: string[],
  tabela: string,
): Promise<Array<{ valor: string; existenteId?: string }>> {
  const PROMOVIDOS: Record<string, string> = {
    funcao: "l.funcao",
    origemDespesa: "l.origem_despesa",
    produto: "l.produto",
  };
  const fontes = campos.map((campo) => {
    if (PROMOVIDOS[campo]) return PROMOVIDOS[campo];
    if (!/^[A-Za-z0-9_]+$/.test(campo)) throw new Error(`Campo inválido para lookup: ${campo}`);
    return `JSON_VALUE(l.celulas, '$.${campo}')`;
  });
  identificadorSql(tabela);

  const uniao = fontes
    .map((fonte) => `select ${fonte} as v from conexos_import_linhas l where l.import_id = @p0`)
    .join(" union ");

  // 1.3.1: o nome casa também com hífen e travessão trocados ("Direção - Base
  // Elenco" do SharePoint × "Direção – Base elenco" do cadastro padrão). Antes a
  // linha ficava ligada a OUTRA função, com outro "Considerar", e o RF007
  // calculava como direção simples (conferência de 25/10/2026, 36 conexos). O
  // nome exato continua valendo primeiro.
  //
  // 1.3.2: a chave sem traço é calculada UMA vez de cada lado e casada por
  // junção. Na 1.3.1 ela era recalculada numa subconsulta por valor — valores ×
  // cadastro inteiro —, e com as partes de contrato contra `pessoas` a carga de
  // 168 mil linhas passou dos 5 minutos de limite no servidor do cliente.
  const semTraco = (texto: string) =>
    `replace(replace(replace(lower(${texto}), nchar(8211), N'-'), nchar(8212), N'-'), nchar(8208), N'-')`;
  return (
    await query<{ valor: string; existente_id: string | null }>(
      `with vals as (${uniao}),
       distintos as (
         select distinct ltrim(rtrim(v.v)) as valor
           from vals v
          where v.v is not null and ltrim(rtrim(v.v)) <> ''
       ),
       cadastro as (
         select k.id, lower(k.nome) as baixo, ${semTraco("k.nome")} as chave
           from ${tabela} k
          where k.nome is not null
       ),
       casados as (
         select d.valor, c.id,
                row_number() over (
                  partition by d.valor
                  order by case when c.baixo = lower(d.valor) then 0 else 1 end, c.id
                ) as rn
           from distintos d
           join cadastro c on c.chave = ${semTraco("d.valor")}
       )
       select d.valor, c.id as existente_id
         from distintos d
         left join casados c on c.valor = d.valor and c.rn = 1`,
      [importId],
    )
  ).map((linha) => ({ valor: linha.valor, existenteId: linha.existente_id ?? undefined }));
}

/**
 * Para cada FUNÇÃO da planilha, o primeiro "Considerar função" informado. Uma
 * função NOVA sem essa classificação cancela a importação (regra do RF007: sem
 * ela o cálculo não sabe se a linha é elenco ou direção).
 */
export async function considerarPorFuncao(importId: string): Promise<Map<string, string>> {
  const linhas = await query<{ funcao: string; considerar: string | null }>(
    `with v as (
       select l.funcao,
              JSON_VALUE(l.celulas, '$.considerarFuncao') as considerar,
              row_number() over (
                partition by lower(ltrim(rtrim(l.funcao)))
                order by case when JSON_VALUE(l.celulas, '$.considerarFuncao') is null then 1 else 0 end,
                         l.linha
              ) as rn
         from conexos_import_linhas l
        where l.import_id = @p0 and l.funcao is not null and ltrim(rtrim(l.funcao)) <> ''
     )
     select funcao, considerar from v where rn = 1`,
    [importId],
  );
  const considerarDaFuncao = new Map<string, string>();
  for (const linha of linhas)
    if (linha.considerar)
      considerarDaFuncao.set(linha.funcao.trim().toLowerCase(), linha.considerar);
  return considerarDaFuncao;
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
