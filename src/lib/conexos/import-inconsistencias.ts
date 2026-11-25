/**
 * Inconsistências da planilha, para a CONFERÊNCIA da importação (1.1.6).
 *
 * Até a 1.1.5 a conferência devolvia frases corridas com um exemplo de uma
 * linha. Agora cada inconsistência é um item com quatro partes, que a tela
 * mostra e a planilha de inconsistências repete:
 *
 *   - o que está diferente, com as palavras de quem preenche a planilha;
 *   - o que acontece se a carga for confirmada;
 *   - cada valor encontrado e em quais linhas ele aparece;
 *   - a gravidade (vira cadastro separado, confira, ajuste, linha recusada).
 *
 * Os itens de "cadastro separado" usam a MESMA decisão da gravação
 * (`import-variantes.ts` + `import-cadastros.ts`): a tela nunca descreve um
 * resultado diferente do que a carga vai produzir.
 *
 * Nada aqui grava. Tudo é leitura do staging e dos cadastros.
 */
import { getPool, query } from "@/db/client";
import { formatarDecimalBR, multiplicarPor100 } from "@/lib/decimal";
import { decimalDaPlanilha, parseDateISO } from "./import";
import { colunasEscalaresConvertidas, origemBaseDeRotulo, sqlParticipantePJ } from "./import-xlsx";
import { CAMPOS, FIN_VENDA, PCT_DO_CONEXO } from "./import-atualizacao";
import { CAMPOS_RECUSADOS, tiposDeColunasDeUsuario } from "./import-conexos";
import {
  COMPARTILHADOS,
  FROM_LINHAS,
  SQL_LINHA_DE_INCLUSAO,
  camposDaLinha,
  ehPlaceholder,
  existentesDe,
  mostrar,
  sqlDaAssinatura,
  sqlDaChave,
  sqlDoCampo,
  sqlDoNome,
  type CadastroCompartilhado,
} from "./import-cadastros";
import { varianteDaLinha, type Campos, type Variante } from "./import-variantes";

/**
 * `impede` (1.1.7) não é sobre uma linha: enquanto o item existir, a carga
 * INTEIRA não pode ser aplicada — e ele vem também em `bloqueios`. Fica na
 * lista para o usuário ver as linhas junto com todo o resto, numa passada só.
 */
export type Gravidade = "impede" | "desdobra" | "confira" | "ajuste" | "recusa";

export interface ValorDoItem {
  valor: string;
  linhas: number;
  /** As primeiras linhas (número da linha no Excel) em que o valor aparece. */
  exemplos: number[];
  nota?: string;
}

export interface Inconsistencia {
  id: string;
  gravidade: Gravidade;
  /** A frase principal: o que está diferente. */
  titulo: string;
  /**
   * Do que se trata, curto, para a primeira coluna da lista (1.1.12):
   * `Obra "Prova de Amor"`, `ID de conexo excluído`.
   */
  assunto: string;
  /** O que muda, curto, para a segunda coluna da lista (1.1.12). */
  efeito: string;
  /** O que acontece se a carga for confirmada. */
  consequencia: string;
  /** O que a pessoa faz na planilha, em linguagem simples (1.1.12). */
  fazer: string;
  /** Colunas da planilha envolvidas, pelo rótulo. */
  campos: string[];
  /** Quantas linhas da planilha o item envolve. */
  linhas: number;
  /** O que `linhas` conta, quando não são linhas (o arredondamento conta células). */
  unidade?: "células";
  /** Cabeçalho da tabela de valores ("Número de capítulos", "Linha"…). */
  colunaValor?: string;
  valores?: ValorDoItem[];
}

/** O que está errado numa linha e o que fazer — um par por item (1.1.12). */
export interface ProblemaDaLinha {
  /** O `id` do item que marcou a linha — a planilha o numera pelo Resumo (1.1.13). */
  item: string;
  problema: string;
  fazer: string;
}

/**
 * Uma linha da planilha marcada por um ou mais itens — para a exportação.
 *
 * Só entra o que pede correção na linha (1.1.13). Os itens "Nada a fazer"
 * (grafia do nome, coluna calculada preenchida) ficam só no Resumo, e o
 * conflito de dado da pessoa marca só as linhas com o valor DESCARTADO: com
 * isso a carga de 148.784 linhas do cliente vinha com TODAS marcadas, e a
 * planilha "das linhas a corrigir" era o arquivo inteiro.
 */
export interface LinhaMarcada {
  /** Ids técnicos das células a destacar. */
  campos: Set<string>;
  /** Um par por item que marcou a linha, na ordem em que foram marcados. */
  problemas: ProblemaDaLinha[];
}

export interface Analise {
  itens: Inconsistencia[];
  /** Linha da planilha → marcas. Só vem com `comLinhas`. */
  marcadas: Map<number, LinhaMarcada>;
  /** Cadastros que a carga vai CRIAR, já contando os desdobramentos. */
  novos: { produto: number; contratoSa: number; contratoVenda: number };
  /**
   * Linhas que ficam de fora (os itens `recusa`), sem repetir. É o que a tela
   * desconta das inclusões e atualizações (1.1.12): até a 1.1.11 o rodapé
   * dizia "19.128 inclusões" com uma linha recusada.
   */
  linhasRecusadas: number[];
}

const EXEMPLOS = 8;
const fmt = (numero: number) => numero.toLocaleString("pt-BR");

/** Célula com número de série do Excel ("44105") aparece como data. */
function mostrarBruto(tipo: string, valor: string): string {
  if (tipo !== "data") return valor;
  const iso = parseDateISO(valor.trim());
  return iso ? iso.split("-").reverse().join("/") : valor;
}

class Marcador {
  readonly porLinha = new Map<number, LinhaMarcada>();
  constructor(readonly ativo: boolean) {}
  marcar(linha: number, campos: string[], item: string, problema: string, fazer: string) {
    if (!this.ativo) return;
    let marcada = this.porLinha.get(linha);
    if (!marcada) {
      marcada = { campos: new Set(), problemas: [] };
      this.porLinha.set(linha, marcada);
    }
    for (const campo of campos) marcada.campos.add(campo);
    if (!marcada.problemas.some((anterior) => anterior.problema === problema))
      marcada.problemas.push({ item, problema, fazer });
  }
}

// ── Cadastros que se desdobram ────────────────────────────────────────────

interface Combinacao {
  k: string;
  nome: string;
  hh: string;
  bruto: Record<string, string | null>;
  n: number;
  primeira: number;
  /** As primeiras linhas da combinação (até `EXEMPLOS`). */
  exemplos: number[];
}

type Bruta = Record<string, string | number | null> & {
  k: string;
  nome: string;
  hh: string;
  n: number;
  primeira: number;
};

/** Primeiras linhas de cada combinação, que a tela mostra como exemplo. */
const COLUNAS_EXEMPLO = Array.from({ length: EXEMPLOS - 1 }, (_, i) => `e${i + 2}`);

/**
 * As combinações de valores dos TRÊS cadastros, numa leitura só do staging.
 *
 * O `OPENJSON` de cada linha é o que custa (~0,2 ms por linha); fazer uma
 * leitura por cadastro — e outra para achar as linhas de exemplo — lia cada
 * linha seis vezes. Aqui a leitura vai para uma tabela temporária no MESMO
 * lote (a temporária é da conexão, e o pool não garante a mesma conexão entre
 * duas consultas), e dela saem os três agrupamentos, cada um com as primeiras
 * linhas de cada combinação.
 */
async function combinacoesDosCadastros(
  importId: string,
): Promise<Map<CadastroCompartilhado["nome"], Bruta[]>> {
  const cols = COMPARTILHADOS.flatMap((cad, ci) => [
    `${sqlDaChave(cad)} as k${ci}`,
    `${sqlDoNome(cad)} as nome${ci}`,
    `${sqlDaAssinatura(cad)} as hh${ci}`,
    ...cad.campos.map((campo, i) => `${sqlDoCampo(campo)} as c${ci}_${i}`),
  ]);
  const agrupar = (cad: CadastroCompartilhado, ci: number) => `
    select v.k, min(v.nome) as nome, v.hh, count(*) as n, min(v.linha) as primeira,
           ${COLUNAS_EXEMPLO.map((coluna, i) => `min(case when v.rn = ${i + 2} then v.linha end) as ${coluna}`).join(", ")},
           ${cad.campos.map((_, i) => `min(v.c${i}) as c${i}`).join(", ")}
      from (select t.k${ci} as k, t.nome${ci} as nome, t.hh${ci} as hh, t.linha,
                   ${cad.campos.map((_, i) => `t.c${ci}_${i} as c${i}`).join(", ")},
                   row_number() over (partition by t.hh${ci} order by t.linha) as rn
              from #combinacoes t where t.k${ci} is not null) v
     group by v.k, v.hh
     order by min(v.linha);`;
  const pool = await getPool();
  const req = pool.request();
  req.input("p0", importId);
  const resultado = await req.query(`
    set nocount on;
    if object_id('tempdb..#combinacoes') is not null drop table #combinacoes;
    select l.linha, ${cols.join(", ")}
      into #combinacoes
      from ${FROM_LINHAS}
     where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO};
    ${COMPARTILHADOS.map(agrupar).join(" ")}
    drop table #combinacoes;`);
  const sets = resultado.recordsets as unknown as Bruta[][];
  return new Map(COMPARTILHADOS.map((cad, ci) => [cad.nome, sets[ci] ?? []]));
}

