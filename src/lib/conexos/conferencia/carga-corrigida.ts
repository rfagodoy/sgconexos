/**
 * A CARGA CORRIGIDA pela Conferência (1.4.0). Só do servidor.
 *
 * A Conferência de uma carga aponta, para cada motivo, o que está errado. Para
 * os motivos com correção segura, o sistema gera uma cópia da PLANILHA DA
 * CARGA (a guardada na Auditoria) com as correções já aplicadas, pronta para
 * importar sem nenhum ajuste:
 *
 *   - a função trocada por uma com o Considerar que o SharePoint usa (amarelo);
 *   - o Instrumento de Licenciamento preenchido, para a carga criar o contrato
 *     de venda (azul);
 *   - os valores do próprio conexo trocados pelos do SharePoint (verde), com
 *     as mesmas regras da planilha de correção (`correcao.ts`).
 *
 * Cada célula trocada vem colorida e com um comentário (o valor antigo e o
 * motivo). As abas "Correções" e "Legenda" entram depois da aba da carga, que
 * é a única que a importação lê. O que não tem correção segura fica pendente:
 * listado na aba "Correções", sem mexer na aba da carga.
 *
 * O arquivo não é remontado (ver `carga-corrigida-xml.ts`): o zip é copiado
 * entrada por entrada e a aba da carga passa por um filtro de texto em fluxo,
 * sem carregar a planilha inteira na memória.
 *
 * Antes de liberar o arquivo, o servidor o passa pela mesma leitura e pela
 * mesma conferência da tela de importação, sem gravar nada, e confere de volta
 * cada célula trocada. Roda em segundo plano, como a conferência.
 */
import { pastaTemporaria } from "@/lib/pasta-temporaria";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Transform, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import { StringDecoder } from "node:string_decoder";
import JSZip from "jszip";
import { execute, getPool, query, queryOne, sql } from "@/db/client";
import { mensagemDoErro } from "@/db/erros-banco";
import type { CalculadosInput } from "../calculados";
import { casasDoCampo } from "@/lib/decimal";
import { numeroDaPlanilhaParaTexto } from "../import";
import { verificarAntesDeAplicar } from "../import-preflight";
import { lerPlanilhaParaStaging } from "../import-streaming";
import {
  abaXml,
  acrescentarComentarios,
  acrescentarVml,
  celulasDaLinha,
  comentariosNovos,
  CORES,
  EstilosCorrecao,
  inserirLegacyDrawing,
  letraColuna,
  lerStringsCompartilhadas,
  maiorIdVml,
  numeroDaLinha,
  reescreverLinha,
  textoDaCelula,
  vmlNovo,
  type CelulaAba,
  type Comentario,
  type CorCorrecao,
  type TrocaNaLinha,
} from "./carga-corrigida-xml";
import {
  FASES_CARGA,
  type EscolhaCarga,
  type GeracaoCarga,
  type ItemCarga,
  type PendenteCarga,
  type PlanoCarga,
  type ResultadoCarga,
} from "./carga-corrigida-tipos";
import { decidirCelula, valorDoSharepointParaPlanilha } from "./correcao";
import { comecou, estadoReal, estaRodando, registrarParada, terminou } from "./em-execucao";
import {
  CHAVE_VENDA_BRUTA_SEM_CONTRATO,
  CHAVE_VENDA_SEM_INSTRUMENTO,
  formatarInsumo,
  rotuloDoInsumo,
} from "./motivos";
import { linhasDoMotivo } from "./planilha";
import { CORRIGIVEIS_PELA_PLANILHA, temPlanilhaDeCorrecao, type Motivo } from "./tipos";

const recusa = (statusCode: number, mensagem: string) =>
  Object.assign(new Error(mensagem), { statusCode });

const CONSIDERAR_ROTULO: Record<string, string> = {
  ELENCO_ARTISTICO: "Elenco artístico",
  DIRECAO_CRIACAO: "Direção/criação",
  DIRECAO_CRIACAO_BASE_ELENCO: "Direção/criação – Base elenco",
};

const COLUNA_FUNCAO = "funcao";
const COLUNA_INSTRUMENTO = "contratoVendaInstrumento";

/** O padrão do Instrumento de Licenciamento quando o SharePoint não tem. */
const INSTRUMENTO_PADRAO = "s/n";

const dataBR = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR");

// ── Plano ───────────────────────────────────────────────────────────────────

interface Contexto {
  conferencia: { id: string; criadoEm: Date; importId: string | null; alcance: string };
  motivos: Motivo[];
  arquivo: { auditId: string; nome: string; criadoEm: Date } | null;
  /** Coluna da planilha por id técnico (1 = A), quando a carga guardou o layout. */
  colunas: Map<string, { numero: number; rotulo: string }> | null;
  funcoes: { nome: string; considerar: string | null }[];
}

async function lerContexto(confId: string): Promise<Contexto> {
  const conf = await queryOne<{
    criado_em: Date;
    import_id: string | null;
    alcance: string;
    status: string;
  }>(`select criado_em, import_id, alcance, status from conferencias where id = @p0`, [confId]);
  if (!conf || conf.status !== "PRONTA")
    throw recusa(404, "Conferência não encontrada ou ainda não terminou.");
  const motivos = (
    await query<{ dados: string }>(
      `select dados from conferencias_motivos where conferencia_id = @p0 order by ordem`,
      [confId],
    )
  ).map((r) => JSON.parse(r.dados) as Motivo);
  let arquivo: Contexto["arquivo"] = null;
  let colunas: Contexto["colunas"] = null;
  if (conf.import_id) {
    const a = await queryOne<{ id: string; arquivo_nome: string | null; criado_em: Date }>(
      `select top 1 a.id, a.arquivo_nome, a.criado_em
         from conexos_audit a join conexos_audit_arquivo f on f.audit_id = a.id
        where a.import_id = @p0
        order by a.criado_em desc`,
      [conf.import_id],
    );
    if (a) arquivo = { auditId: a.id, nome: a.arquivo_nome ?? "carga.xlsx", criadoEm: a.criado_em };
    const imp = await queryOne<{ colunas: string | null }>(
      `select colunas from conexos_import where id = @p0`,
      [conf.import_id],
    );
    try {
      const lista = imp?.colunas
        ? (JSON.parse(imp.colunas) as { id: string; rotulo: string }[])
        : null;
      if (lista?.length)
        colunas = new Map(
          lista.flatMap((c, i) =>
            c.id ? [[c.id, { numero: i + 1, rotulo: c.rotulo || c.id }]] : [],
          ),
        );
    } catch {
      colunas = null;
    }
  }
  const funcoes = await query<{ nome: string; considerar: string | null }>(
    `select nome, JSON_VALUE(extra, '$.considerar') as considerar from funcoes
      where isnull(status, 'ATIVO') = 'ATIVO'
      order by case when try_cast(codigo as int) is null then 1 else 0 end, try_cast(codigo as int), nome`,
  );
  return {
    conferencia: {
      id: confId,
      criadoEm: conf.criado_em,
      importId: conf.import_id,
      alcance: conf.alcance,
    },
    motivos,
    arquivo,
    colunas,
    funcoes,
  };
}

