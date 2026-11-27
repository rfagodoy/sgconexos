/**
 * Regras do produto — as do formulário, que o SERVIDOR também aplica (1.4.31).
 *
 * Arquivo puro (só zod): a tela e o servidor importam daqui.
 *
 * Dois níveis, como no formulário: o RASCUNHO só exige o título; ATIVO e
 * INATIVO exigem o cadastro completo. Na edição confere-se só o que MUDOU —
 * no produto e em cada linha de elenco, licenciamento e reexibição. A tela
 * manda as listas inteiras, e a carga das planilhas trouxe 167.894 linhas de
 * elenco sem papel, 27.760 licenciamentos sem data base etc.: uma linha antiga
 * que ninguém tocou passa como está; a linha nova ou alterada segue a regra.
 *
 * A passagem de RASCUNHO para ATIVO confere TUDO (o produto e todas as linhas),
 * como o formulário sempre fez: senão o rascunho viraria um jeito de gravar
 * sem regra e ativar depois.
 *
 * O que depende do banco (contrato de serviços artísticos e ativo, pessoa PF
 * parte do contrato, cadastros de apoio ativos, id de linha de outro produto)
 * não cabe aqui: `validarProduto` devolve a lista do que conferir
 * (`vinculos`) e o servidor confere (`produtos/actions.ts`).
 */
import { z } from "zod";
import {
  camposAlterados,
  validarAlterados,
  type FalhaDeCampo,
  type RegraCruzada,
} from "@/lib/validacao/alterados";
import { dataIsoValida } from "@/lib/contratos/schema";
import type { StatusProduto } from "./types";

// ─── Limites das fotos do elenco ─────────────────────────────────────────────
// As fotos vão como data URL dentro do JSON do elenco (NVARCHAR(MAX)). Sem
// limite, uma chamada direta gravava megabytes à vontade. 2 MB por foto
// (~2,8 milhões de caracteres em base64), 10 por integrante e 20 MB de fotos
// NOVAS por gravação.
export const FOTO_MAX_BYTES = 2 * 1024 * 1024;
export const FOTO_MAX_CARACTERES = Math.ceil((FOTO_MAX_BYTES * 4) / 3) + 100;
export const FOTOS_POR_INTEGRANTE = 10;
export const FOTOS_MAX_CARACTERES_POR_GRAVACAO = 20 * 1024 * 1024;

/**
 * Tipos de foto NOVA aceitos (1.4.31, pentest de 27/11): PNG, JPEG, WebP e
 * GIF. Até ali bastava começar com `data:image/`, e um SVG — que é documento,
 * pode levar script e é mostrado por `<img>` hoje, mas por um link "abrir em
 * outra aba" amanhã — gravava. A foto que JÁ estava gravada continua
 * passando (só o que muda é conferido): ver `validarProduto`.
 */
export const FOTO_TIPO_ACEITO = /^data:image\/(png|jpeg|webp|gif);base64,/i;

const vazio = (valor: unknown) =>
  valor === null || valor === undefined || (typeof valor === "string" && valor.trim() === "");

const dataObrigatoria = z
  .string({ message: "Obrigatório" })
  .min(1, "Obrigatório")
  .refine(dataIsoValida, "Data inválida");
/** Data que pode ficar vazia (rascunho, data base opcional). */
const dataOuVazia = z
  .string()
  .refine((texto) => texto === "" || dataIsoValida(texto), "Data inválida")
  .nullish();

const titulo = z
  .string({ message: "Título obrigatório" })
  .trim()
  .min(1, "Título obrigatório")
  .max(100, "Máximo 100 caracteres");

// ─── Produto ─────────────────────────────────────────────────────────────────

export interface ProdutoPlano {
  tipoObraId?: string | null;
  titulo: string;
  numeroCapitulos: number;
  dataInicioGravacao: string;
  dataFimGravacao: string;
  dataInicioExibicao: string;
  dataFimExibicao: string;
  status: StatusProduto;
}