/**
 * Para cada cadastro compartilhado: quais nomes vão virar MAIS DE UM cadastro,
 * ou um cadastro novo ao lado de um já existente com o mesmo nome.
 */
async function desdobramentos(
  importId: string,
  cad: CadastroCompartilhado,
  brutas: Bruta[],
  marcador: Marcador,
): Promise<{ itens: Inconsistencia[]; novos: number }> {
  const existentes = new Map<string, Variante<string>[]>();
  for (const existente of await existentesDe(importId, cad)) {
    const lista = existentes.get(existente.chave) ?? [];
    lista.push({ campos: existente.campos, existente: true, dado: existente.id });
    existentes.set(existente.chave, lista);
  }

  // O contrato "s/n" não se desdobra: a gravação já o separa por conteúdo.
  const combinacoes: Combinacao[] = brutas
    .filter((bruta) => cad.nome === "produto" || !ehPlaceholder((bruta.nome ?? "").trim()))
    .map((bruta) => {
      const bruto: Record<string, string | null> = {};
      cad.campos.forEach(
        (campo, i) => (bruto[campo.id] = (bruta[`c${i}`] as string | null) ?? null),
      );
      const exemplos = [bruta.primeira, ...COLUNAS_EXEMPLO.map((coluna) => bruta[coluna])]
        .filter((linha): linha is number => linha != null)
        .map(Number);
      return {
        k: bruta.k,
        nome: (bruta.nome ?? "").trim(),
        hh: bruta.hh,
        bruto,
        n: Number(bruta.n),
        primeira: Number(bruta.primeira),
        exemplos,
      };
    });

  // A mesma decisão da gravação, combinação a combinação, na ordem das linhas.
  type Dado = { id: string; ordem: number };
  const variantes = new Map<string, Variante<Dado>[]>();
  const destino = new Map<string, Variante<Dado>>(); // hh → variante
  const camposDe = new Map<string, Campos>(); // hh → campos da combinação
  let novos = 0;
  const porNome = new Map<string, Combinacao[]>();
  for (const cb of combinacoes) {
    let vs = variantes.get(cb.k);
    if (!vs) {
      vs = (existentes.get(cb.k) ?? []).map((existente, i) => ({
        campos: { ...existente.campos },
        existente: true,
        dado: { id: existente.dado, ordem: i },
      }));
      variantes.set(cb.k, vs);
    }
    const campos = camposDaLinha(cad, cb.bruto as Record<string, string>);
    camposDe.set(cb.hh, campos);
    let variante = varianteDaLinha(vs, campos);
    if (!variante) {
      variante = {
        campos: { ...campos },
        existente: false,
        dado: { id: `novo-${novos}`, ordem: vs.length },
      };
      vs.push(variante);
      novos++;
    }
    destino.set(cb.hh, variante);
    (porNome.get(cb.k) ?? porNome.set(cb.k, []).get(cb.k)!).push(cb);
  }

  // Quais nomes viram mais de um cadastro (ou um novo ao lado de existente).
  const relatar: Array<{
    k: string;
    combos: Combinacao[];
    usadas: Variante<Dado>[];
    existentes: Variante<Dado>[];
  }> = [];
  for (const [chave, combos] of porNome) {
    const usadas = [...new Set(combos.map((combo) => destino.get(combo.hh)!))];
    const existentesDoNome = (variantes.get(chave) ?? []).filter((variante) => variante.existente);
    const criaAoLadoDeExistente =
      existentesDoNome.length > 0 && usadas.some((variante) => !variante.existente);
    if (usadas.length > 1 || criaAoLadoDeExistente)
      relatar.push({ k: chave, combos, usadas, existentes: existentesDoNome });
  }
  if (!relatar.length) return { itens: [], novos };

  // Linhas das combinações relatadas. Para a tela bastam os exemplos, que já
  // vieram no agrupamento; para a planilha de inconsistências são TODAS, e
  // aí vale uma leitura a mais — ela só roda quando alguém pede a planilha.
  const linhasPorHh = new Map<string, number[]>();
  if (marcador.ativo) {
    const hhs = relatar.flatMap((relato) => relato.combos.map((combo) => combo.hh));
    for (const registro of await query<{ hh: string; linha: number }>(
      `select x.hh, x.linha
         from (select ${sqlDaAssinatura(cad)} as hh, l.linha
                 from ${FROM_LINHAS}
                where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO}) x
        where x.hh in (select value from openjson(@p1))
        order by x.linha`,
      [importId, JSON.stringify(hhs)],
    )) {
      (linhasPorHh.get(registro.hh) ?? linhasPorHh.set(registro.hh, []).get(registro.hh)!).push(
        registro.linha,
      );
    }
  } else {
    for (const relato of relatar)
      for (const combo of relato.combos) linhasPorHh.set(combo.hh, combo.exemplos);
  }

  const artigoNovo = cad.artigo === "a" ? "criadas" : "criados";
  const ele = cad.artigo === "a" ? "ela" : "ele";
  const itens: Inconsistencia[] = [];
  for (const relato of relatar) {
    const nome = relato.combos[0].nome;
    // Campos em que as variantes usadas (e as existentes do mesmo nome)
    // realmente discordam — é deles que a frase fala.
    const comparadas = [...new Set([...relato.usadas, ...relato.existentes])];
    const diferentes = cad.campos.filter((campo) => {
      const vals = new Set(
        comparadas
          .map((variante) => variante.campos[campo.id])
          .filter((valor) => valor !== undefined),
      );
      return (
        vals.size > 1 ||
        (vals.size === 1 && comparadas.some((variante) => variante.campos[campo.id] === undefined))
      );
    });
    const rotulos = diferentes.map((campo) => campo.rotulo);
    const lista =
      rotulos.length === 1
        ? `"${rotulos[0]}"`
        : rotulos
            .map((rotulo) => `"${rotulo}"`)
            .join(", ")
            .replace(/, ([^,]*)$/, " e $1");
    const novasAqui = relato.usadas.filter((variante) => !variante.existente).length;
    const linhasDoNome = relato.combos.reduce((soma, combo) => soma + combo.n, 0);
    const Art = cad.artigo.toUpperCase();

    const descricao = (variante: Variante<Dado>) =>
      diferentes
        .map((campo) => {
          const val = variante.campos[campo.id];
          const txt = val === undefined ? "(vazio)" : mostrar(campo.tipo, val);
          return diferentes.length === 1 ? txt : `${campo.rotulo}: ${txt}`;
        })
        .join(" · ");

    const fem = cad.artigo === "a";
    const Singular = cad.singular[0].toUpperCase() + cad.singular.slice(1);
    const assunto = `${Singular} "${nome}"`;
    // Quantas linhas da carga ficam com cada cadastro, para a frase da linha.
    const linhasDaVariante = (variante: Variante<Dado>) =>
      relato.combos
        .filter((combo) => destino.get(combo.hh) === variante)
        .reduce((soma, combo) => soma + combo.n, 0);
    let titulo: string;
    let efeito: string;
    let consequencia: string;
    let fazer: string;
    let problemaBase: string;
    if (relato.usadas.length > 1) {
      const qtd = relato.usadas.length;
      titulo =
        diferentes.length === 1
          ? `${Art} ${cad.singular} "${nome}" aparece com ${qtd} valores diferentes de ${lista}`
          : `${Art} ${cad.singular} "${nome}" aparece com valores diferentes em ${lista}`;
      efeito = `${diferentes.length === 1 ? `${qtd} valores de ${lista}` : `valores diferentes em ${lista}`} → ${qtd} ${cad.plural} com o mesmo nome`;
      const existentesUsadas = relato.usadas.filter((variante) => variante.existente).length;
      consequencia =
        `Serão ${qtd} ${cad.plural} com esse mesmo nome, ${fem ? "uma" : "um"} para cada combinação de valores` +
        (existentesUsadas
          ? ` (${existentesUsadas} já cadastrad${cad.artigo}${existentesUsadas > 1 ? "s" : ""} e ${novasAqui} ${novasAqui === 1 ? artigoNovo.slice(0, -1) : artigoNovo} agora)`
          : `, ${fem ? "todas" : "todos"} ${artigoNovo} agora`) +
        `. Cada conexo fica ligado ${fem ? "à" : "ao"} ${cad.singular} com os valores da sua própria linha.`;
      fazer =
        `Se é ${fem ? "a mesma" : "o mesmo"} ${cad.singular}, use o mesmo valor em todas as linhas. ` +
        `Se são ${cad.plural} diferentes, não precisa mudar nada: o sistema cria ${qtd}.`;
      problemaBase =
        `${Art} ${cad.singular} "${nome}" aparece com ${qtd} valores diferentes de ${lista}: ` +
        relato.usadas
          .map((variante) => {
            const qtdLinhas = linhasDaVariante(variante);
            return `${descricao(variante)} (${fmt(qtdLinhas)} ${qtdLinhas === 1 ? "linha" : "linhas"})`;
          })
          .join(", ")
          .replace(/, ([^,]*)$/, " e $1") +
        ".";
    } else {
      titulo = `${Art} ${cad.singular} "${nome}" já está cadastrad${cad.artigo} com outro valor de ${lista}`;
      efeito = `já existe com outro valor de ${lista} → ${fem ? "nova" : "novo"} ${cad.singular} com o mesmo nome`;
      consequencia = `O cadastro existente não é alterado. Será ${fem ? "criada outra" : "criado outro"} ${cad.singular} "${nome}" com os valores da planilha, e os conexos desta carga ficam ligados a ${ele}.`;
      const doSistema = relato.existentes.map(descricao).join(" / ");
      fazer =
        `Se o valor da planilha é o certo, corrija primeiro no cadastro d${cad.artigo} ${cad.singular}. ` +
        `Se deixar assim, o sistema cria ${fem ? "outra" : "outro"} ${cad.singular} "${nome}".`;
      problemaBase = `${Art} ${cad.singular} "${nome}" já existe no sistema com outro valor de ${lista}: no sistema está ${doSistema}.`;
    }

    // Uma linha da tabela por cadastro resultante; as linhas com a célula
    // vazia, que herdam o valor, aparecem separadas.
    const valores: ValorDoItem[] = [];
    const ordenadas = [...new Set([...relato.existentes, ...relato.usadas])].sort(
      (varianteA, varianteB) => varianteA.dado.ordem - varianteB.dado.ordem,
    );
    ordenadas.forEach((variante, idx) => {
      const combos = relato.combos.filter((combo) => destino.get(combo.hh) === variante);
      // "Herda" = a linha não trazia um valor que o cadastro tem. Se o cadastro
      // também não tem (o sUse vazio do licenciamento 2), não é herança.
      const herda = (combo: Combinacao) =>
        diferentes.some(
          (campo) =>
            variante.campos[campo.id] !== undefined &&
            camposDe.get(combo.hh)![campo.id] === undefined,
        );
      const cheias = combos.filter((combo) => !herda(combo));
      const vazias = combos.filter((combo) => !cheias.includes(combo));
      const exemplosDe = (cs: Combinacao[]) =>
        cs
          .flatMap((combo) => linhasPorHh.get(combo.hh) ?? [])
          .sort((linhaA, linhaB) => linhaA - linhaB)
          .slice(0, EXEMPLOS);
      const posicao = `${cad.singular} ${idx + 1} de ${ordenadas.length}`;
      valores.push({
        valor: descricao(variante),
        linhas: cheias.reduce((soma, combo) => soma + combo.n, 0),
        exemplos: exemplosDe(cheias),
        nota: variante.existente
          ? combos.length
            ? `já cadastrad${cad.artigo} — ${posicao}`
            : `já cadastrad${cad.artigo}, não usad${cad.artigo} por esta carga`
          : posicao,
      });
      if (vazias.length) {
        valores.push({
          valor: "(célula vazia)",
          linhas: vazias.reduce((soma, combo) => soma + combo.n, 0),
          exemplos: exemplosDe(vazias),
          nota: `herda "${descricao(variante)}" — ${posicao}`,
        });
      }
      // Planilha de inconsistências: toda linha envolvida, com o valor dela.
      for (const combo of combos) {
        const campos = diferentes.map((campo) => campo.id);
        const problema =
          `${problemaBase} ` +
          (vazias.includes(combo)
            ? `Esta linha está com a célula vazia e fica com ${descricao(variante)}.`
            : `Esta linha está com ${descricao(variante)}.`);
        for (const linha of linhasPorHh.get(combo.hh) ?? [])
          marcador.marcar(linha, campos, `${cad.nome}:${relato.k}`, problema, fazer);
      }
    });

    itens.push({
      id: `${cad.nome}:${relato.k}`,
      gravidade: "desdobra",
      titulo,
      assunto,
      efeito,
      consequencia,
      fazer,
      campos: rotulos,
      linhas: linhasDoNome,
      colunaValor: diferentes.length === 1 ? rotulos[0] : "Valores",
      valores,
    });
  }
  return { itens, novos };
}