/** Os motivos que a tela numera (fora os de um lado só e os de precisão). */
const numerados = (ms: Motivo[]) =>
  ms.filter((m) => !m.chave.startsWith("so_") && m.onde !== "precisao");

/** O título da coluna sem a marca de obrigatória do modelo ("Forma de Participação *"). */
const semAsterisco = (s: string) => s.replace(/\s*\*\s*$/, "");

function nomeDaColuna(ctx: Contexto, id: string, rotulo: string): string {
  const c = ctx.colunas?.get(id);
  return c ? `${semAsterisco(c.rotulo)} (${letraColuna(c.numero)})` : rotulo;
}

/** A função e a classificação de um motivo `funcao:<ALVO>:<nome>`. */
function lerChaveFuncao(chave: string): { alvo: string; funcao: string } {
  const [, alvo, ...resto] = chave.split(":");
  return { alvo, funcao: resto.join(":") };
}

function porqueDoPendente(m: Motivo): string {
  if (m.chave === "nao_explicado")
    return "Sem motivo identificado: precisa de análise antes de corrigir.";
  if (m.chave.startsWith("regra:"))
    return "O SharePoint segue uma regra que o sistema não tem: é uma decisão, não um dado errado.";
  if (m.chave.endsWith(":vazio_no_sharepoint"))
    return "Em branco no SharePoint: o sistema não adivinha o valor certo.";
  if (m.chave === "arredondamento") return "Só arredondamento: não há dado errado.";
  if (m.chave === CHAVE_VENDA_BRUTA_SEM_CONTRATO)
    return "Reexibição com Venda Bruta e sem contrato de venda: confira no SharePoint (numa reexibição a Venda Bruta normalmente fica em branco). O valor a pagar não muda.";
  return "O valor é de um cadastro compartilhado (obra ou contrato): corrija no SharePoint ou no cadastro.";
}

function montarPlano(ctx: Contexto): Omit<PlanoCarga, "ultima"> {
  const base = {
    arquivoNome: ctx.arquivo?.nome,
    cargaEm: ctx.arquivo ? new Date(ctx.arquivo.criadoEm).toISOString() : undefined,
    itens: [] as ItemCarga[],
    pendentes: [] as PendenteCarga[],
  };
  if (ctx.conferencia.alcance !== "CARGA" || !ctx.conferencia.importId)
    return {
      ...base,
      disponivel: false,
      porqueNao:
        "A carga corrigida parte da planilha de uma importação: faça a conferência comparando com uma importação.",
    };
  if (!ctx.arquivo)
    return {
      ...base,
      disponivel: false,
      porqueNao:
        "A planilha desta importação não está guardada na Auditoria (cargas anteriores à versão 1.1.15).",
    };

  numerados(ctx.motivos).forEach((m, i) => {
    const numero = i + 1;
    const pendente = (porque: string) =>
      base.pendentes.push({ chave: m.chave, numero, titulo: m.titulo, linhas: m.linhas, porque });
    const semColuna = (id: string, rotulo: string) =>
      ctx.colunas && !ctx.colunas.has(id)
        ? `A planilha da carga não tem a coluna “${rotulo}”.`
        : null;

    if (m.chave === CHAVE_VENDA_SEM_INSTRUMENTO) {
      const falta = semColuna(COLUNA_INSTRUMENTO, "Instrumento de Licenciamento");
      if (falta) return void pendente(falta);
      base.itens.push({
        chave: m.chave,
        numero,
        titulo: m.titulo,
        detalhe: m.exemplo?.obra,
        linhas: m.linhas,
        tipo: "contrato",
        cor: "contrato",
        colunas: [nomeDaColuna(ctx, COLUNA_INSTRUMENTO, "Instrumento de Licenciamento")],
        antes: "(vazio)",
        depois: INSTRUMENTO_PADRAO,
        editavel: { tipo: "texto", padrao: INSTRUMENTO_PADRAO },
      });
      return;
    }

    if (m.chave.startsWith("funcao:")) {
      const { alvo, funcao } = lerChaveFuncao(m.chave);
      const rotulo = CONSIDERAR_ROTULO[alvo] ?? alvo;
      const opcoes = ctx.funcoes.filter((f) => f.considerar === alvo).map((f) => f.nome);
      if (!opcoes.length)
        return void pendente(
          `Nenhuma função ativa tem o Considerar “${rotulo}” em Cadastros › Funções.`,
        );
      const falta = semColuna(COLUNA_FUNCAO, "Forma de Participação");
      if (falta) return void pendente(falta);
      base.itens.push({
        chave: m.chave,
        numero,
        titulo: m.titulo,
        detalhe: m.exemplo?.obra,
        linhas: m.linhas,
        tipo: "funcao",
        cor: "funcao",
        colunas: [nomeDaColuna(ctx, COLUNA_FUNCAO, "Forma de Participação")],
        antes: funcao,
        depois: opcoes[0],
        editavel: { tipo: "funcao", opcoes, padrao: opcoes[0] },
      });
      return;
    }

    if (temPlanilhaDeCorrecao(m) && !m.chave.endsWith(":vazio_no_sharepoint")) {
      const ks = (m.insumos ?? []) as (keyof CalculadosInput)[];
      const faltas = ks
        .map((k) => semColuna(CORRIGIVEIS_PELA_PLANILHA[k], rotuloDoInsumo(k)))
        .filter(Boolean);
      if (faltas.length) return void pendente(faltas.join(" "));
      base.itens.push({
        chave: m.chave,
        numero,
        titulo: m.titulo,
        detalhe: m.exemplo?.obra,
        linhas: m.linhas,
        tipo: "insumo",
        cor: "insumo",
        colunas: ks.map((k) => nomeDaColuna(ctx, CORRIGIVEIS_PELA_PLANILHA[k], rotuloDoInsumo(k))),
        antes: m.exemplo?.sistema ? `ex.: ${m.exemplo.sistema}` : "valor da carga",
        depois: m.exemplo?.sharepoint
          ? `${m.exemplo.sharepoint} (valor do SharePoint)`
          : "valor do SharePoint",
      });
      return;
    }
    pendente(porqueDoPendente(m));
  });
  return { ...base, disponivel: true };
}

function linhaGeracao(r: {
  id: string;
  status: GeracaoCarga["status"];
  criado_em: Date;
  usuario_nome: string | null;
  usuario: string;
  andamento: string | null;
  mensagem: string | null;
  arquivo_nome: string | null;
  resultado: string | null;
}): GeracaoCarga {
  const ler = <T>(t: string | null): T | null => {
    try {
      return t ? (JSON.parse(t) as T) : null;
    } catch {
      return null;
    }
  };
  return {
    id: r.id,
    status: r.status,
    criadoEm: new Date(r.criado_em).toISOString(),
    usuarioNome: r.usuario_nome ?? r.usuario,
    andamento: ler(r.andamento),
    mensagem: r.mensagem,
    arquivoNome: r.arquivo_nome,
    resultado: ler(r.resultado),
  };
}