const status = z.enum(["RASCUNHO", "ATIVO", "INATIVO"]);

/** Cadastro completo (ATIVO/INATIVO): a regra de cada campo. */
export const CAMPOS_PRODUTO: Record<keyof ProdutoPlano, z.ZodType> = {
  tipoObraId: z.string({ message: "Tipo de obra obrigatório" }).min(1, "Tipo de obra obrigatório"),
  titulo,
  numeroCapitulos: z
    .number({ error: "Número obrigatório" })
    // Fracionado é válido (migração 024): filme medido em capítulos
    // equivalentes, ex.: 2,2863.
    .gt(0, "Maior que zero")
    .max(999, "Máximo 999"),
  dataInicioGravacao: dataObrigatoria,
  dataFimGravacao: dataObrigatoria,
  dataInicioExibicao: dataObrigatoria,
  dataFimExibicao: dataObrigatoria,
  status,
};

/** Rascunho: só o título é exigido; o resto só precisa ser um valor que grave. */
export const CAMPOS_PRODUTO_RASCUNHO: Record<keyof ProdutoPlano, z.ZodType> = {
  tipoObraId: z.string().nullish(),
  titulo,
  numeroCapitulos: z
    .number({ error: "Número inválido" })
    .min(0, "Não pode ser negativo")
    .max(999, "Máximo 999"),
  dataInicioGravacao: dataOuVazia,
  dataFimGravacao: dataOuVazia,
  dataInicioExibicao: dataOuVazia,
  dataFimExibicao: dataOuVazia,
  status,
};

/** Só com as duas datas: há produtos da carga com uma delas vazia. */
const ordemDasDatas = (
  inicio: "dataInicioGravacao" | "dataInicioExibicao",
  fim: "dataFimGravacao" | "dataFimExibicao",
  mensagem: string,
): RegraCruzada<ProdutoPlano> => ({
  campos: [inicio, fim],
  campo: fim,
  conferir: (produto) =>
    produto[inicio] && produto[fim] && produto[fim] < produto[inicio] ? mensagem : null,
});

export const REGRAS_CRUZADAS_PRODUTO: ReadonlyArray<RegraCruzada<ProdutoPlano>> = [
  ordemDasDatas(
    "dataInicioGravacao",
    "dataFimGravacao",
    "Data final da gravação não pode ser menor que a inicial",
  ),
  ordemDasDatas(
    "dataInicioExibicao",
    "dataFimExibicao",
    "Data de término da exibição não pode ser menor que a inicial",
  ),
];

// ─── Linhas (elenco, licenciamento, reexibição) ──────────────────────────────

export interface ElencoEntrada {
  id: string;
  contratoId: string;
  pessoaId: string;
  funcaoId: string;
  papel: string;
  fotos?: string[] | null;
}

export interface LicenciamentoEntrada {
  id: string;
  contratoId?: string | null;
  orcamentoId?: string | null;
  ordem?: string | null;
  dataBase?: string | null;
  observacoes?: string | null;
}

export interface ReexibicaoEntrada {
  id: string;
  data: string;
  orcamentoId?: string | null;
  ordem?: string | null;
  dataBase?: string | null;
  canal?: string | null;
  horario?: string | null;
  observacoes?: string | null;
}

const fotos = z
  .array(
    z
      .string()
      .startsWith("data:image/", "Foto inválida: envie uma imagem")
      .max(FOTO_MAX_CARACTERES, `Cada foto pode ter até ${FOTO_MAX_BYTES / 1024 / 1024} MB`),
  )
  .max(FOTOS_POR_INTEGRANTE, `Até ${FOTOS_POR_INTEGRANTE} fotos por integrante`)
  .nullish();

const ordem = z
  .string()
  .regex(/^\d{0,10}$/, "Ordem: só dígitos, até 10")
  .nullish();
