/**
 * Os cadastros COMPARTILHADOS da importação — obra, contrato de serviços
 * artísticos, contrato de licenciamento — e os campos da planilha que decidem
 * se uma linha reaproveita um deles ou ganha um próprio (ver
 * `import-variantes.ts`).
 *
 * Cada campo é descrito UMA vez aqui, e daqui saem as duas leituras dele:
 *
 *   - `camposDaLinha`, em JS, para a gravação que percorre as linhas;
 *   - `sqlDoCampo`/`sqlDaAssinatura`, em T-SQL, para a conferência, que agrupa
 *     as combinações no banco em vez de trazer 200 mil linhas para a memória.
 *
 * As duas precisam dar o mesmo resultado, e é por isso que moram juntas.
 *
 * Os PERCENTUAIS não estão aqui: desde a 1.1.5 cada linha guarda o seu como
 * exceção do conexo, e o contrato não precisa se desdobrar por causa deles.
 * Total pago ao elenco (da obra) e Taxa de conversão e Deduções (do
 * licenciamento) saíram na 1.3.0 pelo mesmo motivo: são do conexo. A Venda
 * bruta saiu na 1.4.6 — linhas do mesmo licenciamento com Venda bruta
 * diferente não desdobram mais o contrato.
 */
import { query } from "@/db/client";
import { lerDecimal } from "@/lib/decimal-sql";
import { decimalDoBanco, formatarDecimalBR } from "@/lib/decimal";
import { decimalDaPlanilha, parseDateISO } from "./import";
import { soPreenchidos, type Campos } from "./import-variantes";

type Tipo = "texto" | "nome" | "data" | "decimal";

/**
 * Em qual situação da LINHA o campo vale para este cadastro.
 *
 * "Data de assinatura" e "Moeda" são uma coluna só na planilha e a linha pode
 * ter dois contratos. A data é do contrato de serviços artísticos quando a
 * linha tem um (decisão do Rafael na 1.1.6 — as 352 linhas do licenciamento
 * "187 V 5" traziam a data do contrato de cada participante); a moeda segue a
 * precedência da grade, venda primeiro.
 */
type Quando = "sempre" | "semContratoSa" | "semContratoVenda";

export interface CampoCompartilhado {
  /** Id técnico da coluna na planilha. */
  id: string;
  rotulo: string;
  tipo: Tipo;
  quando?: Quando;
}

export interface CadastroCompartilhado {
  nome: "produto" | "contratoSa" | "contratoVenda";
  /** "a obra", "o contrato"… — para as frases da conferência. */
  artigo: string;
  singular: string;
  plural: string;
  /** Coluna que dá NOME ao cadastro (título, número, instrumento). */
  colunaNome: string;
  campos: CampoCompartilhado[];
}

export const PRODUTO: CadastroCompartilhado = {
  nome: "produto",
  artigo: "a",
  singular: "obra",
  plural: "obras",
  colunaNome: "produto",
  campos: [
    { id: "tipoObra", rotulo: "Tipo de obra", tipo: "nome" },
    { id: "numeroCapitulos", rotulo: "Número de capítulos", tipo: "decimal" },
    { id: "dataInicioGravacao", rotulo: "Gravação - Início", tipo: "data" },
    { id: "dataFimGravacao", rotulo: "Gravação - Término", tipo: "data" },
    { id: "dataInicioExibicao", rotulo: "Exibição Original - Início", tipo: "data" },
    { id: "dataFimExibicao", rotulo: "Exibição Original - Término", tipo: "data" },
  ],
};

export const CONTRATO_SA: CadastroCompartilhado = {
  nome: "contratoSa",
  artigo: "o",
  singular: "contrato de serviços artísticos",
  plural: "contratos de serviços artísticos",
  colunaNome: "numeroContrato",
  campos: [
    { id: "numeroContratoSUse", rotulo: "Cadastro sUse", tipo: "texto" },
    { id: "dataAssinatura", rotulo: "Data de assinatura", tipo: "data" },
    { id: "contratoSaInicioVigencia", rotulo: "Início da vigência", tipo: "data" },
    { id: "contratoSaTerminoVigencia", rotulo: "Término da vigência", tipo: "data" },
    { id: "contratoSaIndice", rotulo: "Índice de reajuste", tipo: "nome" },
    { id: "contratoSaPais", rotulo: "País de origem", tipo: "nome" },
    { id: "contratoSaObservacoes", rotulo: "Observações do contrato", tipo: "texto" },
    { id: "moeda", rotulo: "Moeda", tipo: "nome", quando: "semContratoVenda" },
  ],
};