const SELECT_GERACAO = `select id, status, criado_em, usuario, usuario_nome, andamento, mensagem, arquivo_nome, resultado
  from conferencias_cargas`;

export async function obterGeracao(id: string): Promise<GeracaoCarga | null> {
  const r = await queryOne<Parameters<typeof linhaGeracao>[0]>(`${SELECT_GERACAO} where id = @p0`, [
    id,
  ]);
  return r ? comEstadoReal(linhaGeracao(r)) : null;
}

/** "GERANDO" só enquanto roda neste processo; parada, vira ERRO (1.4.1). */
function comEstadoReal(g: GeracaoCarga): GeracaoCarga {
  const e = estadoReal(g.id, g.status, g.mensagem, ["GERANDO"] as const);
  return e.parada ? { ...g, status: "ERRO", mensagem: e.mensagem, andamento: null } : g;
}

export async function planoCargaCorrigida(confId: string): Promise<PlanoCarga> {
  const ctx = await lerContexto(confId);
  const ultima = await queryOne<Parameters<typeof linhaGeracao>[0]>(
    `${SELECT_GERACAO} where conferencia_id = @p0 order by criado_em desc offset 0 rows fetch next 1 rows only`,
    [confId],
  );
  return { ...montarPlano(ctx), ultima: ultima ? comEstadoReal(linhaGeracao(ultima)) : null };
}

// ── Geração ─────────────────────────────────────────────────────────────────