// ── Pessoas com o mesmo documento e dados diferentes ──────────────────────

/** Campos de pessoa comparados. O nome entra como "grafia" quando só muda a caixa. */
const CAMPOS_PESSOA: Array<{ suf: string; rotulo: string; tipo: string }> = [
  { suf: "", rotulo: "Nome", tipo: "texto" },
  { suf: "Cpf", rotulo: "CPF", tipo: "documento" },
  { suf: "Cnpj", rotulo: "CNPJ", tipo: "documento" },
  { suf: "DataNascimento", rotulo: "Data de nascimento", tipo: "data" },
  { suf: "Email", rotulo: "E-mail", tipo: "texto" },
  { suf: "CodigoSap", rotulo: "Fornecedor SAP", tipo: "texto" },
  { suf: "Falecido", rotulo: "Falecido", tipo: "texto" },
  { suf: "NumeroIdentificacao", rotulo: "Nº de identificação", tipo: "texto" },
  { suf: "TelefoneCelular", rotulo: "Telefone celular", tipo: "texto" },
  { suf: "TelefoneFixo", rotulo: "Telefone fixo", tipo: "texto" },
];

/**
 * As linhas de pessoa, uma por (linha da planilha × grupo × campo), com o valor
 * aparado. Um `OPENJSON … WITH` por grupo lê a linha uma vez; o `values`
 * desdobra os campos. Documento só de zeros ("0") conta como vazio, como na
 * importação (`documentoValido`).
 */
function sqlPessoas(): string {
  const grupos = [
    { prefixo: "participante", chave: "l.participante_chave", nome: "l.participante" },
    { prefixo: "contratada", chave: "l.empresa_chave", nome: "l.empresa_contratada" },
  ];
  const outros = CAMPOS_PESSOA.filter((campo) => campo.suf);
  return grupos
    .map(
      (grupo) =>
        `select ${grupo.chave} as chave, N'${grupo.prefixo}' as prefixo, l.linha,
                ltrim(rtrim(${grupo.nome})) as pnome, x.suf, x.valor
           from conexos_import_linhas l
          cross apply openjson(l.celulas) with (${outros
            .map((campo) => `[${campo.suf}] nvarchar(4000) '$.${grupo.prefixo}${campo.suf}'`)
            .join(", ")}) j
          cross apply (values (N'', nullif(ltrim(rtrim(${grupo.nome})), '')), ${outros
            .map((campo) => {
              const cel = `nullif(ltrim(rtrim(j.[${campo.suf}])), '')`;
              const valor =
                campo.tipo === "documento"
                  ? `case when ${cel} like '%[1-9]%' then ${cel} end`
                  : cel;
              return `(N'${campo.suf}', ${valor})`;
            })
            .join(", ")}) x(suf, valor)
          where l.import_id = @p0 and ${grupo.chave} is not null`,
    )
    .join(" union all ");
}