const observacoes500 = z.string().max(500, "Máximo 500 caracteres").nullish();

/**
 * Sem contrato, pessoa ou função a linha não grava (as colunas são NOT NULL).
 * Até a 1.4.30 a linha incompleta era DESCARTADA em silêncio — e, se já
 * existia, apagada. Agora é recusada, em rascunho também.
 */
const ELENCO_SEMPRE: Record<keyof ElencoEntrada, z.ZodType> = {
  id: z.string().min(1),
  contratoId: z.string({ message: "Contrato obrigatório" }).min(1, "Contrato obrigatório"),
  pessoaId: z.string({ message: "Pessoa obrigatória" }).min(1, "Pessoa obrigatória"),
  funcaoId: z.string({ message: "Função obrigatória" }).min(1, "Função obrigatória"),
  papel: z.string().trim().max(50, "Máximo 50 caracteres").nullish(),
  fotos,
};
const ELENCO_COMPLETO: Record<keyof ElencoEntrada, z.ZodType> = {
  ...ELENCO_SEMPRE,
  papel: z
    .string({ message: "Papel obrigatório" })
    .trim()
    .min(1, "Papel obrigatório")
    .max(50, "Máximo 50 caracteres"),
};

const LIC_SEMPRE: Record<keyof LicenciamentoEntrada, z.ZodType> = {
  id: z.string().min(1),
  contratoId: z.string().nullish(),
  orcamentoId: z.string().nullish(),
  ordem,
  dataBase: dataOuVazia,
  observacoes: observacoes500,
};
const REGRAS_LIC: ReadonlyArray<RegraCruzada<LicenciamentoEntrada>> = [
  {
    campos: ["contratoId", "dataBase"],
    campo: "dataBase",
    conferir: (lic) =>
      !vazio(lic.contratoId) && vazio(lic.dataBase)
        ? "Data base é obrigatória quando há contrato"
        : null,
  },
];

/** Canal e horário saíram da tela; o servidor não grava mais o que vier neles. */
const naoEditavel = z
  .unknown()
  .refine(vazio, "Canal e horário não são mais gravados pelo cadastro do produto");

const REEX_SEMPRE: Record<keyof ReexibicaoEntrada, z.ZodType> = {
  id: z.string().min(1),
  data: dataOuVazia,
  orcamentoId: z.string().nullish(),
  ordem,
  dataBase: dataOuVazia,
  canal: naoEditavel,
  horario: naoEditavel,
  observacoes: observacoes500,
};
export const CAMPOS_REEXIBICAO: Record<keyof ReexibicaoEntrada, z.ZodType> = {
  ...REEX_SEMPRE,
  data: z
    .string({ message: "Data obrigatória" })
    .min(1, "Data obrigatória")
    .refine(dataIsoValida, "Data inválida"),
  dataBase: z
    .string({ message: "Data base obrigatória" })
    .min(1, "Data base obrigatória")
    .refine(dataIsoValida, "Data inválida"),
};

// ─── Conferência do produto inteiro ──────────────────────────────────────────

export interface ProdutoEntrada extends ProdutoPlano {
  elenco: ElencoEntrada[];
  licenciamentos: LicenciamentoEntrada[];
  reexibicoes: ReexibicaoEntrada[];
}

/** O que mudou numa lista de linhas, pelo id. */
export interface DiferencaLinhas {
  /** Ids que não existiam no produto (o servidor confere que não são de outro). */
  novos: string[];
  /** Id → campos alterados. */
  alterados: Map<string, string[]>;
  /** Ids que o produto tinha e o pedido não trouxe. */
  removidos: string[];
}