/** Valida as escolhas da tela contra o plano e dispara a geração. */
export async function iniciarGeracao(
  confId: string,
  escolhas: EscolhaCarga[],
  usuario: { login: string; nome?: string | null },
): Promise<{ id: string }> {
  const plano = montarPlano(await lerContexto(confId));
  if (!plano.disponivel)
    throw recusa(400, plano.porqueNao ?? "Não dá para gerar a carga corrigida.");
  const validas = validarEscolhas(plano.itens, escolhas);
  if (!validas.length) throw recusa(400, "Marque ao menos uma correção.");
  // Só conta a que roda de fato neste processo (1.4.1): a que parou sem
  // gravar o fim (serviço reiniciou, banco sem espaço) não segura as outras.
  const rodando = (
    await query<{ id: string; usuario_nome: string | null }>(
      `select id, coalesce(usuario_nome, usuario) as usuario_nome from conferencias_cargas
        where status = 'GERANDO'`,
    )
  ).find((r) => estaRodando(r.id));
  if (rodando)
    throw recusa(
      409,
      `Já há uma carga corrigida sendo gerada (${rodando.usuario_nome ?? "outro usuário"}). Aguarde ela terminar.`,
    );
  const id = `cc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await execute(
    `insert into conferencias_cargas (id, conferencia_id, usuario, usuario_nome, status, escolhas, andamento)
     values (@p0, @p1, @p2, @p3, 'GERANDO', @p4, @p5)`,
    [
      id,
      confId,
      usuario.login,
      usuario.nome || usuario.login,
      JSON.stringify(validas),
      JSON.stringify({ fase: FASES_CARGA.preparando }),
    ],
  );
  void executarGeracao(id);
  return { id };
}

/** Só os motivos do plano; o valor escolhido tem de ser uma opção válida. */
export function validarEscolhas(itens: ItemCarga[], escolhas: EscolhaCarga[]): EscolhaCarga[] {
  const out: EscolhaCarga[] = [];
  for (const e of escolhas) {
    const item = itens.find((i) => i.chave === e.chave);
    if (!item || out.some((o) => o.chave === e.chave)) continue;
    if (item.editavel?.tipo === "funcao") {
      const valor =
        e.valor && item.editavel.opcoes.includes(e.valor) ? e.valor : item.editavel.padrao;
      out.push({ chave: e.chave, valor });
    } else if (item.editavel?.tipo === "texto") {
      const valor = (e.valor ?? "").trim().slice(0, 100) || item.editavel.padrao;
      out.push({ chave: e.chave, valor });
    } else out.push({ chave: e.chave });
  }
  return out;
}

async function andamento(id: string, a: { fase: string; feitas?: number; total?: number }) {
  await execute(`update conferencias_cargas set andamento = @p1 where id = @p0`, [
    id,
    JSON.stringify(a),
  ]);
}

/** Uma célula a trocar num conexo. */
interface Edicao {
  campo: string;
  campoRotulo: string;
  valor: string | number;
  cor: CorCorrecao;
  chave: string;
  numero: number;
  titulo: string;
  nota: string;
  /** Texto do "depois" na aba Correções. */
  depois: string;
}

/** Uma linha da aba Correções. */
interface LinhaCorrecao {
  linha: number | null;
  conexoId: string;
  obra: string;
  coluna: string;
  antes: string;
  depois: string;
  motivo: string;
  situacao: string;
  cor: CorCorrecao;
}

async function executarGeracao(jobId: string): Promise<void> {
  // Antes do primeiro await: quem disparou já vê a geração como rodando.
  comecou(jobId);
  const pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-carga-corrigida-"));
  const tempos: Record<string, number> = {};
  const medir = async <T>(nome: string, fn: () => Promise<T>): Promise<T> => {
    const t = Date.now();
    try {
      return await fn();
    } finally {
      tempos[nome] = Math.round((Date.now() - t) / 100) / 10;
    }
  };
  const testeId = `teste-${jobId}`.slice(0, 40);
  try {
    const job = await queryOne<{ conferencia_id: string; escolhas: string }>(
      `select conferencia_id, escolhas from conferencias_cargas where id = @p0`,
      [jobId],
    );
    if (!job) return;
    const confId = job.conferencia_id;
    const escolhas = JSON.parse(job.escolhas) as EscolhaCarga[];

    // ── 1. As correções, por conexo ───────────────────────────────────────
    const ctx = await lerContexto(confId);
    const plano = montarPlano(ctx);
    if (!plano.disponivel || !ctx.arquivo || !ctx.conferencia.importId)
      throw recusa(400, plano.porqueNao ?? "Não dá para gerar a carga corrigida.");
    const importId = ctx.conferencia.importId;
    const escolhidas = new Map(validarEscolhas(plano.itens, escolhas).map((e) => [e.chave, e]));
    const motivoPorChave = new Map(ctx.motivos.map((m) => [m.chave, m]));
    const dataConf = dataBR(ctx.conferencia.criadoEm);

    const edicoes = new Map<string, Edicao[]>();
    const obraDe = new Map<string, string>();
    /** Conexos pendentes: a linha deles é procurada na planilha também. */
    const pendentes = new Map<string, { motivo: string; porque: string }>();
    const correcoes: LinhaCorrecao[] = [];

    await medir("preparar", async () => {
      for (const item of plano.itens) {
        const m = motivoPorChave.get(item.chave)!;
        const escolha = escolhidas.get(item.chave);
        const motivoTxt = `${item.numero}. ${item.titulo}`;
        for await (const l of linhasDoMotivo(confId, item.chave)) {
          obraDe.set(l.conexoId, l.dados.o);
          if (!escolha) {
            pendentes.set(l.conexoId, {
              motivo: motivoTxt,
              porque: "Correção desmarcada na tela.",
            });
            continue;
          }
          const lista = edicoes.get(l.conexoId) ?? [];
          const comum = { chave: item.chave, numero: item.numero, titulo: item.titulo };
          if (item.tipo === "funcao") {
            const { alvo } = lerChaveFuncao(item.chave);
            lista.push({
              ...comum,
              campo: COLUNA_FUNCAO,
              campoRotulo: "Forma de Participação",
              valor: escolha.valor!,
              depois: escolha.valor!,
              cor: "funcao",
              nota: `O SharePoint calcula este conexo como “${CONSIDERAR_ROTULO[alvo] ?? alvo}”.`,
            });
          } else if (item.tipo === "contrato") {
            lista.push({
              ...comum,
              campo: COLUNA_INSTRUMENTO,
              campoRotulo: "Instrumento de Licenciamento",
              valor: escolha.valor!,
              depois: escolha.valor!,
              cor: "contrato",
              nota: "Sem Instrumento de Licenciamento a carga não criava o contrato de venda, e o Valor Bruto ficava zero.",
            });
          } else {
            for (const k of (m.insumos ?? []) as (keyof CalculadosInput)[]) {
              const [sis, sp] = l.dados.i[k] ?? [null, null];
              const d = decidirCelula(k, sis, sp);
              if (d === "manter") continue;
              if (d === "decidir") {
                correcoes.push({
                  linha: null,
                  conexoId: l.conexoId,
                  obra: l.dados.o,
                  coluna: rotuloDoInsumo(k),
                  antes: formatarInsumo(k, sis),
                  depois: "",
                  motivo: motivoTxt,
                  situacao: "Pendente: em branco no SharePoint",
                  cor: "pendente",
                });
                continue;
              }
              const valor = valorDoSharepointParaPlanilha(k, sp);
              if (valor === null) continue;
              lista.push({
                ...comum,
                campo: CORRIGIVEIS_PELA_PLANILHA[k],
                campoRotulo: rotuloDoInsumo(k),
                valor,
                depois: formatarInsumo(k, sp),
                cor: "insumo",
                nota: `Valor do SharePoint: ${formatarInsumo(k, sp)}.`,
              });
            }
          }
          if (lista.length) edicoes.set(l.conexoId, lista);
        }
      }
      for (const p of plano.pendentes) {
        for await (const l of linhasDoMotivo(confId, p.chave)) {
          obraDe.set(l.conexoId, l.dados.o);
          pendentes.set(l.conexoId, { motivo: `${p.numero}. ${p.titulo}`, porque: p.porque });
        }
      }
    });
    if (!edicoes.size) throw recusa(400, "As correções marcadas não têm nenhuma célula a trocar.");

    // Linha da planilha → conexo: a carga registrou a linha de cada conexo
    // criado (`conexoNovo`) e de cada atualização. O ID escrito na linha
    // cobre o resto.
    const conexoDaLinha = new Map<number, string>();
    for (const r of await query<{ chave: string; valor: string }>(
      `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
      [importId],
    ))
      conexoDaLinha.set(Number(r.chave), String(r.valor));
    for (const r of await query<{ linha: number; registro_id: string }>(
      `select min(linha) as linha, registro_id from conexos_import_alteracoes
        where import_id = @p0 and entidade = 'conexo' group by registro_id`,
      [importId],
    ))
      if (!conexoDaLinha.has(Number(r.linha)))
        conexoDaLinha.set(Number(r.linha), String(r.registro_id));

    // ── 2. A planilha ─────────────────────────────────────────────────────
    await andamento(jobId, { fase: FASES_CARGA.copiando });
    const arq = await queryOne<{ conteudo: Buffer }>(
      `select conteudo from conexos_audit_arquivo where audit_id = @p0`,
      [ctx.arquivo.auditId],
    );
    if (!arq?.conteudo) throw new Error("A planilha da carga não foi encontrada na Auditoria.");
    const destino = join(pasta, "carga-corrigida.xlsx");
    const r = await medir("copiar", () =>
      gravarCargaCorrigida(arq.conteudo, destino, {
        edicoes,
        pendentes,
        conexoDaLinha,
        dataConf,
        aoProgredir: (feitas) => andamento(jobId, { fase: FASES_CARGA.copiando, feitas }),
      }),
    );

    for (const c of r.correcoes) correcoes.push({ ...c, obra: obraDe.get(c.conexoId) ?? "" });
    const achados = new Set(r.correcoes.map((c) => c.conexoId));
    const naoAchados = [...edicoes.keys()].filter((id) => !achados.has(id));
    for (const id of naoAchados)
      correcoes.push({
        linha: null,
        conexoId: id,
        obra: obraDe.get(id) ?? "",
        coluna: "",
        antes: "",
        depois: "",
        motivo: edicoes.get(id)![0]
          ? `${edicoes.get(id)![0].numero}. ${edicoes.get(id)![0].titulo}`
          : "",
        situacao: "Pendente: o conexo não foi achado na planilha da carga",
        cor: "pendente",
      });
    for (const [id, p] of pendentes)
      correcoes.push({
        linha: r.linhaDoPendente.get(id) ?? null,
        conexoId: id,
        obra: obraDe.get(id) ?? "",
        coluna: "",
        antes: "",
        depois: "",
        motivo: p.motivo,
        situacao: `Pendente: ${p.porque}`,
        cor: "pendente",
      });
    // As abas novas entram no arquivo já gravado (são pequenas).
    await medir("abas", () =>
      acrescentarAbas(destino, join(pasta, "final.xlsx"), {
        correcoes,
        dataConf,
        arquivoNome: ctx.arquivo!.nome,
      }),
    );
    const final = join(pasta, "final.xlsx");

    // ── 3. O teste de importação ──────────────────────────────────────────
    await andamento(jobId, { fase: FASES_CARGA.testando });
    const teste = await medir("testar", () => testarImportacao(final, testeId, r.trocas));

    // ── 4. Guardar ────────────────────────────────────────────────────────
    await andamento(jobId, { fase: FASES_CARGA.guardando });
    const tamanho = (await stat(final)).size;
    const porMotivo = new Map<string, { chave: string; titulo: string; celulas: number }>();
    for (const t of r.trocas) {
      const p = porMotivo.get(t.chave) ?? {
        chave: t.chave,
        titulo: `${t.numero}. ${t.titulo}`,
        celulas: 0,
      };
      p.celulas++;
      porMotivo.set(t.chave, p);
    }
    const resultado: ResultadoCarga = {
      celulas: r.trocas.length,
      linhas: new Set(r.trocas.map((t) => t.linha)).size,
      pendentes: new Set(correcoes.filter((c) => c.cor === "pendente").map((c) => c.conexoId)).size,
      naoAchados: naoAchados.length,
      porMotivo: [...porMotivo.values()],
      tamanho,
      teste,
      tempos,
    };
    const base = ctx.arquivo.nome.replace(/\.xlsx$/i, "");
    const nome = `${base.slice(0, 120)} - corrigida.xlsx`;
    const bytes = await readFile(final);
    const pool = await getPool();
    const ok = !teste.bloqueios.length && !teste.divergentes.length;
    await pool
      .request()
      .input("id", sql.NVarChar(40), jobId)
      // A reprovada também fica guardada, para o suporte ver o que houve; o
      // download só entrega a PRONTA (`arquivoDaGeracao`).
      .input("conteudo", sql.VarBinary(sql.MAX), bytes)
      .input("resultado", sql.NVarChar(sql.MAX), JSON.stringify(resultado))
      .input("nome", sql.NVarChar(400), nome)
      .input("status", sql.NVarChar(20), ok ? "PRONTA" : "ERRO")
      .input(
        "mensagem",
        sql.NVarChar(1000),
        ok
          ? null
          : "O teste de importação da planilha gerada não passou. O arquivo não foi liberado; veja o detalhe do teste.",
      )
      .query(
        `update conferencias_cargas
            set status = @status, conteudo = @conteudo, resultado = @resultado, arquivo_nome = @nome,
                mensagem = @mensagem, andamento = null, concluida_em = sysdatetimeoffset()
          where id = @id`,
      );
  } catch (e) {
    const { registrarErro } = await import("@/lib/log");
    const dono = await queryOne<{ usuario: string | null }>(
      `select usuario from conferencias_cargas where id = @p0`,
      [jobId],
    ).catch(() => null);
    if (!(e as { statusCode?: number }).statusCode)
      await registrarErro("Carga corrigida pela Conferência", e, {
        usuario: dono?.usuario ?? null,
        contexto: { geracao: jobId },
      }).catch(() => {});
    const prefixo = "A geração parou com um erro: ";
    await execute(
      `update conferencias_cargas
          set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset()
        where id = @p0`,
      [jobId, `${prefixo}${mensagemDoErro(e)}`.slice(0, 1000)],
    ).catch(() =>
      // Nem o ERRO entrou (o banco recusa gravar): a tela lê o motivo daqui.
      registrarParada(jobId, e, prefixo),
    );
  } finally {
    terminou(jobId);
    await limparTeste(testeId).catch(() => {});
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}