async function pessoasDivergentes(importId: string, marcador: Marcador): Promise<Inconsistencia[]> {
  // A pessoa é identificada pelo documento quando a planilha traz o tipo de
  // cadastro; sem ele, pelo NOME (`dedupKeyDeCelulas`). Nos dois casos, as
  // linhas da mesma chave viram UMA pessoa — é isso que a conferência mostra.
  // A ordem (linha, participante antes da contratada) é o desempate da
  // importação (`chavesDePessoa`).
  const linhas = await query<{
    chave: string;
    prefixo: string;
    suf: string;
    linha: number;
    valor: string;
    pnome: string | null;
  }>(
    `with v as (${sqlPessoas()}),
     d as (select chave, suf from v where valor is not null
            group by chave, suf having count(distinct valor) > 1)
     select v.chave, v.prefixo, v.suf, v.linha, v.valor, v.pnome
       from v join d on d.chave = v.chave and d.suf = v.suf
      where v.valor is not null
      order by v.linha, case v.prefixo when 'participante' then 0 else 1 end`,
    [importId],
  );
  if (!linhas.length) return [];

  type Ocorrencia = { linha: number; prefixo: string };
  // chave|campo → valor → onde aparece (na ordem da planilha)
  const porCampo = new Map<
    string,
    { chave: string; suf: string; valores: Map<string, Ocorrencia[]> }
  >();
  for (const registro of linhas) {
    const id = `${registro.chave}|${registro.suf}`;
    let grupo = porCampo.get(id);
    if (!grupo) {
      grupo = { chave: registro.chave, suf: registro.suf, valores: new Map() };
      porCampo.set(id, grupo);
    }
    const oc = { linha: registro.linha, prefixo: registro.prefixo };
    (
      grupo.valores.get(registro.valor) ??
      grupo.valores.set(registro.valor, []).get(registro.valor)!
    ).push(oc);
  }

  // Nome de cada pessoa, para a frase: o da primeira linha em que aparece.
  const nomeDe = new Map<string, string>();
  for (const registro of linhas)
    if (registro.pnome && !nomeDe.has(registro.chave)) nomeDe.set(registro.chave, registro.pnome);
  const docDe = (chave: string) => {
    const [tipo, doc] = chave.split(":");
    if (tipo === "nome") return "";
    if (tipo === "PF_BRASILEIRA" && /^\d{11}$/.test(doc))
      return `CPF ${doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}`;
    if (tipo === "PJ_BRASILEIRA" && /^\d{14}$/.test(doc))
      return `CNPJ ${doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")}`;
    return `documento ${doc}`;
  };
  const linhasDe = (ocs: Ocorrencia[]) => [...new Set(ocs.map((ocorrencia) => ocorrencia.linha))];

  const itens: Inconsistencia[] = [];
  const grafia: Array<{ nome: string; linhas: number[] }> = [];
  for (const grupo of porCampo.values()) {
    const campo = CAMPOS_PESSOA.find((candidato) => candidato.suf === grupo.suf)!;
    // O que aparece mais vezes fica; no empate, o que aparece primeiro — a
    // mesma regra de `chavesDePessoa`, que é quem grava. O `sort` é estável.
    const valores = [...grupo.valores].sort(
      (entradaA, entradaB) => entradaB[1].length - entradaA[1].length,
    );
    const todas = valores.flatMap(([, ocs]) => ocs);
    const soCaixa = new Set(valores.map(([valor]) => valor.toLowerCase())).size === 1;
    if (!grupo.suf && soCaixa) {
      // Sem marca na planilha das linhas a corrigir (1.1.13): nada muda.
      grafia.push({ nome: valores[0][0], linhas: linhasDe(todas) });
      continue;
    }
    const nome = nomeDe.get(grupo.chave);
    const doc = docDe(grupo.chave);
    const quem = nome ? `"${nome}"${doc ? ` (${doc})` : ""}` : `O ${doc}`;
    const titulo = `${quem} aparece com ${valores.length} valores diferentes de "${campo.rotulo}"`;
    const escolhido = mostrarBruto(campo.tipo, valores[0][0]);
    const fazer = `Se ${valores.length > 2 ? "outro valor" : "o outro valor"} é o certo, corrija em todas as linhas dessa pessoa.`;
    const empate = !!valores[1] && valores[1][1].length === valores[0][1].length;
    const consequencia =
      (doc
        ? `O mesmo documento é sempre a mesma pessoa, então não é criada uma segunda. `
        : `A planilha não traz o tipo de cadastro, então a pessoa é identificada pelo nome: ` +
          `as linhas viram uma pessoa só. `) +
      (empate
        ? `Os valores aparecem o mesmo número de vezes, e fica o que aparece primeiro: "${escolhido}"; `
        : `Fica "${escolhido}", que aparece mais vezes (${fmt(valores[0][1].length)}); `) +
      `${valores.length > 2 ? "os outros são descartados" : "o outro é descartado"}. ` +
      `Corrija na planilha se for o caso.`;
    const onde = (ocs: Ocorrencia[]) => {
      const colunas = [...new Set(ocs.map((ocorrencia) => ocorrencia.prefixo))];
      return colunas.length === 1
        ? ` (coluna de ${colunas[0] === "participante" ? "Participante" : "Contratada"})`
        : "";
    };
    itens.push({
      id: `pessoa:${grupo.chave}:${grupo.suf}`,
      gravidade: "confira",
      titulo,
      assunto: nome ? `"${nome}"` : doc,
      efeito: `${valores.length} valores de ${campo.rotulo} → fica "${escolhido}"`,
      consequencia,
      fazer,
      campos: [campo.rotulo],
      linhas: linhasDe(todas).length,
      colunaValor: campo.rotulo,
      valores: valores.map(([valor, ocs], i) => ({
        valor: mostrarBruto(campo.tipo, valor),
        linhas: linhasDe(ocs).length,
        exemplos: linhasDe(ocs).slice(0, EXEMPLOS),
        nota: (i === 0 ? "fica este" : "descartado") + onde(ocs),
      })),
    });
    // Na planilha, só as linhas com o valor DESCARTADO (1.1.13): a linha que
    // já traz o valor que fica não tem o que corrigir. Até a 1.1.12 eram todas
    // as linhas da pessoa — 162 da mesma atriz por um e-mail diferente.
    for (const [valor, ocs] of valores.slice(1)) {
      const descartado = mostrarBruto(campo.tipo, valor);
      const problema =
        `${quem}: nesta linha ${campo.rotulo} é "${descartado}", mas fica "${escolhido}", ` +
        (empate ? `que aparece primeiro.` : `que aparece em mais linhas.`);
      const fazerNaLinha =
        `Se "${escolhido}" é o certo, troque por ele. Se o certo é "${descartado}", ` +
        `corrija as linhas dessa pessoa que estão com "${escolhido}".`;
      for (const ocorrencia of ocs)
        marcador.marcar(
          ocorrencia.linha,
          [`${ocorrencia.prefixo}${grupo.suf}`],
          `pessoa:${grupo.chave}:${grupo.suf}`,
          problema,
          fazerNaLinha,
        );
    }
  }
  if (grafia.length) {
    const linhasG = [...new Set(grafia.flatMap((item) => item.linhas))];
    itens.push({
      id: "pessoa:grafia",
      gravidade: "confira",
      titulo: `${fmt(grafia.length)} pessoa(s) aparecem com o nome escrito com maiúsculas e minúsculas diferentes`,
      assunto: `${fmt(grafia.length)} ${grafia.length === 1 ? "nome" : "nomes"} com maiúsculas diferentes`,
      efeito: "nada muda: fica a grafia que aparece mais vezes",
      consequencia:
        "Nada muda no resultado: é a mesma pessoa, e fica a grafia que aparece mais vezes. " +
        "O item aparece só para você saber.",
      fazer: "Nada a fazer. Se quiser, padronize a grafia.",
      campos: ["Nome"],
      linhas: linhasG.length,
      colunaValor: "Nome",
      valores: grafia.map((item) => ({
        valor: item.nome,
        linhas: item.linhas.length,
        exemplos: item.linhas.slice(0, EXEMPLOS),
      })),
    });
  }
  return itens;
}

// ── Rótulos das colunas ───────────────────────────────────────────────────

/**
 * Id técnico → rótulo da coluna, do layout gravado na leitura (migração 020).
 * Vazio numa carga anterior à 020: aí as frases usam o padrão de quem chama.
 */
async function rotulosDaCarga(importId: string): Promise<Map<string, string>> {
  const [importacao] = await query<{ colunas: string | null }>(
    `select colunas from conexos_import where id = @p0`,
    [importId],
  );
  const rotulosPorId = new Map<string, string>();
  try {
    for (const coluna of JSON.parse(importacao?.colunas ?? "[]") as Array<{
      id: string;
      rotulo: string;
    }>) {
      if (coluna.id && !rotulosPorId.has(coluna.id))
        rotulosPorId.set(coluna.id, (coluna.rotulo ?? "").trim() || coluna.id);
    }
  } catch {
    // Layout ilegível: fica como a carga antiga, sem rótulos.
  }
  return rotulosPorId;
}

// ── Funções novas sem "Considerar função" ─────────────────────────────────

/**
 * O item das funções que IMPEDEM a carga. A lista vem pronta da conferência
 * (`funcoesNovasSemConsiderar`, a mesma regra de `aplicarLookups`); aqui ela
 * ganha as linhas de cada função — todas, não as 10 primeiras da recusa que o
 * Aplicar devolvia até a 1.1.6.
 */
async function funcoesSemConsiderar(
  importId: string,
  funcoes: string[],
  rotulos: Map<string, string>,
  marcador: Marcador,
): Promise<Inconsistencia> {
  const porFuncao = new Map<string, number[]>();
  for (const registro of await query<{ f: string; linha: number }>(
    `select lower(ltrim(rtrim(l.funcao))) as f, l.linha
       from conexos_import_linhas l
      where l.import_id = @p0
        and lower(ltrim(rtrim(l.funcao))) in (select lower(value) from openjson(@p1))
      order by l.linha`,
    [importId, JSON.stringify(funcoes)],
  )) {
    (porFuncao.get(registro.f) ?? porFuncao.set(registro.f, []).get(registro.f)!).push(
      registro.linha,
    );
  }

  const rf = rotulos.get("funcao") ?? "Função";
  const rc = rotulos.get("considerarFuncao") ?? "Considerar função";
  const todas = new Set<number>();
  const fazer =
    `Preencha "${rc}" (Elenco artístico, Direção-criação ou Direção-criação – Base elenco) ` +
    `em pelo menos uma linha dessa função.`;
  const valores: ValorDoItem[] = funcoes.map((funcao) => {
    const ls = porFuncao.get(funcao.toLowerCase()) ?? [];
    const problema =
      `A função "${funcao}" é nova e não diz se é elenco ou direção. ` +
      `Sem isso, a importação não pode ser feita.`;
    for (const linha of ls) {
      todas.add(linha);
      marcador.marcar(
        linha,
        ["funcao", "considerarFuncao"],
        "funcao-sem-considerar",
        problema,
        fazer,
      );
    }
    return { valor: funcao, linhas: ls.length, exemplos: ls.slice(0, EXEMPLOS) };
  });
  return {
    id: "funcao-sem-considerar",
    gravidade: "impede",
    titulo: `${fmt(funcoes.length)} função(ões) nova(s) sem "${rc}"`,
    assunto: `${fmt(funcoes.length)} ${funcoes.length === 1 ? "função nova" : "funções novas"} sem classificação`,
    efeito: "a importação não pode ser feita",
    fazer,
    consequencia:
      `A carga NÃO pode ser aplicada enquanto houver função nova sem essa classificação: sem ela ` +
      `o cálculo (RF007) não sabe se a linha é de elenco ou de direção/criação. Preencha ` +
      `"${rc}" (Elenco artístico / Direção-criação / Direção-criação – Base elenco) em ao menos ` +
      `uma linha de cada função e importe de novo.`,
    campos: [rf, rc],
    linhas: todas.size,
    colunaValor: rf,
    valores,
  };
}

