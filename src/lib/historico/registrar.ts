/**
 * Histórico de alterações dos cadastros (1.4.30) — só SERVIDOR.
 *
 * Toda gravação de cadastro passa por `comHistorico`: fotografa o registro,
 * grava, fotografa de novo e registra a diferença, tudo NA MESMA TRANSAÇÃO.
 * Se o registro do histórico falhar, a gravação volta junto: não existe
 * alteração sem rastro.
 *
 * Ver migrations/053-historico-alteracoes.sql.
 */
import { query, execute, withTransaction } from "@/db/client";
import type { Sessao } from "@/lib/auth/sessao";
import type { CadastroHistorico } from "./cadastros";
import { acaoDe, descreverRegistro, diferencas, type Fotografia } from "./diferencas";

/** `query`/`execute` de uma transação ou do banco direto. */
export interface Executor {
  query: <T = Record<string, unknown>>(texto: string, params?: readonly unknown[]) => Promise<T[]>;
  execute: (texto: string, params?: readonly unknown[]) => Promise<number>;
}

export const executorDireto: Executor = { query, execute };

/** Quem fez, como fica gravado. `null` para o que o próprio sistema faz. */
/**
 * Quem fez. `userId` pode faltar quando só se sabe o login (ex.: a carga de
 * um usuário que já não existe).
 */
type Autor = { userId: string | null; login: Sessao["login"]; nome: Sessao["nome"] } | null;

/**
 * O registro como está agora, travado até o fim da transação (UPDLOCK): duas
 * gravações simultâneas no mesmo registro não fotografam o mesmo "antes".
 *
 * `tabela` é sempre constante do código, nunca texto vindo da tela.
 */
export async function fotografar(
  executor: Executor,
  tabela: string,
  id: string,
): Promise<Fotografia | null> {
  const [linha] = await executor.query<Fotografia>(
    `SELECT * FROM ${tabela} WITH (UPDLOCK, HOLDLOCK) WHERE id = @p0`,
    [id],
  );
  return linha ?? null;
}

export interface Registro {
  autor: Autor;
  cadastro: CadastroHistorico;
  registroId: string;
  antes: Fotografia | null;
  depois: Fotografia | null;
  /** Nome legível do registro; padrão: nome/código da fotografia. */
  descricao?: string | null;
  /** 'tela' quando omitido. */
  origem?: string;
}

const COLUNAS_HISTORICO = `(usuario_id, usuario_login, usuario_nome, cadastro, registro_id,
        registro_descricao, acao, origem, campos)`;
const PARAMETROS_POR_LINHA = 9;

/** Os valores de UMA linha do histórico, ou `null` se não há o que gravar. */
function valoresDaLinha(registro: Registro): unknown[] | null {
  const acao = acaoDe(registro.antes, registro.depois);
  if (!acao) return null;
  const campos = diferencas(registro.antes, registro.depois);
  if (acao === "alteracao" && campos.length === 0) return null;
  const descricao =
    registro.descricao ?? descreverRegistro(registro.depois) ?? descreverRegistro(registro.antes);
  return [
    registro.autor?.userId ?? null,
    registro.autor?.login ?? null,
    registro.autor?.nome ?? null,
    registro.cadastro,
    registro.registroId,
    descricao ? descricao.slice(0, 500) : null,
    acao,
    registro.origem ?? "tela",
    JSON.stringify(campos),
  ];
}

/** Grava UMA linha do histórico. Não grava alteração sem campo mudado. */
export async function registrarAlteracao(executor: Executor, registro: Registro): Promise<void> {
  await registrarVarias(executor, [registro]);
}

/**
 * Várias linhas, em blocos de 200 por comando (o SQL Server aceita até 2.100
 * parâmetros por comando; são 9 por linha).
 */
export async function registrarVarias(executor: Executor, registros: Registro[]): Promise<void> {
  const linhas = registros.map(valoresDaLinha).filter((linha) => linha !== null);
  for (let inicio = 0; inicio < linhas.length; inicio += 200) {
    const bloco = linhas.slice(inicio, inicio + 200);
    const valores = bloco.map(
      (_, linha) =>
        `(${Array.from({ length: PARAMETROS_POR_LINHA }, (__, coluna) => `@p${linha * PARAMETROS_POR_LINHA + coluna}`).join(", ")})`,
    );
    await executor.execute(
      `INSERT INTO historico_alteracoes ${COLUNAS_HISTORICO} VALUES ${valores.join(", ")}`,
      bloco.flat(),
    );
  }
}

export interface OpcoesHistorico {
  autor: Autor;
  cadastro: CadastroHistorico;
  registroId: string;
  /** Tabela principal; usada por `fotografar` quando não há `fotografia`. */
  tabela?: string;
  /** Fotografia sob medida (ex.: contrato com as partes). */
  fotografia?: (executor: Executor, id: string) => Promise<Fotografia | null>;
  descricao?: (foto: Fotografia | null) => string | null;
  origem?: string;
}

function fotografo(opcoes: OpcoesHistorico) {
  if (opcoes.fotografia) return opcoes.fotografia;
  const tabela = opcoes.tabela;
  if (!tabela) throw new Error("comHistorico: informe `tabela` ou `fotografia`.");
  return (executor: Executor, id: string) => fotografar(executor, tabela, id);
}

/**
 * Grava com rastro: antes → `gravar` → depois → histórico, numa transação.
 * `gravar` tem de usar o executor que recebe (senão a gravação ficaria fora
 * da transação, e o "depois" não a veria).
 */
export async function comHistorico<R>(
  opcoes: OpcoesHistorico,
  gravar: (executor: Executor) => Promise<R>,
): Promise<R> {
  return comHistoricoDeVarios([opcoes], gravar);
}

/** O mesmo, para uma gravação que mexe em vários registros de uma vez. */
export async function comHistoricoDeVarios<R>(
  registros: OpcoesHistorico[],
  gravar: (executor: Executor) => Promise<R>,
): Promise<R> {
  return withTransaction(async (transacao) => {
    const executor: Executor = transacao;
    const antes: Array<Fotografia | null> = [];
    for (const opcoes of registros)
      antes.push(await fotografo(opcoes)(executor, opcoes.registroId));
    const resultado = await gravar(executor);
    for (const [indice, opcoes] of registros.entries()) {
      const depois = await fotografo(opcoes)(executor, opcoes.registroId);
      await registrarAlteracao(executor, {
        autor: opcoes.autor,
        cadastro: opcoes.cadastro,
        registroId: opcoes.registroId,
        antes: antes[indice],
        depois,
        descricao: opcoes.descricao?.(depois ?? antes[indice]) ?? undefined,
        origem: opcoes.origem,
      });
    }
    return resultado;
  });
}

/**
 * Inclusões em lote (importação de planilha, colagem): uma linha por
 * registro, com os campos preenchidos, sem fotografar um a um.
 */
export async function registrarInclusoes(
  executor: Executor,
  autor: Autor,
  cadastro: CadastroHistorico,
  registros: Array<{ id: string; foto: Fotografia }>,
  origem: string,
): Promise<void> {
  await registrarVarias(
    executor,
    registros.map(({ id, foto }) => ({
      autor,
      cadastro,
      registroId: id,
      antes: null,
      depois: foto,
      origem,
    })),
  );
}
