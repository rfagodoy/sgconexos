/**
 * Fotografia do contrato para o histórico de alterações (1.4.30) — só SERVIDOR.
 *
 * O contrato é a linha de `contratos` MAIS as partes (`contrato_partes`), como
 * uma lista: trocar a contratada é alterar o contrato, e o histórico precisa
 * mostrar quem saiu e quem entrou. Usada pelo cadastro de Contratos e pela
 * edição de partes/tipo na grade de Conexos (`edicao-cadastros.ts`).
 */
import type { Sessao } from "@/lib/auth/sessao";
import { fotografar, type Executor, type OpcoesHistorico } from "@/lib/historico/registrar";
import type { Fotografia } from "@/lib/historico/diferencas";

type ParteFoto = {
  contratoId: string;
  papel: string;
  pessoa: string | null;
  pessoa_id: string;
};

/**
 * Partes dos contratos, já na forma do histórico. Sem o `id` da linha: o
 * `upsertContrato` apaga e regrava as partes a cada gravação, então o id não
 * diz nada. O nome é o que se lê; o `pessoa_id` fica porque a base tem
 * homônimos. Ordem fixa (papel, nome, id da pessoa) para que a mesma lista
 * vire o mesmo texto antes e depois.
 */
async function partesDe(
  executor: Executor,
  filtro: string,
  params: unknown[],
): Promise<Map<string, Array<Omit<ParteFoto, "contratoId">>>> {
  const linhas = await executor.query<ParteFoto>(
    `SELECT cp.contrato_id AS contratoId, cp.papel, pe.nome AS pessoa, cp.pessoa_id
       FROM contrato_partes cp
       LEFT JOIN pessoas pe ON pe.id = cp.pessoa_id
      WHERE ${filtro}
      ORDER BY cp.contrato_id, cp.papel, pe.nome, cp.pessoa_id`,
    params,
  );
  const porContrato = new Map<string, Array<Omit<ParteFoto, "contratoId">>>();
  for (const { contratoId, ...parte } of linhas) {
    const lista = porContrato.get(contratoId) ?? [];
    lista.push(parte);
    porContrato.set(contratoId, lista);
  }
  return porContrato;
}

/** Um contrato, travado até o fim da transação (ver `fotografar`). */
export async function fotografiaContrato(
  executor: Executor,
  id: string,
): Promise<Fotografia | null> {
  const contrato = await fotografar(executor, "contratos", id);
  if (!contrato) return null;
  const partes = await partesDe(executor, "cp.contrato_id = @p0", [id]);
  return { ...contrato, partes: partes.get(id) ?? [] };
}

/**
 * Vários contratos de uma vez, SEM trava: para registrar a inclusão em massa
 * depois do bulk copy da importação (que não roda numa transação nossa).
 * Blocos de 1.000 ids, numa lista JSON (um parâmetro só).
 */
export async function fotografiasDeContratos(
  executor: Executor,
  ids: string[],
): Promise<Map<string, Fotografia>> {
  const saida = new Map<string, Fotografia>();
  for (let inicio = 0; inicio < ids.length; inicio += 1000) {
    const lista = JSON.stringify(ids.slice(inicio, inicio + 1000));
    const contratos = await executor.query<Fotografia & { id: string }>(
      `SELECT * FROM contratos WHERE id IN (SELECT value FROM OPENJSON(@p0))`,
      [lista],
    );
    const partes = await partesDe(executor, "cp.contrato_id IN (SELECT value FROM OPENJSON(@p0))", [
      lista,
    ]);
    for (const contrato of contratos)
      saida.set(contrato.id, { ...contrato, partes: partes.get(contrato.id) ?? [] });
  }
  return saida;
}

/** Como o contrato aparece na lista do histórico: pelo número. */
export function descricaoContrato(foto: Fotografia | null): string | null {
  const numero = foto?.numero_contrato;
  return typeof numero === "string" && numero.trim() ? numero.trim() : null;
}

/**
 * Opções do `comHistorico` para um contrato: linha + partes, descrito pelo
 * número. `origem` "grade" para o que vem da grade de Conexos.
 */
export function historicoDoContrato(
  autor: Sessao | null,
  id: string,
  origem?: string,
): OpcoesHistorico {
  return {
    autor,
    cadastro: "contratos",
    registroId: id,
    fotografia: fotografiaContrato,
    descricao: descricaoContrato,
    origem,
  };
}