// ── Valor ilegível e coluna calculada preenchida ──────────────────────────

type TipoConvertido = "numero" | "data";

/**
 * Toda coluna que alguma etapa da aplicação CONVERTE, com o tipo da conversão.
 * Sai das mesmas tabelas que as etapas leem — nada é redeclarado aqui:
 *
 *   - a inclusão do conexo (`camposEscalaresDeCelulas`);
 *   - a atualização (`CAMPOS`, o financeiro da venda e os percentuais);
 *   - obra e contratos (`COMPARTILHADOS`), a data de nascimento da pessoa;
 *   - as colunas de usuário, pelo tipo declarado no gerenciador.
 */
async function colunasConvertidas(): Promise<Map<string, TipoConvertido>> {
  const convertidas = new Map<string, TipoConvertido>();
  const por = (id: string, tipo: TipoConvertido) => {
    if (!convertidas.has(id)) convertidas.set(id, tipo);
  };
  for (const [id, tipo] of Object.entries(colunasEscalaresConvertidas())) por(id, tipo);
  for (const [id, campo] of Object.entries(CAMPOS)) {
    if (campo.tipo === "numero" || campo.tipo === "data") por(id, campo.tipo);
  }
  for (const id of [...Object.keys(FIN_VENDA), ...Object.keys(PCT_DO_CONEXO)]) por(id, "numero");
  for (const cad of COMPARTILHADOS) {
    for (const campo of cad.campos) {
      if (campo.tipo === "data") por(campo.id, "data");
      else if (campo.tipo === "decimal") por(campo.id, "numero");
    }
  }
  por("participanteDataNascimento", "data");
  por("contratadaDataNascimento", "data");
  for (const [nome, tipo] of Object.entries(await tiposDeColunasDeUsuario())) {
    if (tipo === "data" || tipo === "datahora") por(`cf:${nome}`, "data");
    else if (tipo === "numero" || tipo === "valor") por(`cf:${nome}`, "numero");
  }
  return convertidas;
}

/**
 * Filtro BARATO, em T-SQL, das células que certamente convertem — o formato
 * em que a leitura em streaming grava número ("-1234,5") e data (o serial do
 * Excel, "42290"). Ele não decide nada: quem fica de fora dele vai para a
 * MESMA função da aplicação (`decimalDaPlanilha`/`parseDateISO`), em JS. Por
 * isso ele só pode errar para o lado de mandar célula boa para o JS, nunca o
 * contrário — `scripts/verificar-conferencia-completa.ts` confere isso contra
 * as funções. Comparado em BIN2: num collation comum `[0-9]` aceita "²" e "½".
 */
const NUMERO_CERTO = (expressao: string) =>
  // O hífen fica FORA do colchete: `[^0-9,-]` deixava passar "/" e "." — o
  // T-SQL lê ali uma faixa, e "31/12/2020" passava por número certo.
  `(replace(${expressao}, N'-', N'') not like N'%[^0-9,]%' and ${expressao} not like N'%,%,%' and ${expressao} not like N'_%-%'
    and ${expressao} like N'%[0-9]%' and ${expressao} not like N'%,' and ${expressao} not like N',%'
    and ${expressao} not like N'-,%' and charindex(N',', ${expressao} + N',') <= 19)`;
const DATA_CERTA = (expressao: string) =>
  `((${expressao} not like N'%[^0-9,]%' and ${expressao} not like N'%,%,%' and ${expressao} like N'[1-9]%'
     and ${expressao} not like N'%,' and charindex(N',', ${expressao} + N',') between 2 and 7)
    or (${expressao} like N'[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'
        and substring(${expressao}, 6, 2) between N'01' and N'12'
        and substring(${expressao}, 9, 2) between N'01' and N'28'))`;

/** Exportados só para o script de verificação conferir o filtro contra o JS. */
export const SQL_FILTROS_CERTOS = { numero: NUMERO_CERTO, data: DATA_CERTA };

/**
 * Os valores que a aplicação não consegue converter (não é número, data
 * inválida) e as colunas calculadas preenchidas (`CAMPOS_RECUSADOS`). Até a
 * 1.1.6 eles só apareciam depois de aplicar, como pendência.
 *
 * Uma leitura do staging, como `combinacoesDosCadastros`: o `OPENJSON … WITH`
 * lê cada linha uma vez, e para a temporária só vão as células que o filtro
 * barato não garante — mais as calculadas das linhas de inclusão, que são as
 * únicas em que a aplicação as recusa com aviso (a atualização as ignora).
 */