/** O que só o banco responde, para as linhas novas ou com o vínculo alterado. */
export interface VinculosProduto {
  /** Tipo de obra escolhido agora (existe e está ativo). */
  tipoObraId?: string;
  /** Contratos de elenco escolhidos agora: serviços artísticos e ativos. */
  contratosElenco: Array<{ contratoId: string; campo: string }>;
  /** Pessoa da linha de elenco é PF e parte do contrato (e ativa, se `pessoaNova`). */
  pessoasElenco: Array<{
    contratoId: string;
    pessoaId: string;
    pessoaNova: boolean;
    campo: string;
  }>;
  /** Funções escolhidas agora: existem e estão ativas. */
  funcoes: Array<{ id: string; campo: string }>;
  /** Contratos de licenciamento escolhidos agora: venda e ativos. */
  contratosLicenciamento: Array<{ contratoId: string; campo: string }>;
  /** Itens de orçamento escolhidos agora: existem e estão ativos. */
  orcamentos: Array<{ id: string; campo: string }>;
}

export interface ResultadoProduto {
  produto: ProdutoPlano;
  elenco: ElencoEntrada[];
  licenciamentos: LicenciamentoEntrada[];
  reexibicoes: ReexibicaoEntrada[];
  falhas: FalhaDeCampo[];
  diferencas: {
    elenco: DiferencaLinhas;
    licenciamentos: DiferencaLinhas;
    reexibicoes: DiferencaLinhas;
  };
  vinculos: VinculosProduto;
  /** Mudou insumo do RF007 (título, capítulos, alguma linha): recalcular os conexos. */
  recalcular: boolean;
}

/** Id vazio vira `null`: o Select da tela devolve "" e a FK não aceita "". */
const idOuNulo = (valor: string | null | undefined) => (vazio(valor) ? null : valor);

function normalizarElenco(linha: ElencoEntrada): ElencoEntrada {
  return { ...linha, papel: linha.papel ?? "", fotos: linha.fotos?.length ? linha.fotos : [] };
}
function normalizarLic(linha: LicenciamentoEntrada): LicenciamentoEntrada {
  return {
    ...linha,
    contratoId: idOuNulo(linha.contratoId),
    orcamentoId: idOuNulo(linha.orcamentoId),
  };
}
function normalizarReex(linha: ReexibicaoEntrada): ReexibicaoEntrada {
  return { ...linha, orcamentoId: idOuNulo(linha.orcamentoId) };
}

/**
 * Confere uma lista de linhas: as novas inteiras, as alteradas só no que
 * mudou. `rotulo` é o prefixo da chave do erro no formulário ("elenco").
 *
 * Duas referências (1.4.31): `base` decide o que CONFERIR (nula na ativação
 * do rascunho: confere tudo) e `gravadas` é o que está no banco, de onde sai
 * o que GRAVAR. Com uma só, ativar um rascunho com linhas já salvas tratava
 * todas como novas: o servidor achava os próprios ids "de outro produto",
 * tentaria reinseri-los e não apagaria as linhas que saíram.
 */