export const CONTRATO_VENDA: CadastroCompartilhado = {
  nome: "contratoVenda",
  artigo: "o",
  singular: "licenciamento",
  plural: "licenciamentos",
  colunaNome: "contratoVendaInstrumento",
  campos: [
    { id: "contratoVendaNumeroSUse", rotulo: "Cadastro sUse (licenciamento)", tipo: "texto" },
    { id: "dataAssinatura", rotulo: "Data de assinatura", tipo: "data", quando: "semContratoSa" },
    { id: "moeda", rotulo: "Moeda", tipo: "nome" },
    { id: "contratante", rotulo: "Cliente", tipo: "nome" },
    { id: "contratoVendaInicioVigencia", rotulo: "Início da vigência", tipo: "data" },
    { id: "contratoVendaTerminoVigencia", rotulo: "Término da vigência", tipo: "data" },
    { id: "contratoVendaPais", rotulo: "País de origem", tipo: "nome" },
    { id: "contratoVendaObservacoes", rotulo: "Observações do contrato", tipo: "texto" },
    { id: "contratoVendaPercVendaParcial", rotulo: "% sobre venda parcial", tipo: "decimal" },
  ],
};

export const COMPARTILHADOS = [PRODUTO, CONTRATO_SA, CONTRATO_VENDA] as const;

/**
 * "s/n" e variações NÃO identificam um contrato — vários contratos distintos
 * usam esse mesmo marcador. Nesses casos a gravação junta por CONTEÚDO
 * completo, e não há o que desdobrar.
 */
export function ehPlaceholder(nome: string): boolean {
  return /^s\s*\/?\s*n\.?(º|o)?$/i.test(nome) || nome.toLowerCase() === "sn" || nome === "-";
}

// ── Normalização ──────────────────────────────────────────────────────────

/** Valor normalizado de uma célula, ou `null` quando vazia/ilegível. */
export function normalizar(tipo: Tipo, bruto: string | null | undefined): string | null {
  const valor = (bruto ?? "").trim();
  if (!valor) return null;
  switch (tipo) {
    case "texto":
      return valor;
    case "nome":
      return valor.toLowerCase();
    case "data":
      return parseDateISO(valor);
    case "decimal":
      return decimalDaPlanilha(valor);
  }
}

/** Como o valor normalizado aparece na tela e na planilha de inconsistências. */
export function mostrar(tipo: Tipo, normal: string): string {
  if (tipo === "data") return normal.split("-").reverse().join("/");
  if (tipo === "decimal") return formatarDecimalBR(normal, 0, 10);
  return normal;
}

const temValor = (texto: string | undefined) => (texto ?? "").trim() !== "";

/** A linha traz contrato de serviços artísticos? E de licenciamento? */
export function contratosDaLinha(celulas: Record<string, string>) {
  return {
    sa: temValor(celulas.numeroContrato),
    venda: temValor(celulas.contratoVendaInstrumento),
  };
}

function valeNaLinha(quando: Quando | undefined, celulas: Record<string, string>): boolean {
  if (!quando || quando === "sempre") return true;
  const contratos = contratosDaLinha(celulas);
  return quando === "semContratoSa" ? !contratos.sa : !contratos.venda;
}

/** Campos normalizados de uma linha para um cadastro — a versão JS. */
export function camposDaLinha(cad: CadastroCompartilhado, celulas: Record<string, string>): Campos {
  const resultado: Record<string, string | null> = {};
  for (const campo of cad.campos)
    resultado[campo.id] = valeNaLinha(campo.quando, celulas)
      ? normalizar(campo.tipo, celulas[campo.id])
      : null;
  return soPreenchidos(resultado);
}

// ── A mesma leitura, em T-SQL ─────────────────────────────────────────────

/**
 * Células que as consultas abaixo leem de cada linha do staging.
 *
 * Lidas com UM `OPENJSON … WITH` por linha, e não com um `JSON_VALUE` por
 * campo: cada `JSON_VALUE` reinterpreta o JSON inteiro da linha, e com os ~10
 * campos de um contrato a conferência de 1.683 linhas levava 16 s. Com o
 * `OPENJSON` a linha é lida uma vez (medido: 6× mais rápido). `OPENJSON` já é
 * usado nas migrações 011, 013, 015 e 017 — o piso do projeto é o SQL Server
 * 2016.
 */
