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
import { parseDateISO } from "./import";
import { origemBaseDeRotulo } from "./import-xlsx";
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

export type Gravidade = "desdobra" | "confira" | "ajuste" | "recusa";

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
  /** O que acontece se a carga for confirmada. */
  consequencia: string;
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

/** Uma linha da planilha marcada por um ou mais itens — para a exportação. */
export interface LinhaMarcada {
  /** Ids técnicos das células a destacar. */
  campos: Set<string>;
  /** Uma frase por item que marcou a linha. */
  motivos: string[];
}

export interface Analise {
  itens: Inconsistencia[];
  /** Linha da planilha → marcas. Só vem com `comLinhas`. */
  marcadas: Map<number, LinhaMarcada>;
  /** Cadastros que a carga vai CRIAR, já contando os desdobramentos. */
  novos: { produto: number; contratoSa: number; contratoVenda: number };
}

const EXEMPLOS = 8;
const fmt = (n: number) => n.toLocaleString("pt-BR");

/** Célula com número de série do Excel ("44105") aparece como data. */
function mostrarBruto(tipo: string, v: string): string {
  if (tipo !== "data") return v;
  const iso = parseDateISO(v.trim());
  return iso ? iso.split("-").reverse().join("/") : v;
}

class Marcador {
  readonly porLinha = new Map<number, LinhaMarcada>();
  constructor(readonly ativo: boolean) {}
  marcar(linha: number, campos: string[], motivo: string) {
    if (!this.ativo) return;
    let m = this.porLinha.get(linha);
    if (!m) {
      m = { campos: new Set(), motivos: [] };
      this.porLinha.set(linha, m);
    }
    for (const c of campos) m.campos.add(c);
    if (!m.motivos.includes(motivo)) m.motivos.push(motivo);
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
    ...cad.campos.map((f, i) => `${sqlDoCampo(f)} as c${ci}_${i}`),
  ]);
  const agrupar = (cad: CadastroCompartilhado, ci: number) => `
    select v.k, min(v.nome) as nome, v.hh, count(*) as n, min(v.linha) as primeira,
           ${COLUNAS_EXEMPLO.map((e, i) => `min(case when v.rn = ${i + 2} then v.linha end) as ${e}`).join(", ")},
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
  const r = await req.query(`
    set nocount on;
    if object_id('tempdb..#combinacoes') is not null drop table #combinacoes;
    select l.linha, ${cols.join(", ")}
      into #combinacoes
      from ${FROM_LINHAS}
     where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO};
    ${COMPARTILHADOS.map(agrupar).join(" ")}
    drop table #combinacoes;`);
  const sets = r.recordsets as unknown as Bruta[][];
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
  for (const e of await existentesDe(importId, cad)) {
    const lista = existentes.get(e.chave) ?? [];
    lista.push({ campos: e.campos, existente: true, dado: e.id });
    existentes.set(e.chave, lista);
  }

  // O contrato "s/n" não se desdobra: a gravação já o separa por conteúdo.
  const combinacoes: Combinacao[] = brutas
    .filter((b) => cad.nome === "produto" || !ehPlaceholder((b.nome ?? "").trim()))
    .map((b) => {
      const bruto: Record<string, string | null> = {};
      cad.campos.forEach((f, i) => (bruto[f.id] = (b[`c${i}`] as string | null) ?? null));
      const exemplos = [b.primeira, ...COLUNAS_EXEMPLO.map((e) => b[e])]
        .filter((x): x is number => x != null)
        .map(Number);
      return {
        k: b.k,
        nome: (b.nome ?? "").trim(),
        hh: b.hh,
        bruto,
        n: Number(b.n),
        primeira: Number(b.primeira),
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
      vs = (existentes.get(cb.k) ?? []).map((e, i) => ({
        campos: { ...e.campos },
        existente: true,
        dado: { id: e.dado, ordem: i },
      }));
      variantes.set(cb.k, vs);
    }
    const campos = camposDaLinha(cad, cb.bruto as Record<string, string>);
    camposDe.set(cb.hh, campos);
    let v = varianteDaLinha(vs, campos);
    if (!v) {
      v = {
        campos: { ...campos },
        existente: false,
        dado: { id: `novo-${novos}`, ordem: vs.length },
      };
      vs.push(v);
      novos++;
    }
    destino.set(cb.hh, v);
    (porNome.get(cb.k) ?? porNome.set(cb.k, []).get(cb.k)!).push(cb);
  }

  // Quais nomes viram mais de um cadastro (ou um novo ao lado de existente).
  const relatar: Array<{
    k: string;
    combos: Combinacao[];
    usadas: Variante<Dado>[];
    existentes: Variante<Dado>[];
  }> = [];
  for (const [k, combos] of porNome) {
    const usadas = [...new Set(combos.map((c) => destino.get(c.hh)!))];
    const existentesDoNome = (variantes.get(k) ?? []).filter((v) => v.existente);
    const criaAoLadoDeExistente = existentesDoNome.length > 0 && usadas.some((v) => !v.existente);
    if (usadas.length > 1 || criaAoLadoDeExistente)
      relatar.push({ k, combos, usadas, existentes: existentesDoNome });
  }
  if (!relatar.length) return { itens: [], novos };

  // Linhas das combinações relatadas. Para a tela bastam os exemplos, que já
  // vieram no agrupamento; para a planilha de inconsistências são TODAS, e
  // aí vale uma leitura a mais — ela só roda quando alguém pede a planilha.
  const linhasPorHh = new Map<string, number[]>();
  if (marcador.ativo) {
    const hhs = relatar.flatMap((r) => r.combos.map((c) => c.hh));
    for (const r of await query<{ hh: string; linha: number }>(
      `select x.hh, x.linha
         from (select ${sqlDaAssinatura(cad)} as hh, l.linha
                 from ${FROM_LINHAS}
                where l.import_id = @p0 and ${SQL_LINHA_DE_INCLUSAO}) x
        where x.hh in (select value from openjson(@p1))
        order by x.linha`,
      [importId, JSON.stringify(hhs)],
    )) {
      (linhasPorHh.get(r.hh) ?? linhasPorHh.set(r.hh, []).get(r.hh)!).push(r.linha);
    }
  } else {
    for (const r of relatar) for (const c of r.combos) linhasPorHh.set(c.hh, c.exemplos);
  }

  const artigoNovo = cad.artigo === "a" ? "criadas" : "criados";
  const ele = cad.artigo === "a" ? "ela" : "ele";
  const itens: Inconsistencia[] = [];
  for (const r of relatar) {
    const nome = r.combos[0].nome;
    // Campos em que as variantes usadas (e as existentes do mesmo nome)
    // realmente discordam — é deles que a frase fala.
    const comparadas = [...new Set([...r.usadas, ...r.existentes])];
    const diferentes = cad.campos.filter((f) => {
      const vals = new Set(comparadas.map((v) => v.campos[f.id]).filter((x) => x !== undefined));
      return (
        vals.size > 1 || (vals.size === 1 && comparadas.some((v) => v.campos[f.id] === undefined))
      );
    });
    const rotulos = diferentes.map((f) => f.rotulo);
    const lista =
      rotulos.length === 1
        ? `"${rotulos[0]}"`
        : rotulos
            .map((x) => `"${x}"`)
            .join(", ")
            .replace(/, ([^,]*)$/, " e $1");
    const novasAqui = r.usadas.filter((v) => !v.existente).length;
    const linhasDoNome = r.combos.reduce((s, c) => s + c.n, 0);
    const Art = cad.artigo.toUpperCase();

    const descricao = (v: Variante<Dado>) =>
      diferentes
        .map((f) => {
          const val = v.campos[f.id];
          const txt = val === undefined ? "(vazio)" : mostrar(f.tipo, val);
          return diferentes.length === 1 ? txt : `${f.rotulo}: ${txt}`;
        })
        .join(" · ");

    let titulo: string;
    let consequencia: string;
    if (r.usadas.length > 1) {
      const qtd = r.usadas.length;
      titulo =
        diferentes.length === 1
          ? `${Art} ${cad.singular} "${nome}" aparece com ${qtd} valores diferentes de ${lista}`
          : `${Art} ${cad.singular} "${nome}" aparece com valores diferentes em ${lista}`;
      const existentesUsadas = r.usadas.filter((v) => v.existente).length;
      const fem = cad.artigo === "a";
      consequencia =
        `Serão ${qtd} ${cad.plural} com esse mesmo nome, ${fem ? "uma" : "um"} para cada combinação de valores` +
        (existentesUsadas
          ? ` (${existentesUsadas} já cadastrad${cad.artigo}${existentesUsadas > 1 ? "s" : ""} e ${novasAqui} ${novasAqui === 1 ? artigoNovo.slice(0, -1) : artigoNovo} agora)`
          : ` — ${fem ? "todas" : "todos"} ${artigoNovo} agora`) +
        `. Cada conexo fica ligado ${fem ? "à" : "ao"} ${cad.singular} com os valores da sua própria linha.`;
    } else {
      titulo = `${Art} ${cad.singular} "${nome}" já está cadastrad${cad.artigo} com outro valor de ${lista}`;
      consequencia = `O cadastro existente não é alterado. Será ${cad.artigo === "a" ? "criada outra" : "criado outro"} ${cad.singular} "${nome}" com os valores da planilha, e os conexos desta carga ficam ligados a ${ele}.`;
    }

    // Uma linha da tabela por cadastro resultante; as linhas com a célula
    // vazia, que herdam o valor, aparecem separadas.
    const valores: ValorDoItem[] = [];
    const ordenadas = [...new Set([...r.existentes, ...r.usadas])].sort(
      (a, b) => a.dado.ordem - b.dado.ordem,
    );
    ordenadas.forEach((v, idx) => {
      const combos = r.combos.filter((c) => destino.get(c.hh) === v);
      // "Herda" = a linha não trazia um valor que o cadastro tem. Se o cadastro
      // também não tem (a Dedução vazia do licenciamento 2), não é herança.
      const herda = (c: Combinacao) =>
        diferentes.some(
          (f) => v.campos[f.id] !== undefined && camposDe.get(c.hh)![f.id] === undefined,
        );
      const cheias = combos.filter((c) => !herda(c));
      const vazias = combos.filter((c) => !cheias.includes(c));
      const exemplosDe = (cs: Combinacao[]) =>
        cs
          .flatMap((c) => linhasPorHh.get(c.hh) ?? [])
          .sort((a, b) => a - b)
          .slice(0, EXEMPLOS);
      const posicao = `${cad.singular} ${idx + 1} de ${ordenadas.length}`;
      valores.push({
        valor: descricao(v),
        linhas: cheias.reduce((s, c) => s + c.n, 0),
        exemplos: exemplosDe(cheias),
        nota: v.existente
          ? combos.length
            ? `já cadastrad${cad.artigo} — ${posicao}`
            : `já cadastrad${cad.artigo}, não usad${cad.artigo} por esta carga`
          : posicao,
      });
      if (vazias.length) {
        valores.push({
          valor: "(célula vazia)",
          linhas: vazias.reduce((s, c) => s + c.n, 0),
          exemplos: exemplosDe(vazias),
          nota: `herda "${descricao(v)}" — ${posicao}`,
        });
      }
      // Planilha de inconsistências: toda linha envolvida, com a sua posição.
      for (const c of combos) {
        const campos = diferentes.map((f) => f.id);
        const motivo = `${titulo}. Esta linha fica n${cad.artigo === "a" ? "a" : "o"} ${posicao}${vazias.includes(c) ? ` (célula vazia: herda "${descricao(v)}")` : ""}.`;
        for (const linha of linhasPorHh.get(c.hh) ?? []) marcador.marcar(linha, campos, motivo);
      }
    });

    itens.push({
      id: `${cad.nome}:${r.k}`,
      gravidade: "desdobra",
      titulo,
      consequencia,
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
  const outros = CAMPOS_PESSOA.filter((f) => f.suf);
  return grupos
    .map(
      (g) =>
        `select ${g.chave} as chave, N'${g.prefixo}' as prefixo, l.linha,
                ltrim(rtrim(${g.nome})) as pnome, x.suf, x.valor
           from conexos_import_linhas l
          cross apply openjson(l.celulas) with (${outros
            .map((f) => `[${f.suf}] nvarchar(4000) '$.${g.prefixo}${f.suf}'`)
            .join(", ")}) j
          cross apply (values (N'', nullif(ltrim(rtrim(${g.nome})), '')), ${outros
            .map((f) => {
              const cel = `nullif(ltrim(rtrim(j.[${f.suf}])), '')`;
              const v =
                f.tipo === "documento" ? `case when ${cel} like '%[1-9]%' then ${cel} end` : cel;
              return `(N'${f.suf}', ${v})`;
            })
            .join(", ")}) x(suf, valor)
          where l.import_id = @p0 and ${g.chave} is not null`,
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
  for (const l of linhas) {
    const id = `${l.chave}|${l.suf}`;
    let g = porCampo.get(id);
    if (!g) {
      g = { chave: l.chave, suf: l.suf, valores: new Map() };
      porCampo.set(id, g);
    }
    const oc = { linha: l.linha, prefixo: l.prefixo };
    (g.valores.get(l.valor) ?? g.valores.set(l.valor, []).get(l.valor)!).push(oc);
  }

  // Nome de cada pessoa, para a frase: o da primeira linha em que aparece.
  const nomeDe = new Map<string, string>();
  for (const l of linhas) if (l.pnome && !nomeDe.has(l.chave)) nomeDe.set(l.chave, l.pnome);
  const docDe = (chave: string) => {
    const [tipo, doc] = chave.split(":");
    if (tipo === "nome") return "";
    if (tipo === "PF_BRASILEIRA" && /^\d{11}$/.test(doc))
      return `CPF ${doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")}`;
    if (tipo === "PJ_BRASILEIRA" && /^\d{14}$/.test(doc))
      return `CNPJ ${doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")}`;
    return `documento ${doc}`;
  };
  const linhasDe = (ocs: Ocorrencia[]) => [...new Set(ocs.map((o) => o.linha))];
  const marcarTodas = (suf: string, ocs: Ocorrencia[], motivo: string) => {
    for (const o of ocs) marcador.marcar(o.linha, [`${o.prefixo}${suf}`], motivo);
  };

  const itens: Inconsistencia[] = [];
  const grafia: Array<{ nome: string; linhas: number[] }> = [];
  for (const g of porCampo.values()) {
    const f = CAMPOS_PESSOA.find((x) => x.suf === g.suf)!;
    // O que aparece mais vezes fica; no empate, o que aparece primeiro — a
    // mesma regra de `chavesDePessoa`, que é quem grava. O `sort` é estável.
    const valores = [...g.valores].sort((a, b) => b[1].length - a[1].length);
    const todas = valores.flatMap(([, ocs]) => ocs);
    const soCaixa = new Set(valores.map(([v]) => v.toLowerCase())).size === 1;
    if (!g.suf && soCaixa) {
      grafia.push({ nome: valores[0][0], linhas: linhasDe(todas) });
      marcarTodas(
        "",
        todas,
        `O nome "${valores[0][0]}" aparece escrito com maiúsculas e minúsculas diferentes. ` +
          `Fica a grafia que aparece mais vezes.`,
      );
      continue;
    }
    const nome = nomeDe.get(g.chave);
    const doc = docDe(g.chave);
    const quem = nome ? `"${nome}"${doc ? ` (${doc})` : ""}` : `O ${doc}`;
    const titulo = `${quem} aparece com ${valores.length} valores diferentes de "${f.rotulo}"`;
    const escolhido = mostrarBruto(f.tipo, valores[0][0]);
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
      const colunas = [...new Set(ocs.map((o) => o.prefixo))];
      return colunas.length === 1
        ? ` (coluna de ${colunas[0] === "participante" ? "Participante" : "Contratada"})`
        : "";
    };
    itens.push({
      id: `pessoa:${g.chave}:${g.suf}`,
      gravidade: "confira",
      titulo,
      consequencia,
      campos: [f.rotulo],
      linhas: linhasDe(todas).length,
      colunaValor: f.rotulo,
      valores: valores.map(([v, ocs], i) => ({
        valor: mostrarBruto(f.tipo, v),
        linhas: linhasDe(ocs).length,
        exemplos: linhasDe(ocs).slice(0, EXEMPLOS),
        nota: (i === 0 ? "fica este" : "descartado") + onde(ocs),
      })),
    });
    marcarTodas(g.suf, todas, `${titulo}. Fica "${escolhido}".`);
  }
  if (grafia.length) {
    const linhasG = [...new Set(grafia.flatMap((g) => g.linhas))];
    itens.push({
      id: "pessoa:grafia",
      gravidade: "confira",
      titulo: `${fmt(grafia.length)} pessoa(s) aparecem com o nome escrito com maiúsculas e minúsculas diferentes`,
      consequencia:
        "Nada muda no resultado: é a mesma pessoa, e fica a grafia que aparece mais vezes. " +
        "O item aparece só para você saber.",
      campos: ["Nome"],
      linhas: linhasG.length,
      colunaValor: "Nome",
      valores: grafia.map((g) => ({
        valor: g.nome,
        linhas: g.linhas.length,
        exemplos: g.linhas.slice(0, EXEMPLOS),
      })),
    });
  }
  return itens;
}

// ── Linhas recusadas e ajustes ────────────────────────────────────────────

async function linhasDe(
  importId: string,
  where: string,
  params: unknown[] = [],
): Promise<number[]> {
  return (
    await query<{ linha: number }>(
      `select l.linha from conexos_import_linhas l where l.import_id = @p0 and (${where}) order by l.linha`,
      [importId, ...params],
    )
  ).map((r) => r.linha);
}

function itemDeLinhas(
  id: string,
  gravidade: Gravidade,
  titulo: string,
  consequencia: string,
  campos: string[],
  linhas: number[],
): Inconsistencia {
  return {
    id,
    gravidade,
    titulo,
    consequencia,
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
  idsNaoNumericos: number;
}

/**
 * Tudo o que a conferência mostra, na ordem da tela: o que se desdobra
 * primeiro (é o que muda o resultado), depois o que pede conferência, os
 * ajustes automáticos e as linhas recusadas.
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
    const r = await desdobramentos(importId, cad, combinacoes.get(cad.nome) ?? [], marcador);
    itens.push(...r.itens);
    novos[cad.nome] = r.novos;
  }

  itens.push(...(await pessoasDivergentes(importId, marcador)));

  // Variação é FRAÇÃO na planilha desde a 1.1.5 (0,49015 = 49,015%). Uma
  // planilha exportada pela 1.1.4 traz o percentual (49,015), que seria lido
  // como 4.901,5%. Acima de 1.000% (fração > 10) é quase certamente isso.
  const variacao = await linhasDe(
    importId,
    `abs(try_cast(replace(replace(json_value(l.celulas, '$.variacao'), '.', ''), ',', '.') as float)) > 10`,
  );
  if (variacao.length) {
    const it = itemDeLinhas(
      "variacao",
      "confira",
      `${fmt(variacao.length)} linha(s) com "Variação" acima de 1.000%`,
      `A coluna é FRAÇÃO: 0,49 quer dizer 49%. Se a planilha foi exportada por uma versão anterior à 1.1.5, ela traz o percentual (49), e o valor entra 100 vezes maior. Divida a coluna por 100 antes de importar.`,
      ["Variação"],
      variacao,
    );
    itens.push(it);
    for (const l of variacao) marcador.marcar(l, ["variacao"], it.titulo + ".");
  }

  if (opcoes.casasArredondadas > 0) {
    itens.push({
      id: "casas",
      gravidade: "ajuste",
      titulo: `${fmt(opcoes.casasArredondadas)} célula(s) com mais de 10 casas decimais serão arredondadas`,
      consequencia:
        "O valor é gravado com 10 casas decimais; a diferença fica abaixo de 0,0000000001." +
        (opcoes.casasExemplo ? ` Exemplo: ${opcoes.casasExemplo}.` : ""),
      campos: [],
      linhas: opcoes.casasArredondadas,
      unidade: "células",
    });
  }

  // Linhas recusadas. Os números vêm da conferência de sempre
  // (`import-preflight.ts`); aqui eles ganham as linhas.
  const invalidas = contagens.origensInvalidas;
  if (invalidas.length && contagens.aptas > 0) {
    const rotulos = invalidas.map((o) => (o.rotulo === "(vazio)" ? "" : o.rotulo));
    const ls = await linhasDe(
      importId,
      `isnull(ltrim(rtrim(l.origem_despesa)), '') in (select value from openjson(@p1))`,
      [JSON.stringify(rotulos)],
    );
    const amostra = invalidas
      .slice(0, 3)
      .map((o) => `"${o.rotulo}"`)
      .join(", ");
    const it = itemDeLinhas(
      "origem",
      "recusa",
      `${fmt(ls.length)} linha(s) com "Origem da Despesa" que o sistema não reconhece (${amostra})`,
      "Essas linhas NÃO viram conexo. A Origem decide se o conexo é de Venda ou de Reexibição; use um dos valores da lista do sistema.",
      ["Origem da Despesa"],
      ls,
    );
    itens.push(it);
    for (const l of ls) marcador.marcar(l, ["origemDespesa"], it.titulo + ". A linha não entra.");
  }
  if (contagens.semProduto > 0 && contagens.aptas > 0) {
    const ls = await linhasDe(importId, `l.produto is null or ltrim(rtrim(l.produto)) = ''`);
    const it = itemDeLinhas(
      "sem-obra",
      "recusa",
      `${fmt(ls.length)} linha(s) sem a Obra`,
      "Essas linhas NÃO viram conexo: todo conexo pertence a uma obra.",
      ["Obra"],
      ls,
    );
    itens.push(it);
    for (const l of ls) marcador.marcar(l, ["produto"], it.titulo + ". A linha não entra.");
  }
  if (contagens.idsRepetidos > 0) {
    const ls = await linhasDe(
      importId,
      `l.conexo_id is not null and l.conexo_id <> '' and l.linha > (
         select min(o.linha) from conexos_import_linhas o
          where o.import_id = l.import_id and o.conexo_id = l.conexo_id)`,
    );
    const it = itemDeLinhas(
      "id-repetido",
      "recusa",
      `${fmt(ls.length)} linha(s) repetem um ID que já apareceu antes na planilha`,
      "Só a primeira linha de cada ID entra; as repetidas são ignoradas.",
      ["ID"],
      ls,
    );
    itens.push(it);
    for (const l of ls) marcador.marcar(l, ["id"], it.titulo + ". A linha não entra.");
  }
  if (contagens.idsNaoNumericos > 0) {
    const ls = await linhasDe(
      importId,
      `l.conexo_id is not null and l.conexo_id <> '' and l.conexo_id like '%[^0-9]%'`,
    );
    const it = itemDeLinhas(
      "id-texto",
      "recusa",
      `${fmt(ls.length)} linha(s) com ID que não é número`,
      "Essas linhas são recusadas. Deixe o ID vazio para incluir, ou use o número de um conexo que já existe.",
      ["ID"],
      ls,
    );
    itens.push(it);
    for (const l of ls) marcador.marcar(l, ["id"], it.titulo + ". A linha não entra.");
  }

  const ordem: Record<Gravidade, number> = { desdobra: 0, confira: 1, ajuste: 2, recusa: 3 };
  itens.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade]);
  return { itens, marcadas: marcador.porLinha, novos };
}

/** Rótulos das origens que a importação não reconhece — mesma função dela. */
export function origemReconhecida(rotulo: string): boolean {
  return !!origemBaseDeRotulo(rotulo.trim());
}