function conferirLinhas<T extends { id: string }>(
  rotulo: string,
  base: T[] | null,
  gravadas: T[] | null,
  novas: T[],
  campos: Record<keyof T & string, z.ZodType>,
  cruzadas: ReadonlyArray<RegraCruzada<T>>,
  falhas: FalhaDeCampo[],
): { linhas: T[]; diferenca: DiferencaLinhas; gravacao: DiferencaLinhas } {
  const anteriores = new Map((base ?? []).map((linha) => [linha.id, linha]));
  const noBanco = new Map((gravadas ?? []).map((linha) => [linha.id, linha]));
  const vistos = new Set<string>();
  const diferenca: DiferencaLinhas = { novos: [], alterados: new Map(), removidos: [] };
  const gravacao: DiferencaLinhas = { novos: [], alterados: new Map(), removidos: [] };
  const linhas = novas.map((recebida, indice) => {
    // Todo campo da regra entra na conta, mesmo ausente do pedido: na linha
    // nova, "não mandou a data base" tem de falhar como "mandou vazia".
    const linha = {
      ...Object.fromEntries(Object.keys(campos).map((campo) => [campo, undefined])),
      ...recebida,
    } as T;
    if (vistos.has(linha.id))
      falhas.push({ campo: `${rotulo}.${indice}`, mensagem: "Linha repetida (mesmo id)" });
    vistos.add(linha.id);
    const anterior = anteriores.get(linha.id) ?? null;
    const resultado = validarAlterados<T>(campos, anterior, linha, cruzadas);
    for (const falha of resultado.falhas)
      falhas.push({ campo: `${rotulo}.${indice}.${falha.campo}`, mensagem: falha.mensagem });
    if (!anterior) diferenca.novos.push(linha.id);
    else if (resultado.alterados.length) diferenca.alterados.set(linha.id, resultado.alterados);

    const gravada = noBanco.get(linha.id) ?? null;
    const alteradosNoBanco =
      base === gravadas ? resultado.alterados : gravada ? camposAlterados(gravada, linha) : [];
    if (!gravada) gravacao.novos.push(linha.id);
    else if (alteradosNoBanco.length) gravacao.alterados.set(linha.id, alteradosNoBanco);
    return { ...linha, ...resultado.valores } as T;
  });
  for (const id of anteriores.keys()) if (!vistos.has(id)) diferenca.removidos.push(id);
  for (const id of noBanco.keys()) if (!vistos.has(id)) gravacao.removidos.push(id);
  return { linhas, diferenca, gravacao };
}

/** Na linha: é nova, ou o campo mudou. */
const mudou = (diferenca: DiferencaLinhas, id: string, campo: string) =>
  diferenca.novos.includes(id) || (diferenca.alterados.get(id)?.includes(campo) ?? false);

/**
 * Confere o produto do formulário contra o gravado (`antes`; nulo na
 * inclusão). Devolve o que gravar (normalizado), as falhas com a chave do
 * campo no formulário ("titulo", "elenco.3.papel"), o que mudou em cada lista
 * e o que o servidor ainda precisa conferir no banco.
 */