const CELULAS_LIDAS = [
  ...new Set([
    "numeroContrato",
    "contratoVendaInstrumento",
    ...[PRODUTO, CONTRATO_SA, CONTRATO_VENDA].flatMap((cadastro) =>
      cadastro.campos.map((campo) => campo.id),
    ),
  ]),
];

/** Id técnico que entra no texto do SQL — só identificador passa. */
const ident = (id: string) => {
  if (!/^[A-Za-z0-9_]+$/.test(id)) throw new Error(`Campo inválido: ${id}`);
  return id;
};

/**
 * O FROM das consultas sobre o staging: a linha `l` e as suas células `j`.
 *
 * `nvarchar(4000)`, e não `(max)`: agrupar e calcular hash sobre `max` é
 * tratamento de LOB, e a conferência de 50 mil linhas levava 148 s. 4.000 é o
 * que o `JSON_VALUE` sempre devolveu nestas consultas — nada muda de alcance.
 */
export const FROM_LINHAS =
  `conexos_import_linhas l cross apply openjson(l.celulas) with (` +
  CELULAS_LIDAS.map((id) => `[${ident(id)}] nvarchar(4000) '$.${id}'`).join(", ") +
  `) j`;

/** Célula da planilha, aparada; `null` quando vazia. Aliases: `l` e `j`. */
export const celulaSql = (id: string) => {
  if (!CELULAS_LIDAS.includes(id)) throw new Error(`Célula fora de FROM_LINHAS: ${id}`);
  return `nullif(ltrim(rtrim(j.[${ident(id)}])), '')`;
};

const SA_NA_LINHA = `${celulaSql("numeroContrato")} is not null`;
const VENDA_NA_LINHA = `${celulaSql("contratoVendaInstrumento")} is not null`;

/** O valor BRUTO do campo na linha, respeitando o `quando`. */
export function sqlDoCampo(campo: CampoCompartilhado): string {
  const cel = celulaSql(campo.id);
  if (campo.quando === "semContratoSa") return `case when not (${SA_NA_LINHA}) then ${cel} end`;
  if (campo.quando === "semContratoVenda")
    return `case when not (${VENDA_NA_LINHA}) then ${cel} end`;
  return cel;
}

/**
 * Chave do NOME do cadastro na conferência. A gravação do contrato de serviços
 * artísticos casa pela contratada JÁ RESOLVIDA (id da pessoa), que só existe
 * depois da etapa de pessoas; aqui, antes de gravar nada, vale o nome da
 * contratada — que é o que a identifica na planilha.
 */
export function sqlDaChave(cad: CadastroCompartilhado): string {
  if (cad.nome === "produto") return `nullif(lower(ltrim(rtrim(l.produto))), '')`;
  const nome = `lower(${celulaSql(cad.colunaNome)})`;
  if (cad.nome === "contratoSa")
    return `${nome} + N'|' + lower(isnull(ltrim(rtrim(l.empresa_contratada)), N''))`;
  return nome;
}

/** Nome do cadastro como a planilha escreve (título, número). */
export function sqlDoNome(cad: CadastroCompartilhado): string {
  return cad.nome === "produto" ? "ltrim(rtrim(l.produto))" : celulaSql(cad.colunaNome);
}

/**
 * Impressão digital da COMBINAÇÃO de valores brutos de uma linha (chave +
 * campos). Linhas com a mesma impressão caem sempre no mesmo cadastro — é por
 * ela que a conferência agrupa e a gravação da obra devolve o id às linhas.
 */
export function sqlDaAssinatura(cad: CadastroCompartilhado): string {
  const partes = [
    sqlDaChave(cad),
    ...cad.campos.map((campo) => `isnull(${sqlDoCampo(campo)}, N'')`),
  ];
  return `convert(varchar(64), hashbytes('SHA2_256', ${partes.join(" + nchar(31) + ")}), 2)`;
}

/** Linha de INCLUSÃO: sem ID, ou com um ID que ainda não existe. */
export const SQL_LINHA_DE_INCLUSAO =
  "not exists (select 1 from conexos cx where cx.id = l.conexo_id)";

// ── Cadastros que já estão no banco ───────────────────────────────────────

export interface Existente {
  id: string;
  /** Chave do nome, no mesmo formato de `sqlDaChave`. */
  chave: string;
  campos: Campos;
}

const normalizarValor = (tipo: Tipo, valor: unknown) =>
  valor == null
    ? null
    : tipo === "decimal"
      ? decimalDoBanco(valor)
      : normalizar(tipo, String(valor));