// ── O filtro da aba ─────────────────────────────────────────────────────────

/** Uma célula trocada: onde, o quê e o texto que a leitura deve devolver. */
interface Troca {
  linha: number;
  campo: string;
  esperado: string;
  chave: string;
  numero: number;
  titulo: string;
}

interface OpcoesGravacao {
  edicoes: Map<string, Edicao[]>;
  pendentes: Map<string, unknown>;
  conexoDaLinha: Map<number, string>;
  dataConf: string;
  aoProgredir?: (linhas: number) => Promise<void>;
}

/** Entradas que vêm antes das abas no zip (ver `reordenarZip`). */
const CABECA_DO_ZIP = [
  "[Content_Types].xml",
  "_rels/.rels",
  "xl/workbook.xml",
  "xl/_rels/workbook.xml.rels",
  "xl/styles.xml",
];

/** Caminho relativo de um alvo de relação, a partir da pasta da origem. */
function resolverAlvo(pastaOrigem: string, alvo: string): string {
  if (alvo.startsWith("/")) return alvo.slice(1);
  const partes = pastaOrigem.split("/").filter(Boolean);
  for (const p of alvo.split("/")) {
    if (p === "..") partes.pop();
    else if (p !== ".") partes.push(p);
  }
  return partes.join("/");
}