export function validarProduto(
  antes: ProdutoEntrada | null,
  entrada: ProdutoEntrada,
): ResultadoProduto {
  const completo = entrada.status !== "RASCUNHO";
  // Ativar um rascunho (ou incluir já ativo) confere tudo, como a tela sempre fez.
  const base = completo && antes?.status === "RASCUNHO" ? null : antes;
  const falhas: FalhaDeCampo[] = [];

  const plano: ProdutoPlano = {
    tipoObraId: entrada.tipoObraId,
    titulo: entrada.titulo,
    numeroCapitulos: entrada.numeroCapitulos,
    dataInicioGravacao: entrada.dataInicioGravacao,
    dataFimGravacao: entrada.dataFimGravacao,
    dataInicioExibicao: entrada.dataInicioExibicao,
    dataFimExibicao: entrada.dataFimExibicao,
    status: entrada.status,
  };
  const planoAntes: ProdutoPlano | null = base
    ? {
        tipoObraId: base.tipoObraId,
        titulo: base.titulo,
        numeroCapitulos: base.numeroCapitulos,
        dataInicioGravacao: base.dataInicioGravacao,
        dataFimGravacao: base.dataFimGravacao,
        dataInicioExibicao: base.dataInicioExibicao,
        dataFimExibicao: base.dataFimExibicao,
        status: base.status,
      }
    : null;
  const doProduto = validarAlterados<ProdutoPlano>(
    completo ? CAMPOS_PRODUTO : CAMPOS_PRODUTO_RASCUNHO,
    planoAntes,
    plano,
    completo ? REGRAS_CRUZADAS_PRODUTO : [],
  );
  falhas.push(...doProduto.falhas);
  const produto = { ...plano, ...doProduto.valores } as ProdutoPlano;

  const elenco = conferirLinhas(
    "elenco",
    base?.elenco.map(normalizarElenco) ?? null,
    antes?.elenco.map(normalizarElenco) ?? null,
    entrada.elenco.map(normalizarElenco),
    completo ? ELENCO_COMPLETO : ELENCO_SEMPRE,
    [],
    falhas,
  );
  const licenciamentos = conferirLinhas(
    "licenciamentos",
    base?.licenciamentos.map(normalizarLic) ?? null,
    antes?.licenciamentos.map(normalizarLic) ?? null,
    entrada.licenciamentos.map(normalizarLic),
    LIC_SEMPRE,
    completo ? REGRAS_LIC : [],
    falhas,
  );
  const reexibicoes = conferirLinhas(
    "reexibicoes",
    base?.reexibicoes.map(normalizarReex) ?? null,
    antes?.reexibicoes.map(normalizarReex) ?? null,
    entrada.reexibicoes.map(normalizarReex),
    completo ? CAMPOS_REEXIBICAO : REEX_SEMPRE,
    [],
    falhas,
  );

  // Tamanho das fotos novas, somado: o limite por foto não basta (10 × 2 MB
  // por integrante, vezes o elenco inteiro). Conta o que esta gravação
  // escreve (contra o banco): ativar o rascunho não soma as fotos já salvas.
  let caracteresDeFotos = 0;
  for (const linha of elenco.linhas)
    if (mudou(elenco.gravacao, linha.id, "fotos"))
      for (const foto of linha.fotos ?? []) caracteresDeFotos += foto.length;
  if (caracteresDeFotos > FOTOS_MAX_CARACTERES_POR_GRAVACAO)
    falhas.push({
      campo: "elenco",
      mensagem: `Fotos novas passam de ${FOTOS_MAX_CARACTERES_POR_GRAVACAO / 1024 / 1024} MB nesta gravação; salve em partes`,
    });

  // O TIPO de cada foto NOVA (1.4.31): a que já estava gravada em qualquer
  // integrante da obra (`antes`, o banco) passa como está — um SVG antigo não
  // impede de pôr uma foto nova ao lado dele. Contra `antes`, e não `base`:
  // ativar o rascunho não torna nova a foto que já estava salva.
  const fotosGravadas = new Set((antes?.elenco ?? []).flatMap((linha) => linha.fotos ?? []));
  elenco.linhas.forEach((linha, indice) => {
    const campo = `elenco.${indice}.fotos`;
    if (!mudou(elenco.gravacao, linha.id, "fotos")) return;
    if (falhas.some((falha) => falha.campo === campo)) return; // já recusada pelo schema
    const fotos = Array.isArray(linha.fotos) ? linha.fotos : [];
    if (fotos.some((foto) => !fotosGravadas.has(foto) && !FOTO_TIPO_ACEITO.test(foto)))
      falhas.push({ campo, mensagem: "Foto inválida: use PNG, JPEG, WebP ou GIF" });
  });

  // ── O que o banco precisa conferir (só o que é vínculo NOVO) ──
  const vinculos: VinculosProduto = {
    contratosElenco: [],
    pessoasElenco: [],
    funcoes: [],
    contratosLicenciamento: [],
    orcamentos: [],
  };
  if (produto.tipoObraId && doProduto.alterados.includes("tipoObraId"))
    vinculos.tipoObraId = produto.tipoObraId;
  elenco.linhas.forEach((linha, indice) => {
    const dif = elenco.diferenca;
    if (!linha.contratoId || !linha.pessoaId || !linha.funcaoId) return; // já falhou acima
    if (mudou(dif, linha.id, "contratoId"))
      vinculos.contratosElenco.push({
        contratoId: linha.contratoId,
        campo: `elenco.${indice}.contratoId`,
      });
    if (mudou(dif, linha.id, "contratoId") || mudou(dif, linha.id, "pessoaId"))
      vinculos.pessoasElenco.push({
        contratoId: linha.contratoId,
        pessoaId: linha.pessoaId,
        pessoaNova: mudou(dif, linha.id, "pessoaId"),
        campo: `elenco.${indice}.pessoaId`,
      });
    if (mudou(dif, linha.id, "funcaoId"))
      vinculos.funcoes.push({ id: linha.funcaoId, campo: `elenco.${indice}.funcaoId` });
  });
  licenciamentos.linhas.forEach((linha, indice) => {
    const dif = licenciamentos.diferenca;
    if (linha.contratoId && mudou(dif, linha.id, "contratoId"))
      vinculos.contratosLicenciamento.push({
        contratoId: linha.contratoId,
        campo: `licenciamentos.${indice}.contratoId`,
      });
    if (linha.orcamentoId && mudou(dif, linha.id, "orcamentoId"))
      vinculos.orcamentos.push({
        id: linha.orcamentoId,
        campo: `licenciamentos.${indice}.orcamentoId`,
      });
  });
  reexibicoes.linhas.forEach((linha, indice) => {
    if (linha.orcamentoId && mudou(reexibicoes.diferenca, linha.id, "orcamentoId"))
      vinculos.orcamentos.push({
        id: linha.orcamentoId,
        campo: `reexibicoes.${indice}.orcamentoId`,
      });
  });

  // Recalcular: comparado com o GRAVADO (`antes`), e não com a `base` — a
  // ativação de um rascunho confere tudo, mas só recalcula se algo mudou.
  const produtoMudou = antes
    ? camposAlterados(
        { titulo: antes.titulo, numeroCapitulos: antes.numeroCapitulos },
        {
          titulo: produto.titulo,
          numeroCapitulos: produto.numeroCapitulos,
        },
      ).length > 0
    : false;
  const linhasMudaram =
    !!antes &&
    [elenco.gravacao, licenciamentos.gravacao, reexibicoes.gravacao].some(
      (dif) => dif.novos.length || dif.alterados.size || dif.removidos.length,
    );

  return {
    produto,
    elenco: elenco.linhas,
    licenciamentos: licenciamentos.linhas,
    reexibicoes: reexibicoes.linhas,
    falhas,
    // O que GRAVAR sai sempre do banco (`antes`), nunca da `base` da conferência.
    diferencas: {
      elenco: elenco.gravacao,
      licenciamentos: licenciamentos.gravacao,
      reexibicoes: reexibicoes.gravacao,
    },
    vinculos,
    recalcular: produtoMudou || linhasMudaram,
  };
}