/**
 * Os cadastros do banco com o mesmo NOME dos que a planilha traz, já com os
 * campos normalizados. É contra eles que a linha tenta primeiro (ver
 * `varianteDaLinha`).
 *
 * `porContratadaId`: a chave do contrato de serviços artísticos usa o ID da
 * contratada (gravação) em vez do nome (conferência).
 */
export async function existentesDe(
  importId: string,
  cad: CadastroCompartilhado,
  porContratadaId = false,
): Promise<Existente[]> {
  if (cad.nome === "produto") {
    const linhas = await query<Record<string, unknown>>(
      `select pr.id, lower(ltrim(rtrim(pr.titulo))) as chave, tob.nome as tipoObra,
              ${lerDecimal("pr.numero_capitulos")} as numeroCapitulos,
              pr.data_inicio_gravacao as dataInicioGravacao, pr.data_fim_gravacao as dataFimGravacao,
              pr.data_inicio_exibicao as dataInicioExibicao, pr.data_fim_exibicao as dataFimExibicao
         from produtos pr
         left join tipos_obra tob on tob.id = pr.tipo_obra_id
        where lower(ltrim(rtrim(pr.titulo))) in (
              select lower(ltrim(rtrim(l.produto))) from conexos_import_linhas l
               where l.import_id = @p0 and l.produto is not null)
        order by pr.id`,
      [importId],
    );
    return linhas.map((linha) => montarExistente(cad, linha));
  }

  const sa = cad.nome === "contratoSa";
  const nomes = `select lower(${celulaSql(sa ? "numeroContrato" : "contratoVendaInstrumento")})
                   from ${FROM_LINHAS} where l.import_id = @p0`;
  const parte = (papel: string, col: string) =>
    `(select top 1 ${col} from contrato_partes cp join pessoas pe on pe.id = cp.pessoa_id
       where cp.contrato_id = c.id and cp.papel = '${papel}' order by cp.id)`;
  const linhas = await query<Record<string, unknown>>(
    `select c.id,
            lower(ltrim(rtrim(${sa ? "c.numero_contrato" : "isnull(c.instrumento_licenciamento, c.numero_contrato)"})))
              ${
                sa
                  ? `+ N'|' + isnull(${porContratadaId ? parte("CONTRATADA", "pe.id") : `lower(ltrim(rtrim(${parte("CONTRATADA", "pe.nome")})))`}, N'')`
                  : ""
              } as chave,
            c.numero_contrato_suse as numeroContratoSUse,
            c.numero_contrato_suse_licenciamento as contratoVendaNumeroSUse,
            c.data_assinatura as dataAssinatura,
            c.inicio_vigencia as ${sa ? "contratoSaInicioVigencia" : "contratoVendaInicioVigencia"},
            c.termino_vigencia as ${sa ? "contratoSaTerminoVigencia" : "contratoVendaTerminoVigencia"},
            ir.nome as contratoSaIndice,
            pa.nome as ${sa ? "contratoSaPais" : "contratoVendaPais"},
            c.observacoes as ${sa ? "contratoSaObservacoes" : "contratoVendaObservacoes"},
            mo.nome as moeda,
            ${parte("CONTRATANTE", "pe.nome")} as contratante,
            ${lerDecimal("c.percentual_sobre_venda_parcial")} as contratoVendaPercVendaParcial
       from contratos c
       left join indices_reajuste ir on ir.id = c.indice_reajuste_id
       left join paises pa on pa.id = c.pais_origem_id
       left join moedas mo on mo.id = c.moeda_id
      where c.tipo_contrato = '${sa ? "SERVICOS_ARTISTICOS" : "VENDA"}'
        and lower(ltrim(rtrim(${sa ? "c.numero_contrato" : "isnull(c.instrumento_licenciamento, c.numero_contrato)"}))) in (${nomes})
      order by c.id`,
    [importId],
  );
  return linhas.map((linha) => montarExistente(cad, linha));
}

function montarExistente(cad: CadastroCompartilhado, linha: Record<string, unknown>): Existente {
  const resultado: Record<string, string | null> = {};
  for (const campo of cad.campos) {
    // Os campos que dependem da linha (data de assinatura, moeda) entram
    // sempre: o que decide se a LINHA traz o valor é `camposDaLinha`; aqui é o
    // que o cadastro gravado tem.
    resultado[campo.id] = normalizarValor(campo.tipo, linha[campo.id]);
  }
  return {
    id: String(linha.id),
    chave: String(linha.chave ?? ""),
    campos: soPreenchidos(resultado),
  };
}