async function celulasIlegiveis(
  importId: string,
  rotulos: Map<string, string>,
  marcador: Marcador,
): Promise<Inconsistencia[]> {
  const tipos = await colunasConvertidas();
  const recusadas = new Set(Object.keys(CAMPOS_RECUSADOS));
  // Só as colunas que a planilha TEM (quando o layout foi gravado), e só id
  // que pode entrar no texto do SQL.
  const alvo = [...tipos].filter(
    ([id]) => (!rotulos.size || rotulos.has(id)) && /^[A-Za-z0-9_:]+$/.test(id),
  );
  if (!alvo.length) return [];

  const expressao = "x.valor";
  const pool = await getPool();
  const req = pool.request();
  req.input("p0", importId);
  const resultado = await req.query(`
    set nocount on;
    if object_id('tempdb..#cel') is not null drop table #cel;
    select l.linha, x.campo, x.valor, x.calc, i.inclusao, f.ok
      into #cel
      from conexos_import_linhas l
      cross apply openjson(l.celulas) with (${alvo
        .map(([id], indice) => `[c${indice}] nvarchar(4000) '$."${id}"'`)
        .join(", ")}) j
      cross apply (select case when exists (select 1 from conexos cx where cx.id = l.conexo_id)
                               then 0 else 1 end as inclusao) i
      cross apply (values ${alvo
        .map(
          ([id, tipo], indice) =>
            `(N'${id}', '${tipo === "numero" ? "n" : "d"}', ${recusadas.has(id) ? 1 : 0}, ` +
            `ltrim(rtrim(j.[c${indice}])) collate Latin1_General_BIN2)`,
        )
        .join(", ")}) x(campo, tipo, calc, valor)
      cross apply (select case when x.tipo = 'n' then case when ${NUMERO_CERTO(expressao)} then 1 else 0 end
                               else case when ${DATA_CERTA(expressao)} then 1 else 0 end end as ok) f
     where l.import_id = @p0 and x.valor <> N''
       and (x.calc = 0 or i.inclusao = 1)
       and (f.ok = 0 or x.calc = 1);
    select linha, campo, valor, calc from #cel where ok = 0 order by linha;
    ${
      marcador.ativo
        ? `select campo, linha, 0 as n from #cel where ok = 1 order by linha;`
        : `select campo, linha, n from (
             select campo, linha, count(*) over (partition by campo) as n,
                    row_number() over (partition by campo order by linha) as rn
               from #cel where ok = 1) v
            where rn <= ${EXEMPLOS} order by linha;`
    }
    select count(distinct linha) as n from #cel where ok = 1;
    select distinct linha from #cel
     where ok = 1 and linha in (select linha from #cel where ok = 0 and calc = 1);
    drop table #cel;`);
  const [candidatas, certas, [total], sobrepostas] = resultado.recordsets as unknown as [
    Array<{ linha: number; campo: string; valor: string; calc: number }>,
    Array<{ campo: string; linha: number; n: number }>,
    Array<{ n: number }>,
    Array<{ linha: number }>,
  ];

  // As candidatas passam pela MESMA conversão da aplicação.
  const ilegiveis = new Map<string, Map<string, number[]>>(); // campo → valor → linhas
  const calculadas = new Map<string, { n: number; linhas: number[] }>(); // campo → linhas
  const linhasCalculadasJs = new Set<number>();
  for (const candidata of candidatas) {
    const texto = (candidata.valor ?? "").trim();
    if (!texto) continue;
    const tipo = tipos.get(candidata.campo);
    const converte =
      tipo === "numero" ? decimalDaPlanilha(texto) !== null : parseDateISO(texto) !== null;
    if (!converte) {
      const porValor =
        ilegiveis.get(candidata.campo) ??
        ilegiveis.set(candidata.campo, new Map()).get(candidata.campo)!;
      (porValor.get(texto) ?? porValor.set(texto, []).get(texto)!).push(candidata.linha);
    } else if (candidata.calc) {
      const contagem =
        calculadas.get(candidata.campo) ??
        calculadas.set(candidata.campo, { n: 0, linhas: [] }).get(candidata.campo)!;
      contagem.n++;
      contagem.linhas.push(candidata.linha);
      linhasCalculadasJs.add(candidata.linha);
    }
  }
  for (const certa of certas) {
    const contagem =
      calculadas.get(certa.campo) ??
      calculadas.set(certa.campo, { n: 0, linhas: [] }).get(certa.campo)!;
    // Com a planilha, `certas` traz todas as linhas e a conta é feita aqui;
    // sem ela, só as primeiras de cada coluna, com o total ao lado.
    contagem.n += marcador.ativo ? 1 : 0;
    contagem.linhas.push(certa.linha);
  }
  if (!marcador.ativo) {
    const nCertas = new Map<string, number>();
    for (const certa of certas) nCertas.set(certa.campo, Number(certa.n));
    for (const [campo, quantidade] of nCertas) calculadas.get(campo)!.n += quantidade;
  }

  const itens: Inconsistencia[] = [];
  const rotulo = (id: string) => rotulos.get(id) ?? id;

  for (const [campo, porValor] of ilegiveis) {
    const tipo = tipos.get(campo)!;
    const linhasDoCampo = [...new Set([...porValor.values()].flat())].sort(
      (linhaA, linhaB) => linhaA - linhaB,
    );
    const nome = rotulo(campo);
    const titulo =
      tipo === "numero"
        ? `${fmt(linhasDoCampo.length)} linha(s) com valor que não é número em "${nome}"`
        : `${fmt(linhasDoCampo.length)} linha(s) com data inválida em "${nome}"`;
    const ordenados = [...porValor].sort(
      (entradaA, entradaB) => entradaB[1].length - entradaA[1].length,
    );
    const LIMITE = 100;
    const valores: ValorDoItem[] = ordenados.slice(0, LIMITE).map(([valor, ls]) => ({
      valor,
      linhas: ls.length,
      exemplos: ls.slice(0, EXEMPLOS),
    }));
    if (ordenados.length > LIMITE) {
      const resto = ordenados.slice(LIMITE);
      valores.push({
        valor: `(+${fmt(resto.length)} outros valores)`,
        linhas: resto.reduce((soma, [, ls]) => soma + ls.length, 0),
        exemplos: [],
        nota: "a planilha de inconsistências traz todos",
      });
    }
    const fazer =
      tipo === "numero"
        ? "Escreva só o número, com vírgula nos centavos (ex.: 1.234,56)."
        : "Corrija a data (dd/mm/aaaa).";
    itens.push({
      id: `ilegivel:${campo}`,
      gravidade: "confira",
      titulo,
      assunto:
        tipo === "numero" ? `Valor que não é número em "${nome}"` : `Data inválida em "${nome}"`,
      efeito: "a linha entra com esse campo vazio",
      fazer,
      consequencia:
        `O valor dessa célula não é gravado: a linha entra normalmente, com o campo em branco ` +
        `(ou, num conexo que já existe, com o valor que ele já tinha).`,
      campos: [nome],
      linhas: linhasDoCampo.length,
      colunaValor: "Valor na planilha",
      valores,
    });
    for (const [valor, ls] of porValor) {
      const problema =
        tipo === "numero"
          ? `${nome} "${valor}" não é um número. A linha entra com esse campo vazio.`
          : `A data "${valor}" em ${nome} não é válida. A linha entra com esse campo vazio.`;
      for (const linha of ls) marcador.marcar(linha, [campo], `ilegivel:${campo}`, problema, fazer);
    }
  }

  if (calculadas.size) {
    // Linhas distintas: as certas (contadas no banco) mais as que só o JS
    // viu, sem contar duas vezes a linha que aparece nos dois lados.
    const sobre = new Set(sobrepostas.map((sobreposta) => sobreposta.linha));
    const linhasCalc = marcador.ativo
      ? new Set([...calculadas.values()].flatMap((contagem) => contagem.linhas)).size
      : Number(total?.n ?? 0) + [...linhasCalculadasJs].filter((linha) => !sobre.has(linha)).length;
    const colunas = [...calculadas.keys()];
    const titulo = `${fmt(linhasCalc)} linha(s) de inclusão com valor em coluna calculada pelo sistema`;
    itens.push({
      id: "calculadas",
      gravidade: "ajuste",
      titulo,
      assunto: `${colunas.length === 1 ? "Coluna calculada preenchida" : "Colunas calculadas preenchidas"}`,
      efeito: "o valor da planilha é ignorado",
      fazer: "Nada a fazer. Se quiser, apague essas colunas antes de importar.",
      consequencia:
        "Essas colunas não são lidas da planilha: o sistema calcula o valor (RF007) ou não usa o " +
        "campo. O valor é ignorado e o resto da linha entra normalmente. Nas linhas de " +
        "atualização (ID de conexo existente) elas já são ignoradas sem aviso.",
      campos: colunas.map(rotulo),
      linhas: linhasCalc,
      colunaValor: "Coluna",
      valores: colunas.map((campo) => {
        const contagem = calculadas.get(campo)!;
        return {
          valor: rotulo(campo),
          linhas: contagem.n,
          exemplos: [...contagem.linhas]
            .sort((linhaA, linhaB) => linhaA - linhaB)
            .slice(0, EXEMPLOS),
          nota: CAMPOS_RECUSADOS[campo],
        };
      }),
    });
    // Sem marca na planilha das linhas a corrigir (1.1.13): não há o que
    // corrigir — o item fica só no Resumo.
  }
  return itens;
}

// ── Dados de contrato sem o contrato ──────────────────────────────────────

/**
 * Os campos que moram no CONTRATO, e a coluna que cria o contrato (1.4.0).
 * Sem a chave a importação não cria o contrato, e esses valores da linha não
 * têm onde ficar. Até a 1.3.2 eram descartados sem aviso: na carga de
 * 21/10/2026, a Venda Bruta de 62 linhas de Sansão e Dalila (YSU TV) e de 2 de
 * Reis. Os percentuais não entram: desde a 1.1.5 cada linha guarda o seu no
 * conexo. A Venda Bruta também não, desde a 1.4.6: é do conexo.
 */
const CONTRATO_SEM_CHAVE = [
  {
    id: "vendaSemInstrumento",
    chave: "contratoVendaInstrumento",
    contrato: "contrato de venda",
    // Sem o Cliente (1.4.9): linha de venda sem instrumento grava o Cliente
    // num contrato de venda avulso (`import-contratos.ts`). Na de reexibição
    // ele não é gravado, como em toda reexibição.
    campos: [
      "contratoVendaNumeroSUse",
      "contratoVendaPercVendaParcial",
      "contratoVendaInicioVigencia",
      "contratoVendaTerminoVigencia",
      "contratoVendaPais",
      "contratoVendaObservacoes",
    ],
    fazer:
      "Se a linha é de uma venda, preencha o Instrumento de Licenciamento (o número do contrato, ou “s/n”). Se não é, apague esses valores.",
  },
  {
    id: "saSemNumero",
    chave: "numeroContrato",
    contrato: "contrato de serviços artísticos",
    campos: [
      "numeroContratoSUse",
      "contratoSaInicioVigencia",
      "contratoSaTerminoVigencia",
      "contratoSaIndice",
      "contratoSaPais",
      "contratoSaObservacoes",
    ],
    fazer:
      "Preencha o número do contrato de serviços artísticos, ou apague esses valores se a linha não tem contrato.",
  },
] as const;

async function dadosDeContratoSemChave(
  importId: string,
  rotulos: Map<string, string>,
  marcador: Marcador,
): Promise<Inconsistencia[]> {
  const rotulo = (id: string) => rotulos.get(id) ?? id;
  const cel = (campo: string) => `ltrim(rtrim(isnull(json_value(l.celulas, '$.${campo}'), '')))`;
  const cheio = (campo: string) => `(${cel(campo)} <> '' and ${cel(campo)} <> '0')`;
  const itens: Inconsistencia[] = [];
  for (const grupo of CONTRATO_SEM_CHAVE) {
    const rows = await query<{ linha: number; campos: string }>(
      // Sem `concat_ws`: o cliente pode estar no SQL Server 2016.
      `select l.linha, ${grupo.campos.map((campo) => `isnull(case when ${cheio(campo)} then '${campo},' end, '')`).join(" + ")} as campos
         from conexos_import_linhas l
        where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO} and ${cel(grupo.chave)} = ''
          and (${grupo.campos.map(cheio).join(" or ")})
        order by l.linha`,
      [importId],
    );
    if (!rows.length) continue;
    const porCampo = new Map<string, number[]>();
    for (const registro of rows)
      for (const campo of registro.campos.split(",").filter(Boolean))
        porCampo.set(campo, [...(porCampo.get(campo) ?? []), registro.linha]);
    const nomeChave = rotulo(grupo.chave);
    itens.push({
      id: grupo.id,
      gravidade: "confira",
      titulo: `${fmt(rows.length)} linha(s) com dados do ${grupo.contrato} sem “${nomeChave}”`,
      assunto: `Dados do ${grupo.contrato} sem “${nomeChave}”`,
      efeito: "esses valores não são gravados",
      consequencia:
        `Sem “${nomeChave}” a importação não cria o ${grupo.contrato}, e os valores dele que a linha ` +
        `traz não têm onde ficar: o conexo entra sem eles. Na conferência com o SharePoint a ` +
        `diferença aparece depois (o Nº sUse, por exemplo, fica em branco).`,
      fazer: grupo.fazer,
      campos: [nomeChave, ...[...porCampo.keys()].map(rotulo)],
      linhas: rows.length,
      colunaValor: "Coluna descartada",
      valores: [...porCampo].map(([campo, ls]) => ({
        valor: rotulo(campo),
        linhas: ls.length,
        exemplos: ls.slice(0, EXEMPLOS),
      })),
    });
    for (const registro of rows) {
      const cs = registro.campos.split(",").filter(Boolean);
      marcador.marcar(
        registro.linha,
        [grupo.chave, ...cs],
        grupo.id,
        `${cs.map(rotulo).join(", ")} sem “${nomeChave}”: o ${grupo.contrato} não é criado e esses valores não são gravados.`,
        grupo.fazer,
      );
    }
  }
  return itens;
}

// ── Linhas recusadas e ajustes ────────────────────────────────────────────

/** As linhas, com o valor de uma expressão de cada uma (o ID, a Origem…). */
async function linhasComValor(
  importId: string,
  where: string,
  valor: string,
  params: unknown[] = [],
): Promise<Array<{ linha: number; valor: string }>> {
  return (
    await query<{ linha: number; valor: string | null }>(
      `select l.linha, ${valor} as valor from conexos_import_linhas l
        where l.import_id = @p0 and (${where}) order by l.linha`,
      [importId, ...params],
    )
  ).map((registro) => ({ linha: registro.linha, valor: registro.valor ?? "" }));
}

interface TextosDoItem {
  titulo: string;
  assunto: string;
  efeito: string;
  consequencia: string;
  fazer: string;
}

function itemDeLinhas(
  id: string,
  gravidade: Gravidade,
  textos: TextosDoItem,
  campos: string[],
  linhas: number[],
): Inconsistencia {
  return {
    id,
    gravidade,
    ...textos,
    campos,
    linhas: linhas.length,
    colunaValor: "Linhas",
    valores: [{ valor: "", linhas: linhas.length, exemplos: linhas.slice(0, EXEMPLOS) }],
  };
}

export interface ContagensDeLinha {
  linhas: number;
  aptas: number;
  origensInvalidas: Array<{ rotulo: string; linhas: number }>;
  semProduto: number;
  idsRepetidos: number;
  /** Linhas com o ID de um conexo excluído (1.1.7). */
  idsExcluidos: number;
  idsNaoNumericos: number;
  /** Funções novas sem "Considerar função" — ver `funcoesNovasSemConsiderar`. */
  funcoesSemConsiderar: string[];
}

/**
 * Tudo o que a conferência mostra, na ordem da tela: o mais grave primeiro
 * (ver `ordem`, no fim).
 */
export async function analisarInconsistencias(
  importId: string,
  contagens: ContagensDeLinha,
  opcoes: { comLinhas: boolean; casasArredondadas: number; casasExemplo: string | null },
): Promise<Analise> {
  const marcador = new Marcador(opcoes.comLinhas);
  const itens: Inconsistencia[] = [];
  const novos = { produto: 0, contratoSa: 0, contratoVenda: 0 };

  const combinacoes = await combinacoesDosCadastros(importId);
  for (const cad of COMPARTILHADOS) {
    const resultado = await desdobramentos(
      importId,
      cad,
      combinacoes.get(cad.nome) ?? [],
      marcador,
    );
    itens.push(...resultado.itens);
    novos[cad.nome] = resultado.novos;
  }

  itens.push(...(await pessoasDivergentes(importId, marcador)));

  // 1.1.7: o que só aparecia no Aplicar (função sem "Considerar") ou só depois
  // dele, como pendência (valor ilegível, coluna calculada preenchida). Tudo
  // na mesma passada, para a planilha ser corrigida de uma vez.
  const rotulos = await rotulosDaCarga(importId);
  if (contagens.funcoesSemConsiderar.length) {
    itens.push(
      await funcoesSemConsiderar(importId, contagens.funcoesSemConsiderar, rotulos, marcador),
    );
  }
  itens.push(...(await celulasIlegiveis(importId, rotulos, marcador)));
  itens.push(...(await dadosDeContratoSemChave(importId, rotulos, marcador)));

  // Variação é PERCENTUAL na planilha desde a 1.1.12 (2,32 = 2,32%). Uma
  // planilha exportada da 1.1.5 à 1.1.11, ou copiada do SharePoint, traz a
  // FRAÇÃO (0,0232), que seria lida como 0,0232% — 100 vezes menor. Variação
  // real abaixo de 1% é rara (40 em 17.717 na base do cliente), então quando a
  // MAIORIA das variações preenchidas fica abaixo de 1% a coluna quase
  // certamente está em fração. Uma linha isolada não dá para distinguir.
  const valorVariacao = `try_cast(replace(replace(json_value(l.celulas, '$.variacao'), '.', ''), ',', '.') as float)`;
  const variacaoPequena = await linhasComValor(
    importId,
    `abs(${valorVariacao}) < 1 and ${valorVariacao} <> 0`,
    `json_value(l.celulas, '$.variacao')`,
  );
  if (variacaoPequena.length) {
    const [preenchidas] = await query<{ n: number }>(
      `select count(*) as n from conexos_import_linhas l
        where l.import_id = @p0 and ${valorVariacao} <> 0`,
      [importId],
    );
    if (variacaoPequena.length * 2 >= Number(preenchidas?.n ?? 0)) {
      const fazer = "Escreva a Variação em percentual: 2,32 para 2,32%.";
      itens.push(
        itemDeLinhas(
          "variacao",
          "confira",
          {
            titulo: `${fmt(variacaoPequena.length)} linha(s) com "Variação" abaixo de 1% — a coluna parece estar em fração`,
            assunto: "Variação parece estar em fração",
            efeito: "seria lida 100 vezes menor",
            consequencia:
              "A coluna é PERCENTUAL: 2,32 quer dizer 2,32%. Uma planilha exportada por versão anterior à 1.1.12, ou copiada do SharePoint, traz a fração (0,0232), e o valor entra 100 vezes menor.",
            fazer: "Multiplique a coluna Variação por 100 antes de importar: 0,0232 vira 2,32.",
          },
          ["Variação"],
          variacaoPequena.map((registro) => registro.linha),
        ),
      );
      for (const registro of variacaoPequena) {
        const decimal = decimalDaPlanilha(registro.valor);
        const pct =
          decimal === null ? null : formatarDecimalBR(multiplicarPor100(decimal), 0, 10, false);
        marcador.marcar(
          registro.linha,
          ["variacao"],
          "variacao",
          `A Variação ${registro.valor} parece estar em fração. O sistema vai ler ${registro.valor}%.`,
          pct ? `Escreva a Variação em percentual: ${pct} para ${pct}%.` : fazer,
        );
      }
    }
  }

  if (opcoes.casasArredondadas > 0) {
    itens.push({
      id: "casas",
      gravidade: "ajuste",
      titulo: `${fmt(opcoes.casasArredondadas)} célula(s) com mais de 10 casas decimais serão arredondadas`,
      assunto: "Valores com mais de 10 casas decimais",
      efeito: "arredondados a 10 casas",
      consequencia:
        "O valor é gravado com 10 casas decimais; a diferença fica abaixo de 0,0000000001." +
        (opcoes.casasExemplo ? ` Exemplo: ${opcoes.casasExemplo}.` : ""),
      fazer: "Nada a fazer. A diferença é menor que 0,0000000001.",
      campos: [],
      linhas: opcoes.casasArredondadas,
      unidade: "células",
    });
  }

  // Linhas que ficam de fora. Os números vêm da conferência de sempre
  // (`import-preflight.ts`); aqui eles ganham as linhas. Saem também quando
  // NENHUMA linha é apta (o bloqueio): até a 1.1.6 o item sumia nesse caso, e
  // o usuário via "nenhuma linha pode virar conexo" sem saber quais corrigir.
  // As linhas são buscadas mesmo sem a planilha: a tela desconta as recusadas
  // das inclusões e atualizações (`linhasRecusadas`).
  const recusadas = new Set<number>();
  const recusar = (
    id: string,
    textos: TextosDoItem,
    campos: string[],
    campoId: string,
    ls: Array<{ linha: number; valor: string }>,
    problemaDe: (valor: string) => string,
  ) => {
    itens.push(
      itemDeLinhas(
        id,
        "recusa",
        textos,
        campos,
        ls.map((registro) => registro.linha),
      ),
    );
    for (const registro of ls) {
      recusadas.add(registro.linha);
      marcador.marcar(
        registro.linha,
        [campoId],
        id,
        `${problemaDe(registro.valor)} A linha fica de fora.`,
        textos.fazer,
      );
    }
  };

  const invalidas = contagens.origensInvalidas;
  if (invalidas.length) {
    const rotulosOrigem = invalidas.map((origem) =>
      origem.rotulo === "(vazio)" ? "" : origem.rotulo,
    );
    const ls = await linhasComValor(
      importId,
      `isnull(ltrim(rtrim(l.origem_despesa)), '') in (select value from openjson(@p1))`,
      `ltrim(rtrim(l.origem_despesa))`,
      [JSON.stringify(rotulosOrigem)],
    );
    const amostra = invalidas
      .slice(0, 3)
      .map((origem) => `"${origem.rotulo}"`)
      .join(", ");
    recusar(
      "origem",
      {
        titulo: `${fmt(ls.length)} linha(s) com "Origem da Despesa" que o sistema não reconhece (${amostra})`,
        assunto: `Origem da Despesa desconhecida (${amostra})`,
        efeito: "a linha fica de fora",
        consequencia:
          "Essas linhas NÃO viram conexo. A Origem decide se o conexo é de Venda ou de Reexibição.",
        fazer:
          "Use um destes: Venda, Reexibição, Reexibição Parcial - Obra, Reexibição Parcial - Cláusula.",
      },
      ["Origem da Despesa"],
      "origemDespesa",
      ls,
      (valor) =>
        valor
          ? `A Origem da Despesa "${valor}" não existe no sistema.`
          : "A Origem da Despesa está vazia.",
    );
  }
  if (contagens.semProduto > 0) {
    const ls = await linhasComValor(
      importId,
      `l.produto is null or ltrim(rtrim(l.produto)) = ''`,
      `null`,
    );
    recusar(
      "sem-obra",
      {
        titulo: `${fmt(ls.length)} linha(s) sem a Obra`,
        assunto: "Linhas sem Obra",
        efeito: "a linha fica de fora",
        consequencia: "Essas linhas NÃO viram conexo: todo conexo pertence a uma obra.",
        fazer: "Preencha o nome da obra.",
      },
      ["Obra"],
      "produto",
      ls,
      () => "A coluna Obra está vazia. Todo conexo precisa de uma obra.",
    );
  }
  if (contagens.idsRepetidos > 0) {
    const primeira = `(select min(o.linha) from conexos_import_linhas o
          where o.import_id = l.import_id and o.conexo_id = l.conexo_id)`;
    const ls = await linhasComValor(
      importId,
      `l.conexo_id is not null and l.conexo_id <> '' and l.linha > ${primeira}`,
      `l.conexo_id + N'|' + cast(${primeira} as nvarchar(20))`,
    );
    recusar(
      "id-repetido",
      {
        titulo: `${fmt(ls.length)} linha(s) repetem um ID que já apareceu antes na planilha`,
        assunto: "ID repetido na planilha",
        efeito: "só a primeira linha com o ID entra",
        consequencia: "Só a primeira linha de cada ID entra; as repetidas ficam de fora.",
        fazer:
          "Se são conexos diferentes, apague o ID das linhas repetidas. Se é o mesmo conexo, apague a linha repetida.",
      },
      ["ID"],
      "id",
      ls,
      (valor) => {
        const [id, linha] = valor.split("|");
        return `O ID ${id} já aparece na linha ${linha}. Só a primeira linha com esse ID entra.`;
      },
    );
  }
  if (contagens.idsExcluidos > 0) {
    const ls = await linhasComValor(
      importId,
      `l.conexo_id is not null and l.conexo_id <> '' and exists (select 1 from conexos_excluidos x where x.id = l.conexo_id) and not exists (select 1 from conexos c where c.id = l.conexo_id)`,
      `l.conexo_id`,
    );
    recusar(
      "id-excluido",
      {
        titulo: `${fmt(ls.length)} linha(s) trazem o ID de um conexo excluído`,
        assunto: "ID de conexo excluído",
        efeito: "a linha fica de fora",
        consequencia:
          "O número de um conexo excluído não é usado de novo: essas linhas ficam de fora.",
        fazer:
          "Apague o ID dessas linhas (deixe a célula vazia). Ao importar, o sistema dá um número novo ao conexo.",
      },
      ["ID"],
      "id",
      ls,
      (valor) =>
        `O ID ${valor} é de um conexo que já foi excluído do sistema. Um número excluído não é usado de novo.`,
    );
  }
  if (contagens.idsNaoNumericos > 0) {
    const ls = await linhasComValor(
      importId,
      `l.conexo_id is not null and l.conexo_id <> '' and l.conexo_id like '%[^0-9]%'`,
      `l.conexo_id`,
    );
    recusar(
      "id-texto",
      {
        titulo: `${fmt(ls.length)} linha(s) com ID que não é número`,
        assunto: "ID com letras",
        efeito: "a linha fica de fora",
        consequencia: "Essas linhas ficam de fora.",
        fazer: "Use só números, ou deixe o ID vazio para incluir um conexo novo.",
      },
      ["ID"],
      "id",
      ls,
      (valor) => `O ID "${valor}" não é um número.`,
    );
  }

  // Participante PJ (1.4.16). Participante é sempre pessoa física: a linha
  // NOVA fica de fora (a pessoa não é criada), e a linha de ATUALIZAÇÃO segue
  // com os outros campos, sem trocar o participante. Mesma regra da gravação
  // (`sqlParticipantePJ`), para a conferência não prometer outra coisa.
  const fazerPJ =
    "Participante é sempre pessoa física. Informe o CPF e o tipo PF, ou passe a empresa para a coluna Contratada.";
  const participantePJ = await linhasComValor(
    importId,
    `${sqlParticipantePJ("l")} and ${SQL_LINHA_DE_INCLUSAO}`,
    `l.participante`,
  );
  if (participantePJ.length) {
    recusar(
      "participante-pj",
      {
        titulo: `${fmt(participantePJ.length)} linha(s) com Participante pessoa jurídica`,
        assunto: "Participante pessoa jurídica",
        efeito: "a linha fica de fora",
        consequencia:
          "Essas linhas NÃO viram conexo e a pessoa não é cadastrada. A planilha diz que o participante é PJ: pelo Tipo de cadastro, ou por trazer CNPJ sem CPF.",
        fazer: fazerPJ,
      },
      ["Participante", "Tipo de cadastro", "CNPJ"],
      "participante",
      participantePJ,
      (valor) => `O participante "${valor}" está como pessoa jurídica.`,
    );
  }
  const trocaPJ = await linhasComValor(
    importId,
    // A linha que só repete o participante de hoje não pede troca: nada a avisar.
    `${sqlParticipantePJ("l")} and not (${SQL_LINHA_DE_INCLUSAO})
       and not exists (select 1 from conexos cx join pessoas px on px.id = cx.pessoa_id
                        where cx.id = l.conexo_id
                          and lower(ltrim(rtrim(px.nome))) = lower(ltrim(rtrim(l.participante))))`,
    `l.participante`,
  );
  if (trocaPJ.length) {
    const textos: TextosDoItem = {
      titulo: `${fmt(trocaPJ.length)} linha(s) de atualização com Participante pessoa jurídica`,
      assunto: "Participante pessoa jurídica (atualização)",
      efeito: "o participante não é trocado",
      consequencia:
        "Os outros campos da linha são atualizados, mas o participante do conexo continua o mesmo e o cadastro da pessoa não muda.",
      fazer: fazerPJ,
    };
    itens.push(
      itemDeLinhas(
        "participante-pj-atualizacao",
        "confira",
        textos,
        ["Participante", "Tipo de cadastro", "CNPJ"],
        trocaPJ.map((registro) => registro.linha),
      ),
    );
    for (const registro of trocaPJ)
      marcador.marcar(
        registro.linha,
        ["participante"],
        "participante-pj-atualizacao",
        `O participante "${registro.valor}" está como pessoa jurídica. O participante do conexo não é trocado.`,
        fazerPJ,
      );
  }

  // O mais grave primeiro (1.1.12): o que impede a carga, o que fica de fora,
  // o que muda o resultado, o que pede conferência e o que o sistema ajusta.
  const ordem: Record<Gravidade, number> = {
    impede: 0,
    recusa: 1,
    desdobra: 2,
    confira: 3,
    ajuste: 4,
  };
  itens.sort((itemA, itemB) => ordem[itemA.gravidade] - ordem[itemB.gravidade]);
  return {
    itens,
    marcadas: marcador.porLinha,
    novos,
    linhasRecusadas: [...recusadas].sort((linhaA, linhaB) => linhaA - linhaB),
  };
}

/** Rótulos das origens que a importação não reconhece — mesma função dela. */
export function origemReconhecida(rotulo: string): boolean {
  return !!origemBaseDeRotulo(rotulo.trim());
}
