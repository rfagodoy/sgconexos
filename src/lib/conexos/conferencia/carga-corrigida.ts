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
import { lerTextoComTeto } from "../zip-teto";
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
import { comecou, estadoReal, registrarParada } from "./em-execucao";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { iniciarPulso, prazoMs, sqlDonoVivo } from "@/lib/trava-com-dono";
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

const dataBR = (data: Date | string) => new Date(data).toLocaleDateString("pt-BR");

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
  ).map((linha) => JSON.parse(linha.dados) as Motivo);
  let arquivo: Contexto["arquivo"] = null;
  let colunas: Contexto["colunas"] = null;
  if (conf.import_id) {
    const auditoria = await queryOne<{ id: string; arquivo_nome: string | null; criado_em: Date }>(
      `select top 1 a.id, a.arquivo_nome, a.criado_em
         from conexos_audit a join conexos_audit_arquivo f on f.audit_id = a.id
        where a.import_id = @p0
        order by a.criado_em desc`,
      [conf.import_id],
    );
    if (auditoria)
      arquivo = {
        auditId: auditoria.id,
        nome: auditoria.arquivo_nome ?? "carga.xlsx",
        criadoEm: auditoria.criado_em,
      };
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
          lista.flatMap((coluna, i) =>
            coluna.id ? [[coluna.id, { numero: i + 1, rotulo: coluna.rotulo || coluna.id }]] : [],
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
  ms.filter((motivo) => !motivo.chave.startsWith("so_") && motivo.onde !== "precisao");

/** O título da coluna sem a marca de obrigatória do modelo ("Forma de Participação *"). */
const semAsterisco = (titulo: string) => titulo.replace(/\s*\*\s*$/, "");

function nomeDaColuna(ctx: Contexto, id: string, rotulo: string): string {
  const coluna = ctx.colunas?.get(id);
  return coluna ? `${semAsterisco(coluna.rotulo)} (${letraColuna(coluna.numero)})` : rotulo;
}

/** A função e a classificação de um motivo `funcao:<ALVO>:<nome>`. */
function lerChaveFuncao(chave: string): { alvo: string; funcao: string } {
  const [, alvo, ...resto] = chave.split(":");
  return { alvo, funcao: resto.join(":") };
}

function porqueDoPendente(motivo: Motivo): string {
  if (motivo.chave === "nao_explicado")
    return "Sem motivo identificado: precisa de análise antes de corrigir.";
  if (motivo.chave.startsWith("regra:"))
    return "O SharePoint segue uma regra que o sistema não tem: é uma decisão, não um dado errado.";
  if (motivo.chave.endsWith(":vazio_no_sharepoint"))
    return "Em branco no SharePoint: o sistema não adivinha o valor certo.";
  if (motivo.chave === "arredondamento") return "Só arredondamento: não há dado errado.";
  if (motivo.chave === CHAVE_VENDA_BRUTA_SEM_CONTRATO)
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

  numerados(ctx.motivos).forEach((motivo, i) => {
    const numero = i + 1;
    const pendente = (porque: string) =>
      base.pendentes.push({
        chave: motivo.chave,
        numero,
        titulo: motivo.titulo,
        linhas: motivo.linhas,
        porque,
      });
    const semColuna = (id: string, rotulo: string) =>
      ctx.colunas && !ctx.colunas.has(id)
        ? `A planilha da carga não tem a coluna “${rotulo}”.`
        : null;

    if (motivo.chave === CHAVE_VENDA_SEM_INSTRUMENTO) {
      const falta = semColuna(COLUNA_INSTRUMENTO, "Instrumento de Licenciamento");
      if (falta) return void pendente(falta);
      base.itens.push({
        chave: motivo.chave,
        numero,
        titulo: motivo.titulo,
        detalhe: motivo.exemplo?.obra,
        linhas: motivo.linhas,
        tipo: "contrato",
        cor: "contrato",
        colunas: [nomeDaColuna(ctx, COLUNA_INSTRUMENTO, "Instrumento de Licenciamento")],
        antes: "(vazio)",
        depois: INSTRUMENTO_PADRAO,
        editavel: { tipo: "texto", padrao: INSTRUMENTO_PADRAO },
      });
      return;
    }

    if (motivo.chave.startsWith("funcao:")) {
      const { alvo, funcao } = lerChaveFuncao(motivo.chave);
      const rotulo = CONSIDERAR_ROTULO[alvo] ?? alvo;
      const opcoes = ctx.funcoes
        .filter((funcaoAtiva) => funcaoAtiva.considerar === alvo)
        .map((funcaoAtiva) => funcaoAtiva.nome);
      if (!opcoes.length)
        return void pendente(
          `Nenhuma função ativa tem o Considerar “${rotulo}” em Cadastros › Funções.`,
        );
      const falta = semColuna(COLUNA_FUNCAO, "Forma de Participação");
      if (falta) return void pendente(falta);
      base.itens.push({
        chave: motivo.chave,
        numero,
        titulo: motivo.titulo,
        detalhe: motivo.exemplo?.obra,
        linhas: motivo.linhas,
        tipo: "funcao",
        cor: "funcao",
        colunas: [nomeDaColuna(ctx, COLUNA_FUNCAO, "Forma de Participação")],
        antes: funcao,
        depois: opcoes[0],
        editavel: { tipo: "funcao", opcoes, padrao: opcoes[0] },
      });
      return;
    }

    if (temPlanilhaDeCorrecao(motivo) && !motivo.chave.endsWith(":vazio_no_sharepoint")) {
      const ks = (motivo.insumos ?? []) as (keyof CalculadosInput)[];
      const faltas = ks
        .map((insumo) => semColuna(CORRIGIVEIS_PELA_PLANILHA[insumo], rotuloDoInsumo(insumo)))
        .filter(Boolean);
      if (faltas.length) return void pendente(faltas.join(" "));
      base.itens.push({
        chave: motivo.chave,
        numero,
        titulo: motivo.titulo,
        detalhe: motivo.exemplo?.obra,
        linhas: motivo.linhas,
        tipo: "insumo",
        cor: "insumo",
        colunas: ks.map((insumo) =>
          nomeDaColuna(ctx, CORRIGIVEIS_PELA_PLANILHA[insumo], rotuloDoInsumo(insumo)),
        ),
        antes: motivo.exemplo?.sistema ? `ex.: ${motivo.exemplo.sistema}` : "valor da carga",
        depois: motivo.exemplo?.sharepoint
          ? `${motivo.exemplo.sharepoint} (valor do SharePoint)`
          : "valor do SharePoint",
      });
      return;
    }
    pendente(porqueDoPendente(motivo));
  });
  return { ...base, disponivel: true };
}

function linhaGeracao(linha: {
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
  const ler = <T>(texto: string | null): T | null => {
    try {
      return texto ? (JSON.parse(texto) as T) : null;
    } catch {
      return null;
    }
  };
  return {
    id: linha.id,
    status: linha.status,
    criadoEm: new Date(linha.criado_em).toISOString(),
    usuarioNome: linha.usuario_nome ?? linha.usuario,
    andamento: ler(linha.andamento),
    mensagem: linha.mensagem,
    arquivoNome: linha.arquivo_nome,
    resultado: ler(linha.resultado),
  };
}

/**
 * As colunas da geração. `vivo` (1.4.36): ela tem dono vivo, de qualquer
 * máquina; `@p<n>`/`@p<n+1>` = `instancia()`/`nomeInstancia()`.
 */
const selectGeracao = (pEu: string, pNome: string) =>
  `select id, status, criado_em, usuario, usuario_nome, andamento, mensagem, arquivo_nome, resultado,
          case when ${sqlDonoVivo(pEu, pNome)} then 1 else 0 end as vivo
     from conferencias_cargas`;

type LinhaGeracao = Parameters<typeof linhaGeracao>[0] & { vivo: number | boolean };

export async function obterGeracao(id: string): Promise<GeracaoCarga | null> {
  const linha = await queryOne<LinhaGeracao>(`${selectGeracao("@p1", "@p2")} where id = @p0`, [
    id,
    instancia(),
    nomeInstancia(),
  ]);
  return linha ? comEstadoReal(linha) : null;
}

/**
 * "GERANDO" só com dono vivo; parada, vira ERRO (1.4.1). Desde a 1.4.36 o
 * dono vem do banco: a geração que roda na OUTRA máquina não é parada.
 */
function comEstadoReal(linha: LinhaGeracao): GeracaoCarga {
  const geracao = linhaGeracao(linha);
  const situacao = estadoReal(
    {
      id: geracao.id,
      status: geracao.status,
      mensagem: geracao.mensagem,
      vivo: Boolean(Number(linha.vivo)),
    },
    ["GERANDO"] as const,
  );
  return situacao.parada
    ? { ...geracao, status: "ERRO", mensagem: situacao.mensagem, andamento: null }
    : geracao;
}

export async function planoCargaCorrigida(confId: string): Promise<PlanoCarga> {
  const ctx = await lerContexto(confId);
  const ultima = await queryOne<LinhaGeracao>(
    `${selectGeracao("@p1", "@p2")} where conferencia_id = @p0 order by criado_em desc offset 0 rows fetch next 1 rows only`,
    [confId, instancia(), nomeInstancia()],
  );
  return { ...montarPlano(ctx), ultima: ultima ? comEstadoReal(ultima) : null };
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
  // Só conta a que roda de fato (1.4.1): a que parou sem gravar o fim
  // (serviço reiniciou, banco sem espaço) não segura as outras. Desde a
  // 1.4.36 "de fato" é o dono vivo no BANCO, de qualquer das máquinas.
  const outraGerando = () =>
    queryOne<{ usuario_nome: string | null }>(
      `select top 1 coalesce(usuario_nome, usuario) as usuario_nome from conferencias_cargas
        where status = 'GERANDO' and ${sqlDonoVivo("@p0", "@p1")}`,
      [instancia(), nomeInstancia()],
    );
  const umaPorVez = (quem: string | null | undefined) =>
    recusa(
      409,
      `Já há uma carga corrigida sendo gerada (${quem ?? "outro usuário"}). Aguarde ela terminar.`,
    );
  const rodando = await outraGerando();
  if (rodando) throw umaPorVez(rodando.usuario_nome);
  const id = `cc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  // (1.4.36) Numa instrução só: confere de novo o "uma por vez" e cria a
  // geração já com a posse deste processo (sem dono, a outra máquina a
  // mostraria como interrompida). `updlock, holdlock` faz o pedido simultâneo
  // esperar este, e então ver a geração nova.
  // Lido ANTES do insert: a desistência local conta daqui (`iniciarPulso`).
  const tomadaEm = Date.now();
  const criou = await execute(
    `insert into conferencias_cargas
       (id, conferencia_id, usuario, usuario_nome, status, escolhas, andamento, dono, vivo_ate)
     select @p0, @p1, @p2, @p3, 'GERANDO', @p4, @p5, @p6,
            dateadd(millisecond, ${prazoMs()}, sysdatetimeoffset())
      where not exists (
        select 1 from conferencias_cargas with (updlock, holdlock)
         where status = 'GERANDO' and ${sqlDonoVivo("@p6", "@p7")})`,
    [
      id,
      confId,
      usuario.login,
      usuario.nome || usuario.login,
      JSON.stringify(validas),
      JSON.stringify({ fase: FASES_CARGA.preparando }),
      instancia(),
      nomeInstancia(),
    ],
  );
  if (!criou) throw umaPorVez((await outraGerando())?.usuario_nome);
  void executarGeracao(id, tomadaEm);
  return { id };
}

/** Só os motivos do plano; o valor escolhido tem de ser uma opção válida. */
export function validarEscolhas(itens: ItemCarga[], escolhas: EscolhaCarga[]): EscolhaCarga[] {
  const out: EscolhaCarga[] = [];
  for (const escolha of escolhas) {
    const item = itens.find((i) => i.chave === escolha.chave);
    if (!item || out.some((aceita) => aceita.chave === escolha.chave)) continue;
    if (item.editavel?.tipo === "funcao") {
      const valor =
        escolha.valor && item.editavel.opcoes.includes(escolha.valor)
          ? escolha.valor
          : item.editavel.padrao;
      out.push({ chave: escolha.chave, valor });
    } else if (item.editavel?.tipo === "texto") {
      const valor = (escolha.valor ?? "").trim().slice(0, 100) || item.editavel.padrao;
      out.push({ chave: escolha.chave, valor });
    } else out.push({ chave: escolha.chave });
  }
  return out;
}

/** O erro de quem parou porque a geração não é mais deste processo (1.4.36). */
function semPosse(id: string): Error {
  const erro = new Error(`A carga corrigida ${id} não é mais deste servidor.`);
  erro.name = "AbortError";
  return erro;
}

/** Só se a geração ainda é deste processo (1.4.36); senão, para. */
async function andamento(id: string, progresso: { fase: string; feitas?: number; total?: number }) {
  const linhas = await execute(
    `update conferencias_cargas set andamento = @p1 where id = @p0 and dono = @p2`,
    [id, JSON.stringify(progresso), instancia()],
  );
  if (!linhas) throw semPosse(id);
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

/**
 * Gera a carga corrigida `jobId`, que `iniciarGeracao` acabou de criar com a
 * posse deste processo (1.4.36). `tomadaEm` é o `Date.now()` lido antes do
 * insert. O pulso renova a posse; o andamento e o fim só gravam se ela ainda
 * é deste processo, e perdida a posse a geração para sem gravar mais nada.
 */
async function executarGeracao(jobId: string, tomadaEm: number): Promise<void> {
  comecou(jobId);
  const posse = iniciarPulso("conferencias_cargas", "id", jobId, tomadaEm);
  const pasta = await mkdtemp(join(pastaTemporaria(), "sgconexos-carga-corrigida-"));
  const tempos: Record<string, number> = {};
  const medir = async <T>(nome: string, fn: () => Promise<T>): Promise<T> => {
    const inicio = Date.now();
    try {
      return await fn();
    } finally {
      tempos[nome] = Math.round((Date.now() - inicio) / 100) / 10;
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
    const escolhidas = new Map(
      validarEscolhas(plano.itens, escolhas).map((escolha) => [escolha.chave, escolha]),
    );
    const motivoPorChave = new Map(ctx.motivos.map((motivo) => [motivo.chave, motivo]));
    const dataConf = dataBR(ctx.conferencia.criadoEm);

    const edicoes = new Map<string, Edicao[]>();
    const obraDe = new Map<string, string>();
    /** Conexos pendentes: a linha deles é procurada na planilha também. */
    const pendentes = new Map<string, { motivo: string; porque: string }>();
    const correcoes: LinhaCorrecao[] = [];

    await medir("preparar", async () => {
      for (const item of plano.itens) {
        const motivo = motivoPorChave.get(item.chave)!;
        const escolha = escolhidas.get(item.chave);
        const motivoTxt = `${item.numero}. ${item.titulo}`;
        for await (const linha of linhasDoMotivo(confId, item.chave)) {
          obraDe.set(linha.conexoId, linha.dados.o);
          if (!escolha) {
            pendentes.set(linha.conexoId, {
              motivo: motivoTxt,
              porque: "Correção desmarcada na tela.",
            });
            continue;
          }
          const lista = edicoes.get(linha.conexoId) ?? [];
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
            for (const insumo of (motivo.insumos ?? []) as (keyof CalculadosInput)[]) {
              const [sis, sp] = linha.dados.i[insumo] ?? [null, null];
              const decisao = decidirCelula(insumo, sis, sp);
              if (decisao === "manter") continue;
              if (decisao === "decidir") {
                correcoes.push({
                  linha: null,
                  conexoId: linha.conexoId,
                  obra: linha.dados.o,
                  coluna: rotuloDoInsumo(insumo),
                  antes: formatarInsumo(insumo, sis),
                  depois: "",
                  motivo: motivoTxt,
                  situacao: "Pendente: em branco no SharePoint",
                  cor: "pendente",
                });
                continue;
              }
              const valor = valorDoSharepointParaPlanilha(insumo, sp);
              if (valor === null) continue;
              lista.push({
                ...comum,
                campo: CORRIGIVEIS_PELA_PLANILHA[insumo],
                campoRotulo: rotuloDoInsumo(insumo),
                valor,
                depois: formatarInsumo(insumo, sp),
                cor: "insumo",
                nota: `Valor do SharePoint: ${formatarInsumo(insumo, sp)}.`,
              });
            }
          }
          if (lista.length) edicoes.set(linha.conexoId, lista);
        }
      }
      for (const pendente of plano.pendentes) {
        for await (const linha of linhasDoMotivo(confId, pendente.chave)) {
          obraDe.set(linha.conexoId, linha.dados.o);
          pendentes.set(linha.conexoId, {
            motivo: `${pendente.numero}. ${pendente.titulo}`,
            porque: pendente.porque,
          });
        }
      }
    });
    if (!edicoes.size) throw recusa(400, "As correções marcadas não têm nenhuma célula a trocar.");

    // Linha da planilha → conexo: a carga registrou a linha de cada conexo
    // criado (`conexoNovo`) e de cada atualização. O ID escrito na linha
    // cobre o resto.
    const conexoDaLinha = new Map<number, string>();
    for (const registro of await query<{ chave: string; valor: string }>(
      `select chave, valor from conexos_import_mapa where import_id = @p0 and tipo = 'conexoNovo'`,
      [importId],
    ))
      conexoDaLinha.set(Number(registro.chave), String(registro.valor));
    for (const registro of await query<{ linha: number; registro_id: string }>(
      `select min(linha) as linha, registro_id from conexos_import_alteracoes
        where import_id = @p0 and entidade = 'conexo' group by registro_id`,
      [importId],
    ))
      if (!conexoDaLinha.has(Number(registro.linha)))
        conexoDaLinha.set(Number(registro.linha), String(registro.registro_id));

    // ── 2. A planilha ─────────────────────────────────────────────────────
    await andamento(jobId, { fase: FASES_CARGA.copiando });
    const arq = await queryOne<{ conteudo: Buffer }>(
      `select conteudo from conexos_audit_arquivo where audit_id = @p0`,
      [ctx.arquivo.auditId],
    );
    if (!arq?.conteudo) throw new Error("A planilha da carga não foi encontrada na Auditoria.");
    const destino = join(pasta, "carga-corrigida.xlsx");
    const gravada = await medir("copiar", () =>
      gravarCargaCorrigida(arq.conteudo, destino, {
        edicoes,
        pendentes,
        conexoDaLinha,
        dataConf,
        aoProgredir: (feitas) => andamento(jobId, { fase: FASES_CARGA.copiando, feitas }),
      }),
    );

    for (const correcao of gravada.correcoes)
      correcoes.push({ ...correcao, obra: obraDe.get(correcao.conexoId) ?? "" });
    const achados = new Set(gravada.correcoes.map((correcao) => correcao.conexoId));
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
    for (const [id, pendente] of pendentes)
      correcoes.push({
        linha: gravada.linhaDoPendente.get(id) ?? null,
        conexoId: id,
        obra: obraDe.get(id) ?? "",
        coluna: "",
        antes: "",
        depois: "",
        motivo: pendente.motivo,
        situacao: `Pendente: ${pendente.porque}`,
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
    const teste = await medir("testar", () => testarImportacao(final, testeId, gravada.trocas));

    // ── 4. Guardar ────────────────────────────────────────────────────────
    await andamento(jobId, { fase: FASES_CARGA.guardando });
    const tamanho = (await stat(final)).size;
    const porMotivo = new Map<string, { chave: string; titulo: string; celulas: number }>();
    for (const troca of gravada.trocas) {
      const contagem = porMotivo.get(troca.chave) ?? {
        chave: troca.chave,
        titulo: `${troca.numero}. ${troca.titulo}`,
        celulas: 0,
      };
      contagem.celulas++;
      porMotivo.set(troca.chave, contagem);
    }
    const resultado: ResultadoCarga = {
      celulas: gravada.trocas.length,
      linhas: new Set(gravada.trocas.map((troca) => troca.linha)).size,
      pendentes: new Set(
        correcoes
          .filter((correcao) => correcao.cor === "pendente")
          .map((correcao) => correcao.conexoId),
      ).size,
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
    posse.sinal.throwIfAborted();
    const fim = await pool
      .request()
      .input("id", sql.NVarChar(40), jobId)
      .input("eu", sql.NVarChar(80), instancia())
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
          where id = @id and dono = @eu`,
      );
    if (!fim.rowsAffected[0]) throw semPosse(jobId);
  } catch (erro) {
    // (1.4.36) Parou porque a geração não é mais deste processo: quem a tomou
    // cuida dela. Nada de ERRO nem de Administração › Erros.
    if (posse.perdida() || (erro instanceof Error && erro.name === "AbortError")) {
      const { registrar } = await import("@/lib/log");
      registrar("aviso", "carga_corrigida.sem_posse", { geracao: jobId });
      return;
    }
    const { registrarErro } = await import("@/lib/log");
    const dono = await queryOne<{ usuario: string | null }>(
      `select usuario from conferencias_cargas where id = @p0`,
      [jobId],
    ).catch(() => null);
    if (!(erro as { statusCode?: number }).statusCode)
      await registrarErro("Carga corrigida pela Conferência", erro, {
        usuario: dono?.usuario ?? null,
        contexto: { geracao: jobId },
      }).catch(() => {});
    const prefixo = "A geração parou com um erro: ";
    await execute(
      `update conferencias_cargas
          set status = 'ERRO', mensagem = @p1, andamento = null, concluida_em = sysdatetimeoffset()
        where id = @p0 and dono = @p2`,
      [jobId, `${prefixo}${mensagemDoErro(erro)}`.slice(0, 1000), instancia()],
    ).catch(() =>
      // Nem o ERRO entrou (o banco recusa gravar): a tela lê o motivo daqui.
      registrarParada(jobId, erro, prefixo),
    );
  } finally {
    await posse.soltar();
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
  for (const parte of alvo.split("/")) {
    if (parte === "..") partes.pop();
    else if (parte !== ".") partes.push(parte);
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
    } catch (erro) {
      cb(erro as Error);
    }
  }

  _flush(cb: TransformCallback) {
    try {
      this.buf += this.dec.end();
      this.drenar(true);
      cb();
    } catch (erro) {
      cb(erro as Error);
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
    const texto = this.buf;
    const out: string[] = [];
    let pos = 0;
    for (;;) {
      const ini = texto.indexOf("<row", pos);
      const fimDados = texto.indexOf("</sheetData>", pos);
      if (fimDados >= 0 && (ini < 0 || fimDados < ini)) {
        out.push(texto.slice(pos, fimDados));
        this.soltarCabecalho(out);
        this.cauda = texto.slice(fimDados);
        pos = texto.length;
        break;
      }
      if (ini < 0) break;
      const prox = texto[ini + 4];
      if (prox === undefined) break;
      if (prox !== " " && prox !== ">" && prox !== "/") {
        // `<rowBreaks>` e afins: não é linha.
        out.push(texto.slice(pos, ini + 4));
        pos = ini + 4;
        continue;
      }
      const fimTag = texto.indexOf(">", ini);
      if (fimTag < 0) break;
      let fim: number;
      if (texto[fimTag - 1] === "/") fim = fimTag + 1;
      else {
        const fechamento = texto.indexOf("</row>", fimTag);
        if (fechamento < 0) break;
        fim = fechamento + 6;
      }
      out.push(texto.slice(pos, ini));
      const xml = texto.slice(ini, fim);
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
      const resto = texto.slice(pos);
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
  opcoes: OpcoesGravacao,
): Promise<{
  trocas: Troca[];
  correcoes: LinhaCorrecao[];
  linhaDoPendente: Map<string, number>;
}> {
  const zip = await JSZip.loadAsync(original);
  const ler = async (caminho: string) =>
    zip.file(caminho) ? await lerTextoComTeto(zip.file(caminho)!) : null;
  const workbook = (await ler("xl/workbook.xml")) ?? "";
  const wbRels = (await ler("xl/_rels/workbook.xml.rels")) ?? "";
  const { caminho: aba } = primeiraAba(workbook, wbRels);
  const pastaAba = aba.slice(0, aba.lastIndexOf("/"));
  const nomeAba = aba.slice(aba.lastIndexOf("/") + 1);
  const relsAba = `${pastaAba}/_rels/${nomeAba}.rels`;
  const ssCaminho = (() => {
    const relacao = /<Relationship\b[^>]*\bType="[^"]*\/sharedStrings"[^>]*>/.exec(wbRels)?.[0];
    const alvo = relacao ? /\bTarget="([^"]+)"/.exec(relacao)?.[1] : undefined;
    return alvo ? resolverAlvo("xl", alvo) : "xl/sharedStrings.xml";
  })();
  const compartilhadas = lerStringsCompartilhadas((await ler(ssCaminho)) ?? "");

  // Estilos: um clone colorido de CADA estilo, por cor usada — o styles.xml
  // vai na frente da aba no zip e precisa estar pronto antes de ela passar.
  const estilos = new EstilosCorrecao((await ler("xl/styles.xml")) ?? "");
  const coresUsadas = new Set<CorCorrecao>();
  for (const lista of opcoes.edicoes.values())
    for (const edicao of lista) coresUsadas.add(edicao.cor);
  const nXfs = /<cellXfs\b[^>]*\bcount="(\d+)"/.exec((await ler("xl/styles.xml")) ?? "")?.[1];
  for (let i = 0; i < Number(nXfs ?? 1); i++) for (const cor of coresUsadas) estilos.estilo(i, cor);

  // Comentários da aba: os que ela já tem, ou partes novas.
  const rels = await ler(relsAba);
  const alvoRel = (tipo: string) => {
    const relacao = rels
      ? new RegExp(`<Relationship\\b[^>]*\\bType="[^"]*/${tipo}"[^>]*>`).exec(rels)?.[0]
      : undefined;
    const alvo = relacao ? /\bTarget="([^"]+)"/.exec(relacao)?.[1] : undefined;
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
  for (const lista of opcoes.edicoes.values())
    for (const edicao of lista) {
      camposUsados.add(edicao.campo);
      corDoCampo.set(edicao.campo, edicao.cor);
    }

  const trocas: Troca[] = [];
  const correcoes: LinhaCorrecao[] = [];
  const comentarios: Comentario[] = [];
  const linhaDoPendente = new Map<string, number>();
  /** Conexos já corrigidos: com ID repetido, a importação só leva a primeira linha. */
  const feitos = new Set<string>();
  let vistas = 0;
  const textos = (xml: string) =>
    new Map(
      celulasDaLinha(xml).map((celula) => [
        celula.coluna,
        textoDaCelula(celula, compartilhadas).trim(),
      ]),
    );

  const filtro = new FiltroAba(
    (num, xml) => {
      if (opcoes.aoProgredir && ++vistas % 20_000 === 0)
        void opcoes.aoProgredir(vistas).catch(() => {});
      let conexo = opcoes.conexoDaLinha.get(num);
      if (!conexo || (!opcoes.edicoes.has(conexo) && !opcoes.pendentes.has(conexo))) {
        if (!colunaId) return xml;
        const id = celulasDaLinha(xml).find((celula) => celula.coluna === colunaId);
        const texto = id ? textoDaCelula(id, compartilhadas).trim() : "";
        if (texto && (opcoes.edicoes.has(texto) || opcoes.pendentes.has(texto))) conexo = texto;
        else return xml;
      }
      if (opcoes.pendentes.has(conexo)) linhaDoPendente.set(conexo, num);
      const eds = opcoes.edicoes.get(conexo);
      if (!eds?.length || feitos.has(conexo)) return xml;
      const daLinha: TrocaNaLinha[] = [];
      const usadas: Edicao[] = [];
      for (const edicao of eds) {
        const col = colunaDoCampo.get(edicao.campo);
        if (!col || daLinha.some((troca) => troca.coluna === col)) continue;
        daLinha.push({ coluna: col, valor: edicao.valor, cor: edicao.cor });
        usadas.push(edicao);
      }
      if (!daLinha.length) return xml;
      feitos.add(conexo);
      const { xml: nova, antes } = reescreverLinha(xml, num, daLinha, estilos);
      for (const edicao of usadas) {
        const col = colunaDoCampo.get(edicao.campo)!;
        const era = textoDaCelula(antes.get(col), compartilhadas).trim();
        trocas.push({
          linha: num,
          campo: edicao.campo,
          esperado:
            typeof edicao.valor === "number"
              ? numeroDaPlanilhaParaTexto(edicao.valor, casasDoCampo(edicao.campo))
              : edicao.valor.trim(),
          chave: edicao.chave,
          numero: edicao.numero,
          titulo: edicao.titulo,
        });
        correcoes.push({
          linha: num,
          conexoId: conexo,
          obra: "",
          coluna: `${semAsterisco(rotuloDaColuna.get(col) || edicao.campoRotulo)} (${letraColuna(col)})`,
          antes: era || "(vazio)",
          depois: edicao.depois,
          motivo: `${edicao.numero}. ${edicao.titulo}`,
          situacao: "Corrigida",
          cor: edicao.cor,
        });
        comentarios.push({
          linha: num,
          coluna: col,
          texto:
            `Carga corrigida pela Conferência de ${opcoes.dataConf}.\n` +
            `Cartão ${edicao.numero}: ${edicao.titulo}\n` +
            `Era: ${era || "(vazio)"}\n${edicao.nota}`,
        });
      }
      return nova;
    },
    (cab) => {
      const comIds = cab.find((linhaCab) => [...textos(linhaCab.xml).values()].includes("id"));
      if (comIds) {
        for (const [col, texto] of textos(comIds.xml)) if (texto) colunaDoCampo.set(texto, col);
        colunaId = colunaDoCampo.get("id") ?? 0;
      }
      const rotulos = cab.find((linhaCab) => linhaCab !== comIds);
      if (rotulos) for (const [col, texto] of textos(rotulos.xml)) rotuloDaColuna.set(col, texto);
      return cab
        .map((linhaCab) => {
          if (linhaCab !== rotulos) return linhaCab.xml;
          const pintar: TrocaNaLinha[] = [];
          for (const campo of camposUsados) {
            const col = colunaDoCampo.get(campo);
            if (col) pintar.push({ coluna: col, valor: null, cor: corDoCampo.get(campo)! });
          }
          return pintar.length
            ? reescreverLinha(linhaCab.xml, linhaCab.num, pintar, estilos).xml
            : linhaCab.xml;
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
    fimDaAba.then(fn).then((texto) => Buffer.from(texto, "utf8"));

  const saida = new JSZip();
  const nomes = Object.keys(zip.files).filter((caminho) => !zip.files[caminho].dir);
  const dependentes = new Set([relsAba, caminhoComentarios, caminhoVml]);
  // As strings compartilhadas vão logo depois da cabeça, antes das abas: o
  // leitor da importação segura cada aba que chega antes delas e solta as que
  // chegam depois na hora. Na planilha do Excel elas vêm depois das abas, e as
  // abas novas (Correções, Legenda), gravadas no fim, eram entregues PRIMEIRO:
  // a importação lia a aba Correções como se fosse a carga.
  const cabeca = [...CABECA_DO_ZIP, ssCaminho].filter((caminho) => zip.file(caminho));
  const ordem = [
    ...cabeca,
    ...nomes.filter((caminho) => !cabeca.includes(caminho) && !dependentes.has(caminho)),
  ];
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
  for (const caminho of ordem) {
    if (caminho === "[Content_Types].xml") saida.file(caminho, tipos);
    else if (caminho === "xl/styles.xml") saida.file(caminho, estilos.paraXml());
    else if (caminho === aba)
      saida.file(caminho, zip.file(caminho)!.nodeStream("nodebuffer").pipe(filtro));
    else saida.file(caminho, zip.file(caminho)!.nodeStream("nodebuffer"));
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
  const partesDe = de.split("/").filter(Boolean);
  const partesAlvo = alvo.split("/").filter(Boolean);
  let i = 0;
  while (i < partesDe.length && i < partesAlvo.length - 1 && partesDe[i] === partesAlvo[i]) i++;
  return [...Array(partesDe.length - i).fill(".."), ...partesAlvo.slice(i)].join("/");
}

// ── As abas novas ───────────────────────────────────────────────────────────

async function acrescentarAbas(
  origem: string,
  destino: string,
  opcoes: { correcoes: LinhaCorrecao[]; dataConf: string; arquivoNome: string },
): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(origem));
  const ler = async (caminho: string) =>
    zip.file(caminho) ? await lerTextoComTeto(zip.file(caminho)!) : "";
  const estilos = new EstilosCorrecao(await ler("xl/styles.xml"));
  const fixos = estilos.fixos;

  const ordenadas = [...opcoes.correcoes].sort(
    (correcaoA, correcaoB) =>
      Number(correcaoA.cor === "pendente") - Number(correcaoB.cor === "pendente") ||
      (correcaoA.linha ?? Infinity) - (correcaoB.linha ?? Infinity) ||
      correcaoA.conexoId.localeCompare(correcaoB.conexoId),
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
    cab.map((titulo) => ({ v: titulo, s: fixos.cabecalho })),
    ...ordenadas.map((correcao) => [
      { v: CORES[correcao.cor].letra, s: fixos.cor[correcao.cor] },
      { v: correcao.linha },
      {
        v: Number.isFinite(Number(correcao.conexoId))
          ? Number(correcao.conexoId)
          : correcao.conexoId,
      },
      { v: correcao.obra },
      { v: correcao.coluna },
      { v: correcao.antes },
      { v: correcao.depois, s: correcao.cor === "pendente" ? 0 : fixos.cor[correcao.cor] },
      { v: correcao.motivo },
      { v: correcao.situacao },
    ]),
  ];
  const conta = (cor: CorCorrecao) =>
    opcoes.correcoes.filter((correcao) => correcao.cor === cor).length;
  const legenda: CelulaAba[][] = [
    [{ v: `Correções da carga “${opcoes.arquivoNome}”`, s: fixos.titulo }],
    [
      {
        v: `Gerada pelo SGConexos a partir da Conferência com o SharePoint de ${opcoes.dataConf}, em ${new Date().toLocaleString("pt-BR")}.`,
        s: fixos.texto,
      },
    ],
    [],
    [
      { v: "Cor", s: fixos.cabecalho },
      { v: "O que foi corrigido", s: fixos.cabecalho },
      { v: "Células", s: fixos.cabecalho },
    ],
    ...(Object.keys(CORES) as CorCorrecao[]).map((cor) => [
      { v: `${CORES[cor].letra} · ${CORES[cor].nome}`, s: fixos.cor[cor] },
      { v: `${CORES[cor].titulo}. ${CORES[cor].descricao}`, s: fixos.texto },
      { v: conta(cor) },
    ]),
    [],
    [{ v: "Observações", s: fixos.cabecalho }],
    [
      {
        v: "Só as células coloridas da aba Conexos mudaram; o resto é igual à planilha original da carga.",
        s: fixos.texto,
      },
    ],
    [
      {
        v: "Cada célula corrigida tem um comentário com o valor anterior e o motivo.",
        s: fixos.texto,
      },
    ],
    [
      {
        v: "A importação lê só a primeira aba (Conexos): estas abas não interferem.",
        s: fixos.texto,
      },
    ],
    [
      {
        v: "Para usar: desfaça a carga atual na Auditoria, importe esta planilha e faça uma conferência nova.",
        s: fixos.texto,
      },
    ],
    [
      {
        v: "Leve as mesmas correções ao SharePoint, senão a próxima extração traz os mesmos erros.",
        s: fixos.texto,
      },
    ],
  ];

  let workbook = await ler("xl/workbook.xml");
  let rels = await ler("xl/_rels/workbook.xml.rels");
  let tipos = await ler("[Content_Types].xml");
  const nums = Object.keys(zip.files)
    .map((caminho) => /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(caminho)?.[1])
    .filter(Boolean)
    .map(Number);
  let proximo = Math.max(0, ...nums) + 1;
  let sheetId =
    Math.max(
      0,
      ...[...workbook.matchAll(/\bsheetId="(\d+)"/g)].map((encontrado) => Number(encontrado[1])),
    ) + 1;
  const nomesUsados = new Set(
    [...workbook.matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g)].map((encontrado) => encontrado[1]),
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
  for (const nova of novas) {
    let nome = nova.nome;
    for (let i = 2; nomesUsados.has(nome); i++) nome = `${nova.nome} ${i}`;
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
    entradas.push([arquivo, nova.xml]);
  }
  // O Excel guarda o filtro de cada aba como nome definido; sem ele o filtro
  // da aba Correções ainda funciona, então não é preciso mexer em definedNames.
  const nomes = Object.keys(zip.files).filter((caminho) => !zip.files[caminho].dir);
  // A ordem que `gravarCargaCorrigida` deixou (strings antes das abas) segue.
  for (const caminho of nomes) {
    if (caminho === "xl/workbook.xml") saida.file(caminho, workbook);
    else if (caminho === "xl/_rels/workbook.xml.rels") saida.file(caminho, rels);
    else if (caminho === "[Content_Types].xml") saida.file(caminho, tipos);
    else if (caminho === "xl/styles.xml") saida.file(caminho, estilos.paraXml());
    else saida.file(caminho, zip.file(caminho)!.nodeStream("nodebuffer"));
  }
  for (const [caminho, xml] of entradas) saida.file(caminho, xml);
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
  for (const troca of trocas)
    porLinha.set(troca.linha, [...(porLinha.get(troca.linha) ?? []), troca]);
  const linhas = [...porLinha.keys()];
  for (let i = 0; i < linhas.length; i += 2_000) {
    const rows = await query<{ linha: number; celulas: string }>(
      `select linha, celulas from conexos_import_linhas
        where import_id = @p0 and linha in (select value from openjson(@p1))`,
      [testeId, JSON.stringify(linhas.slice(i, i + 2_000))],
    );
    const lidas = new Map(
      rows.map((registro) => [
        Number(registro.linha),
        JSON.parse(registro.celulas) as Record<string, string>,
      ]),
    );
    for (const numeroLinha of linhas.slice(i, i + 2_000))
      for (const troca of porLinha.get(numeroLinha)!) {
        const lido = (lidas.get(numeroLinha)?.[troca.campo] ?? "").trim();
        if (lido !== troca.esperado && divergentes.length < 20)
          divergentes.push(
            `Linha ${numeroLinha}, ${troca.campo}: esperado “${troca.esperado}”, lido “${lido}”.`,
          );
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
  const geracao = await queryOne<{ arquivo_nome: string | null; conteudo: Buffer | null }>(
    `select arquivo_nome, conteudo from conferencias_cargas where id = @p0 and status = 'PRONTA'`,
    [id],
  );
  return geracao?.conteudo
    ? { nome: geracao.arquivo_nome ?? "carga-corrigida.xlsx", conteudo: geracao.conteudo }
    : null;
}