const ROTULOS_CAMPO: Record<string, string> = {
  tipoObraId: "Tipo de obra",
  titulo: "Título",
  numeroCapitulos: "Número de capítulos",
  dataInicioGravacao: "Início da gravação",
  dataFimGravacao: "Final da gravação",
  dataInicioExibicao: "Início da exibição",
  dataFimExibicao: "Término da exibição",
  status: "Status",
  contratoId: "Contrato",
  pessoaId: "Pessoa",
  funcaoId: "Função",
  papel: "Papel",
  fotos: "Fotos",
  orcamentoId: "Orçamento",
  ordem: "Ordem",
  dataBase: "Data base",
  observacoes: "Observações",
  data: "Data da reexibição",
  canal: "Canal",
  horario: "Horário",
};
const ROTULOS_LISTA: Record<string, string> = {
  elenco: "Elenco",
  licenciamentos: "Licenciamento",
  reexibicoes: "Reexibição",
};

/** "elenco.2.papel" → "Elenco #3 — Papel" (para a frase da recusa). */
export function rotuloDoCampoProduto(campo: string): string {
  const [primeiro, indice, sub] = campo.split(".");
  if (primeiro in ROTULOS_LISTA) {
    const lista = ROTULOS_LISTA[primeiro];
    if (indice === undefined) return lista;
    const linha = `${lista} #${Number(indice) + 1}`;
    return sub ? `${linha} — ${ROTULOS_CAMPO[sub] ?? sub}` : linha;
  }
  return ROTULOS_CAMPO[primeiro] ?? campo;
}