/** A primeira aba do workbook: o caminho dela no zip. */
function primeiraAba(workbook: string, rels: string): { caminho: string } {
  const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbook)?.[1];
  const rel = rid
    ? new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*>`).exec(rels)?.[0]
    : undefined;
  const alvo = rel ? /\bTarget="([^"]+)"/.exec(rel)?.[1] : undefined;
  if (!alvo) throw new Error("Não achamos a primeira aba da planilha da carga.");
  return { caminho: resolverAlvo("xl", alvo) };
}

class FiltroAba extends Transform {
  private dec = new StringDecoder("utf8");
  private buf = "";
  private cauda: string | null = null;
  private cabecalho: { num: number; xml: string }[] | null = [];
  linhas = 0;

  constructor(
    private readonly linha: (num: number, xml: string) => string,
    private readonly cabecalhos: (linhas: { num: number; xml: string }[]) => string,
    private readonly fim: (cauda: string) => string,
  ) {
    super();
  }

  _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback) {
    try {
      this.buf += this.dec.write(chunk);
      this.drenar(false);
      cb();
    } catch (e) {
      cb(e as Error);
    }
  }

  _flush(cb: TransformCallback) {
    try {
      this.buf += this.dec.end();
      this.drenar(true);
      cb();
    } catch (e) {
      cb(e as Error);
    }
  }

  private soltarCabecalho(out: string[]) {
    if (this.cabecalho) {
      out.push(this.cabecalhos(this.cabecalho));
      this.cabecalho = null;
    }
  }

  private drenar(final: boolean) {
    if (this.cauda !== null) {
      this.cauda += this.buf;
      this.buf = "";
      if (final) this.push(this.fim(this.cauda));
      return;
    }
    const s = this.buf;
    const out: string[] = [];
    let pos = 0;
    for (;;) {
      const ini = s.indexOf("<row", pos);
      const fimDados = s.indexOf("</sheetData>", pos);
      if (fimDados >= 0 && (ini < 0 || fimDados < ini)) {
        out.push(s.slice(pos, fimDados));
        this.soltarCabecalho(out);
        this.cauda = s.slice(fimDados);
        pos = s.length;
        break;
      }
      if (ini < 0) break;
      const prox = s[ini + 4];
      if (prox === undefined) break;
      if (prox !== " " && prox !== ">" && prox !== "/") {
        // `<rowBreaks>` e afins: não é linha.
        out.push(s.slice(pos, ini + 4));
        pos = ini + 4;
        continue;
      }
      const fimTag = s.indexOf(">", ini);
      if (fimTag < 0) break;
      let fim: number;
      if (s[fimTag - 1] === "/") fim = fimTag + 1;
      else {
        const f = s.indexOf("</row>", fimTag);
        if (f < 0) break;
        fim = f + 6;
      }
      out.push(s.slice(pos, ini));
      const xml = s.slice(ini, fim);
      const num = numeroDaLinha(xml) ?? -1;
      this.linhas++;
      if (this.cabecalho && num >= 1 && num <= 2) this.cabecalho.push({ num, xml });
      else {
        this.soltarCabecalho(out);
        out.push(this.linha(num, xml));
      }
      pos = fim;
    }
    if (this.cauda === null) {
      // O que sobrou é o começo de uma linha incompleta, ou texto entre
      // linhas: guarda só o necessário para não partir uma tag ao meio.
      const resto = s.slice(pos);
      const corte =
        resto.indexOf("<row") >= 0 ? resto.indexOf("<row") : Math.max(0, resto.length - 16);
      out.push(resto.slice(0, corte));
      this.buf = resto.slice(corte);
      if (final) {
        this.soltarCabecalho(out);
        out.push(this.buf);
        this.buf = "";
      }
    } else {
      this.buf = "";
      if (final) out.push(this.fim(this.cauda));
    }
    if (out.length) this.push(out.join(""));
  }
}

async function gravarCargaCorrigida(
  original: Buffer,
  destino: string,
  o: OpcoesGravacao,
): Promise<{
  trocas: Troca[];
  correcoes: LinhaCorrecao[];
  linhaDoPendente: Map<string, number>;
}> {
  const zip = await JSZip.loadAsync(original);
  const ler = async (n: string) => (zip.file(n) ? await zip.file(n)!.async("string") : null);
  const workbook = (await ler("xl/workbook.xml")) ?? "";
  const wbRels = (await ler("xl/_rels/workbook.xml.rels")) ?? "";
  const { caminho: aba } = primeiraAba(workbook, wbRels);
  const pastaAba = aba.slice(0, aba.lastIndexOf("/"));
  const nomeAba = aba.slice(aba.lastIndexOf("/") + 1);
  const relsAba = `${pastaAba}/_rels/${nomeAba}.rels`;
  const ssCaminho = (() => {
    const t = /<Relationship\b[^>]*\bType="[^"]*\/sharedStrings"[^>]*>/.exec(wbRels)?.[0];
    const alvo = t ? /\bTarget="([^"]+)"/.exec(t)?.[1] : undefined;
    return alvo ? resolverAlvo("xl", alvo) : "xl/sharedStrings.xml";
  })();
  const compartilhadas = lerStringsCompartilhadas((await ler(ssCaminho)) ?? "");

  // Estilos: um clone colorido de CADA estilo, por cor usada — o styles.xml
  // vai na frente da aba no zip e precisa estar pronto antes de ela passar.
  const estilos = new EstilosCorrecao((await ler("xl/styles.xml")) ?? "");
  const coresUsadas = new Set<CorCorrecao>();
  for (const l of o.edicoes.values()) for (const e of l) coresUsadas.add(e.cor);
  const nXfs = /<cellXfs\b[^>]*\bcount="(\d+)"/.exec((await ler("xl/styles.xml")) ?? "")?.[1];
  for (let i = 0; i < Number(nXfs ?? 1); i++) for (const c of coresUsadas) estilos.estilo(i, c);

  // Comentários da aba: os que ela já tem, ou partes novas.
  const rels = await ler(relsAba);
  const alvoRel = (tipo: string) => {
    const t = rels
      ? new RegExp(`<Relationship\\b[^>]*\\bType="[^"]*/${tipo}"[^>]*>`).exec(rels)?.[0]
      : undefined;
    const alvo = t ? /\bTarget="([^"]+)"/.exec(t)?.[1] : undefined;
    return alvo ? resolverAlvo(pastaAba, alvo) : null;
  };
  const comentariosExist = alvoRel("comments");
  const vmlExist = alvoRel("vmlDrawing");
  const novosComentarios = !comentariosExist;
  const caminhoComentarios = comentariosExist ?? "xl/comments_sgconexos.xml";
  const caminhoVml = vmlExist ?? "xl/drawings/vmlDrawing_sgconexos.vml";
  const ridVml = "rIdSgcVml";

  // Linha 1 e 2: qual tem os ids técnicos (a outra tem os títulos).
  const colunaDoCampo = new Map<string, number>();
  const rotuloDaColuna = new Map<number, string>();
  let colunaId = 0;
  const camposUsados = new Set<string>();
  const corDoCampo = new Map<string, CorCorrecao>();
  for (const l of o.edicoes.values())
    for (const e of l) {
      camposUsados.add(e.campo);
      corDoCampo.set(e.campo, e.cor);
    }

  const trocas: Troca[] = [];
  const correcoes: LinhaCorrecao[] = [];
  const comentarios: Comentario[] = [];
  const linhaDoPendente = new Map<string, number>();
  /** Conexos já corrigidos: com ID repetido, a importação só leva a primeira linha. */
  const feitos = new Set<string>();
  let vistas = 0;
  const textos = (xml: string) =>
    new Map(celulasDaLinha(xml).map((c) => [c.coluna, textoDaCelula(c, compartilhadas).trim()]));

  const filtro = new FiltroAba(
    (num, xml) => {
      if (o.aoProgredir && ++vistas % 20_000 === 0) void o.aoProgredir(vistas).catch(() => {});
      let conexo = o.conexoDaLinha.get(num);
      if (!conexo || (!o.edicoes.has(conexo) && !o.pendentes.has(conexo))) {
        if (!colunaId) return xml;
        const id = celulasDaLinha(xml).find((c) => c.coluna === colunaId);
        const t = id ? textoDaCelula(id, compartilhadas).trim() : "";
        if (t && (o.edicoes.has(t) || o.pendentes.has(t))) conexo = t;
        else return xml;
      }
      if (o.pendentes.has(conexo)) linhaDoPendente.set(conexo, num);
      const eds = o.edicoes.get(conexo);
      if (!eds?.length || feitos.has(conexo)) return xml;
      const daLinha: TrocaNaLinha[] = [];
      const usadas: Edicao[] = [];
      for (const e of eds) {
        const col = colunaDoCampo.get(e.campo);
        if (!col || daLinha.some((d) => d.coluna === col)) continue;
        daLinha.push({ coluna: col, valor: e.valor, cor: e.cor });
        usadas.push(e);
      }
      if (!daLinha.length) return xml;
      feitos.add(conexo);
      const { xml: nova, antes } = reescreverLinha(xml, num, daLinha, estilos);
      for (const e of usadas) {
        const col = colunaDoCampo.get(e.campo)!;
        const era = textoDaCelula(antes.get(col), compartilhadas).trim();
        trocas.push({
          linha: num,
          campo: e.campo,
          esperado:
            typeof e.valor === "number"
              ? numeroDaPlanilhaParaTexto(e.valor, casasDoCampo(e.campo))
              : e.valor.trim(),
          chave: e.chave,
          numero: e.numero,
          titulo: e.titulo,
        });
        correcoes.push({
          linha: num,
          conexoId: conexo,
          obra: "",
          coluna: `${semAsterisco(rotuloDaColuna.get(col) || e.campoRotulo)} (${letraColuna(col)})`,
          antes: era || "(vazio)",
          depois: e.depois,
          motivo: `${e.numero}. ${e.titulo}`,
          situacao: "Corrigida",
          cor: e.cor,
        });
        comentarios.push({
          linha: num,
          coluna: col,
          texto:
            `Carga corrigida pela Conferência de ${o.dataConf}.\n` +
            `Cartão ${e.numero}: ${e.titulo}\n` +
            `Era: ${era || "(vazio)"}\n${e.nota}`,
        });
      }
      return nova;
    },
    (cab) => {
      const comIds = cab.find((c) => [...textos(c.xml).values()].includes("id"));
      if (comIds) {
        for (const [col, t] of textos(comIds.xml)) if (t) colunaDoCampo.set(t, col);
        colunaId = colunaDoCampo.get("id") ?? 0;
      }
      const rotulos = cab.find((c) => c !== comIds);
      if (rotulos) for (const [col, t] of textos(rotulos.xml)) rotuloDaColuna.set(col, t);
      return cab
        .map((c) => {
          if (c !== rotulos) return c.xml;
          const pintar: TrocaNaLinha[] = [];
          for (const campo of camposUsados) {
            const col = colunaDoCampo.get(campo);
            if (col) pintar.push({ coluna: col, valor: null, cor: corDoCampo.get(campo)! });
          }
          return pintar.length ? reescreverLinha(c.xml, c.num, pintar, estilos).xml : c.xml;
        })
        .join("");
    },
    (cauda) =>
      novosComentarios && comentarios.length ? inserirLegacyDrawing(cauda, ridVml) : cauda,
  );

  // As partes que dependem do que o filtro achou vão DEPOIS da aba no zip, e
  // o JSZip só as lê quando chega nelas: a aba já terá passado inteira.
  let terminou!: () => void;
  const fimDaAba = new Promise<void>((ok) => (terminou = ok));
  filtro.on("end", () => terminou());
  // Em BYTES UTF-8: um texto que chega ao JSZip por promessa é gravado como
  // "string binária" (um byte por caractere), e o "Ó" dos comentários do
  // modelo saía inválido — o Excel recusava abrir o arquivo.
  const depois = (fn: () => Promise<string> | string) =>
    fimDaAba.then(fn).then((s) => Buffer.from(s, "utf8"));

  const saida = new JSZip();
  const nomes = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const dependentes = new Set([relsAba, caminhoComentarios, caminhoVml]);
  // As strings compartilhadas vão logo depois da cabeça, antes das abas: o
  // leitor da importação segura cada aba que chega antes delas e solta as que
  // chegam depois na hora. Na planilha do Excel elas vêm depois das abas, e as
  // abas novas (Correções, Legenda), gravadas no fim, eram entregues PRIMEIRO:
  // a importação lia a aba Correções como se fosse a carga.
  const cabeca = [...CABECA_DO_ZIP, ssCaminho].filter((n) => zip.file(n));
  const ordem = [...cabeca, ...nomes.filter((n) => !cabeca.includes(n) && !dependentes.has(n))];
  let tipos = (await ler("[Content_Types].xml")) ?? "";
  if (novosComentarios) {
    if (!/Extension="vml"/.test(tipos))
      tipos = tipos.replace(
        "<Default ",
        '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Default ',
      );
    tipos = tipos.replace(
      "</Types>",
      `<Override PartName="/${caminhoComentarios}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/></Types>`,
    );
  }
  for (const n of ordem) {
    if (n === "[Content_Types].xml") saida.file(n, tipos);
    else if (n === "xl/styles.xml") saida.file(n, estilos.paraXml());
    else if (n === aba) saida.file(n, zip.file(n)!.nodeStream("nodebuffer").pipe(filtro));
    else saida.file(n, zip.file(n)!.nodeStream("nodebuffer"));
  }
  // Rels da aba, comentários e formas. Se nenhuma célula for trocada a geração
  // para logo depois (ver abaixo), e estas partes nem chegam a ser usadas.
  saida.file(
    relsAba,
    depois(() => {
      if (!novosComentarios) return rels ?? "";
      const base =
        rels ??
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
      return base.replace(
        "</Relationships>",
        `<Relationship Id="rIdSgcComentarios" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="${caminhoRelativo(pastaAba, caminhoComentarios)}"/>` +
          `<Relationship Id="${ridVml}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="${caminhoRelativo(pastaAba, caminhoVml)}"/></Relationships>`,
      );
    }),
  );
  saida.file(
    caminhoComentarios,
    depois(async () =>
      novosComentarios
        ? comentariosNovos(comentarios)
        : acrescentarComentarios((await ler(caminhoComentarios)) ?? "", comentarios),
    ),
  );
  saida.file(
    caminhoVml,
    depois(async () => {
      if (novosComentarios) return vmlNovo(comentarios, 1025);
      const vml = (await ler(caminhoVml)) ?? "";
      return acrescentarVml(vml, comentarios, Math.max(1024, maiorIdVml(vml)) + 1);
    }),
  );

  await pipeline(
    saida.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "DEFLATE" }),
    createWriteStream(destino),
  );
  if (!trocas.length)
    throw recusa(
      400,
      "Nenhum conexo das correções marcadas foi achado na planilha da carga, ou ela não tem as colunas a corrigir.",
    );
  return { trocas, correcoes, linhaDoPendente };
}

/** O caminho de `alvo` visto da pasta `de` (as duas a partir da raiz do zip). */
function caminhoRelativo(de: string, alvo: string): string {
  const a = de.split("/").filter(Boolean);
  const b = alvo.split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
}

// ── As abas novas ───────────────────────────────────────────────────────────

async function acrescentarAbas(
  origem: string,
  destino: string,
  o: { correcoes: LinhaCorrecao[]; dataConf: string; arquivoNome: string },
): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(origem));
  const ler = async (n: string) => (zip.file(n) ? await zip.file(n)!.async("string") : "");
  const estilos = new EstilosCorrecao(await ler("xl/styles.xml"));
  const f = estilos.fixos;

  const ordenadas = [...o.correcoes].sort(
    (a, b) =>
      Number(a.cor === "pendente") - Number(b.cor === "pendente") ||
      (a.linha ?? Infinity) - (b.linha ?? Infinity) ||
      a.conexoId.localeCompare(b.conexoId),
  );
  const cab = [
    "Cor",
    "Linha",
    "ID",
    "Obra",
    "Coluna",
    "Antes",
    "Depois",
    "Cartão da conferência",
    "Situação",
  ];
  const correcoes: CelulaAba[][] = [
    cab.map((v) => ({ v, s: f.cabecalho })),
    ...ordenadas.map((c) => [
      { v: CORES[c.cor].letra, s: f.cor[c.cor] },
      { v: c.linha },
      { v: Number.isFinite(Number(c.conexoId)) ? Number(c.conexoId) : c.conexoId },
      { v: c.obra },
      { v: c.coluna },
      { v: c.antes },
      { v: c.depois, s: c.cor === "pendente" ? 0 : f.cor[c.cor] },
      { v: c.motivo },
      { v: c.situacao },
    ]),
  ];
  const conta = (cor: CorCorrecao) => o.correcoes.filter((c) => c.cor === cor).length;
  const legenda: CelulaAba[][] = [
    [{ v: `Correções da carga “${o.arquivoNome}”`, s: f.titulo }],
    [
      {
        v: `Gerada pelo SGConexos a partir da Conferência com o SharePoint de ${o.dataConf}, em ${new Date().toLocaleString("pt-BR")}.`,
        s: f.texto,
      },
    ],
    [],
    [
      { v: "Cor", s: f.cabecalho },
      { v: "O que foi corrigido", s: f.cabecalho },
      { v: "Células", s: f.cabecalho },
    ],
    ...(Object.keys(CORES) as CorCorrecao[]).map((k) => [
      { v: `${CORES[k].letra} · ${CORES[k].nome}`, s: f.cor[k] },
      { v: `${CORES[k].titulo}. ${CORES[k].descricao}`, s: f.texto },
      { v: conta(k) },
    ]),
    [],
    [{ v: "Observações", s: f.cabecalho }],
    [
      {
        v: "Só as células coloridas da aba Conexos mudaram; o resto é igual à planilha original da carga.",
        s: f.texto,
      },
    ],
    [{ v: "Cada célula corrigida tem um comentário com o valor anterior e o motivo.", s: f.texto }],
    [{ v: "A importação lê só a primeira aba (Conexos): estas abas não interferem.", s: f.texto }],
    [
      {
        v: "Para usar: desfaça a carga atual na Auditoria, importe esta planilha e faça uma conferência nova.",
        s: f.texto,
      },
    ],
    [
      {
        v: "Leve as mesmas correções ao SharePoint, senão a próxima extração traz os mesmos erros.",
        s: f.texto,
      },
    ],
  ];

  let workbook = await ler("xl/workbook.xml");
  let rels = await ler("xl/_rels/workbook.xml.rels");
  let tipos = await ler("[Content_Types].xml");
  const nums = Object.keys(zip.files)
    .map((n) => /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(n)?.[1])
    .filter(Boolean)
    .map(Number);
  let proximo = Math.max(0, ...nums) + 1;
  let sheetId =
    Math.max(0, ...[...workbook.matchAll(/\bsheetId="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const nomesUsados = new Set(
    [...workbook.matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g)].map((m) => m[1]),
  );
  const novas: { nome: string; xml: string }[] = [
    {
      nome: "Correções",
      xml: abaXml(correcoes, {
        larguras: [6, 9, 10, 34, 30, 26, 26, 46, 52],
        congelarLinhas: 1,
        filtroNaLinha: 1,
      }),
    },
    { nome: "Legenda", xml: abaXml(legenda, { larguras: [16, 90, 10] }) },
  ];
  const saida = new JSZip();
  const entradas: [string, string][] = [];
  for (const n of novas) {
    let nome = n.nome;
    for (let i = 2; nomesUsados.has(nome); i++) nome = `${n.nome} ${i}`;
    nomesUsados.add(nome);
    const arquivo = `xl/worksheets/sheet${proximo}.xml`;
    const rid = `rIdSgc${proximo}`;
    proximo++;
    workbook = workbook.replace(
      "</sheets>",
      `<sheet name="${nome}" sheetId="${sheetId++}" r:id="${rid}"/></sheets>`,
    );
    rels = rels.replace(
      "</Relationships>",
      `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${arquivo.slice("xl/worksheets/".length)}"/></Relationships>`,
    );
    tipos = tipos.replace(
      "</Types>",
      `<Override PartName="/${arquivo}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    );
    entradas.push([arquivo, n.xml]);
  }
  // O Excel guarda o filtro de cada aba como nome definido; sem ele o filtro
  // da aba Correções ainda funciona, então não é preciso mexer em definedNames.
  const nomes = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  // A ordem que `gravarCargaCorrigida` deixou (strings antes das abas) segue.
  for (const n of nomes) {
    if (n === "xl/workbook.xml") saida.file(n, workbook);
    else if (n === "xl/_rels/workbook.xml.rels") saida.file(n, rels);
    else if (n === "[Content_Types].xml") saida.file(n, tipos);
    else if (n === "xl/styles.xml") saida.file(n, estilos.paraXml());
    else saida.file(n, zip.file(n)!.nodeStream("nodebuffer"));
  }
  for (const [n, xml] of entradas) saida.file(n, xml);
  await pipeline(
    saida.generateNodeStream({ type: "nodebuffer", streamFiles: true, compression: "DEFLATE" }),
    createWriteStream(destino),
  );
}

// ── O teste de importação ───────────────────────────────────────────────────

async function limparTeste(testeId: string) {
  while (
    (await execute(`delete top (20000) from conexos_import_linhas where import_id = @p0`, [
      testeId,
    ])) > 0
  );
  await execute(`delete from conexos_import_pendencias where import_id = @p0`, [testeId]);
  await execute(`delete from conexos_import where id = @p0`, [testeId]);
}

/**
 * A planilha gerada passa pela leitura e pela conferência da importação, sem
 * aplicar nada, e cada célula trocada é lida de volta.
 */
async function testarImportacao(
  arquivo: string,
  testeId: string,
  trocas: Troca[],
): Promise<ResultadoCarga["teste"]> {
  await limparTeste(testeId);
  await execute(
    `insert into conexos_import (id, arquivo_nome, status, usuario, usuario_nome)
     values (@p0, 'carga-corrigida.xlsx', 'TESTE', 'sistema', 'Teste da carga corrigida')`,
    [testeId],
  );
  const leitura = await lerPlanilhaParaStaging(arquivo, testeId);
  if (leitura.erro)
    return { linhasLidas: 0, bloqueios: [leitura.erro], conferidas: 0, divergentes: [] };
  const pf = await verificarAntesDeAplicar(testeId, { inconsistencias: false });
  const divergentes: string[] = [];
  const porLinha = new Map<number, Troca[]>();
  for (const t of trocas) porLinha.set(t.linha, [...(porLinha.get(t.linha) ?? []), t]);
  const linhas = [...porLinha.keys()];
  for (let i = 0; i < linhas.length; i += 2_000) {
    const rows = await query<{ linha: number; celulas: string }>(
      `select linha, celulas from conexos_import_linhas
        where import_id = @p0 and linha in (select value from openjson(@p1))`,
      [testeId, JSON.stringify(linhas.slice(i, i + 2_000))],
    );
    const lidas = new Map(
      rows.map((r) => [Number(r.linha), JSON.parse(r.celulas) as Record<string, string>]),
    );
    for (const l of linhas.slice(i, i + 2_000))
      for (const t of porLinha.get(l)!) {
        const lido = (lidas.get(l)?.[t.campo] ?? "").trim();
        if (lido !== t.esperado && divergentes.length < 20)
          divergentes.push(`Linha ${l}, ${t.campo}: esperado “${t.esperado}”, lido “${lido}”.`);
      }
  }
  return {
    linhasLidas: leitura.totalLinhas,
    bloqueios: pf.bloqueios,
    conferidas: trocas.length,
    divergentes,
  };
}

/** Os bytes da planilha gerada, para o download. */
export async function arquivoDaGeracao(
  id: string,
): Promise<{ nome: string; conteudo: Buffer } | null> {
  const r = await queryOne<{ arquivo_nome: string | null; conteudo: Buffer | null }>(
    `select arquivo_nome, conteudo from conferencias_cargas where id = @p0 and status = 'PRONTA'`,
    [id],
  );
  return r?.conteudo
    ? { nome: r.arquivo_nome ?? "carga-corrigida.xlsx", conteudo: r.conteudo }
    : null;
}
