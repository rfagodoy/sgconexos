/**
 * Excluir conexos de um jeito que o Ctrl+Z desfaz (1.1.11). Só servidor.
 *
 * A exclusão grava o conexo INTEIRO em `conexos_excluidos.dados` (JSON) no
 * mesmo comando que o apaga, e o agrupa num `lote` — tudo o que um clique
 * apagou. Restaurar é inserir de volta o que o lote guardou. Ver a migração 025.
 *
 * Dois motivos usam este caminho:
 *
 *  - EXCLUSAO: a pessoa excluiu. O número fica ocupado (regra da 1.1.7: o ID
 *    de um conexo excluído nunca volta a ser usado) — até o Ctrl+Z o restaurar.
 *  - INCLUSAO_DESFEITA: o Ctrl+Z desfez uma inclusão (colar como novas
 *    linhas). Desfazer não é excluir — é como se a inclusão não tivesse
 *    acontecido —, então o número VOLTA a ficar livre: `pisoDaNumeracao` não
 *    conta este motivo. A cópia existe só para o Ctrl+Y (refazer) recriar as
 *    linhas iguais; se o número tiver sido reaproveitado nesse meio-tempo, o
 *    refazer pula a linha e avisa.
 */
import { query, withTransaction } from "@/db/client";
import { ParamBag } from "./filter-sql";

export type MotivoExclusaoDesfazivel = "EXCLUSAO" | "INCLUSAO_DESFEITA";

const LOTE = 500;

function fatias<T>(arr: T[], tamanho: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += tamanho) out.push(arr.slice(i, i + tamanho));
  return out;
}

const novoLote = () =>
  `ex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 40);

/** Apaga os conexos guardando a cópia de cada um. Ids que não existem são ignorados. */
export async function excluirComCopia(
  ids: string[],
  usuario: string,
  motivo: MotivoExclusaoDesfazivel,
): Promise<{ lote: string; excluidos: string[] }> {
  const lote = novoLote();
  const excluidos: string[] = [];
  await withTransaction(async (tx) => {
    for (const parte of fatias([...new Set(ids)], LOTE)) {
      const bag = new ParamBag();
      const ph = parte.map((id) => bag.add(id)).join(", ");
      const pU = bag.add(usuario);
      const pM = bag.add(motivo);
      const pL = bag.add(lote);
      // A cópia é lida no MESMO comando que a grava, e o DELETE vem na mesma
      // transação: não há janela em que o conexo exista sem cópia ou suma sem
      // ela. `INCLUDE_NULL_VALUES` para a restauração saber que o campo era
      // NULL, e não "ausente".
      await tx.execute(
        `insert into conexos_excluidos (id, id_numerico, usuario, motivo, dados, lote)
         select c.id, try_convert(bigint, c.id), ${pU}, ${pM},
                (select c2.* from conexos c2 where c2.id = c.id
                   for json path, without_array_wrapper, include_null_values),
                ${pL}
           from conexos c
          where c.id in (${ph})`,
        bag.params,
      );
      const apagados = await tx.query<{ id: string }>(
        `delete from conexos output deleted.id where id in (${ph})`,
        bag.params,
      );
      excluidos.push(...apagados.map((linha) => linha.id));
    }
  });
  return { lote, excluidos };
}

type ColunaSys = {
  name: string;
  tipo: string;
  max_length: number;
  precision: number;
  scale: number;
};

/**
 * As colunas GRAVÁVEIS de `conexos` agora, com o tipo para o `OPENJSON … WITH`.
 * Lidas na hora, e não fixas no código: uma coluna que uma migração futura
 * puser em `conexos` é restaurada sem ninguém lembrar deste arquivo. A coluna
 * calculada (PERSISTED, a da ordenação) fica de fora — o banco a recalcula.
 */
async function colunasDeConexos(): Promise<ColunaSys[]> {
  return query<ColunaSys>(
    `select c.name, type_name(c.user_type_id) as tipo, c.max_length, c.precision, c.scale
       from sys.columns c
      where c.object_id = object_id('dbo.conexos') and c.is_computed = 0
      order by c.column_id`,
  );
}

function tipoSql(coluna: ColunaSys): string {
  const tipo = coluna.tipo.toLowerCase();
  if (tipo === "nvarchar" || tipo === "nchar") {
    return `${tipo}(${coluna.max_length === -1 ? "max" : coluna.max_length / 2})`;
  }
  if (tipo === "varchar" || tipo === "char" || tipo === "varbinary") {
    return `${tipo}(${coluna.max_length === -1 ? "max" : coluna.max_length})`;
  }
  if (tipo === "decimal" || tipo === "numeric")
    return `${tipo}(${coluna.precision}, ${coluna.scale})`;
  if (tipo === "datetimeoffset" || tipo === "datetime2" || tipo === "time")
    return `${tipo}(${coluna.scale})`;
  return tipo;
}

/** Nome de coluna vindo de `sys.columns`, entre colchetes. */
const col = (nome: string) => `[${nome.replace(/]/g, "]]")}]`;

/**
 * Põe de volta os conexos de um lote. Os que já existem de novo (o número foi
 * reaproveitado por uma importação com ID informado, ou por uma inclusão depois
 * de um desfazer) são PULADOS — nunca sobrescritos.
 */
export async function restaurarLote(
  lote: string,
): Promise<{ restaurados: string[]; jaExistiam: string[] }> {
  const colunas = await colunasDeConexos();
  const lista = colunas.map((coluna) => col(coluna.name)).join(", ");
  const comTipos = colunas
    .map(
      (coluna) =>
        `${col(coluna.name)} ${tipoSql(coluna)} '$."${coluna.name.replace(/"/g, '\\"')}"'`,
    )
    .join(",\n         ");
  return withTransaction(async (tx) => {
    const noLote = await tx.query<{ id: string; existe: number }>(
      `select e.id, case when exists (select 1 from conexos x where x.id = e.id) then 1 else 0 end as existe
         from conexos_excluidos e
        where e.lote = @p0 and e.dados is not null`,
      [lote],
    );
    const jaExistiam = noLote.filter((linha) => linha.existe).map((linha) => linha.id);
    const restaurados = noLote.filter((linha) => !linha.existe).map((linha) => linha.id);
    if (restaurados.length) {
      // `atualizado_em` é a versão da linha (migração 014): a restauração é uma
      // gravação nova, e quem tinha a linha na tela antes não deve gravar por
      // cima dela sem perceber.
      await tx.execute(
        `insert into conexos (${lista})
         select ${colunas.map((coluna) => (coluna.name === "atualizado_em" ? "sysdatetimeoffset()" : `j.${col(coluna.name)}`)).join(", ")}
           from conexos_excluidos e
          cross apply openjson(e.dados) with (
           ${comTipos}
          ) j
          where e.lote = @p0 and e.dados is not null
            and not exists (select 1 from conexos x where x.id = e.id)`,
        [lote],
      );
      // O número voltou a ser de um conexo vivo — a linha de excluído sai.
      await tx.execute(
        `delete e from conexos_excluidos e
          where e.lote = @p0 and exists (select 1 from conexos x where x.id = e.id)
            and e.id in (select value from openjson(@p1))`,
        [lote, JSON.stringify(restaurados)],
      );
    }
    return { restaurados, jaExistiam };
  });
}

/**
 * Uma "impressão digital" do conteúdo de cada conexo — tudo menos a versão
 * (`atualizado_em`), a data de criação e as colunas `calc_*`, que o sistema
 * recalcula sozinho quando muda um cadastro.
 *
 * Serve para o Ctrl+Z de uma inclusão saber se OUTRA pessoa mexeu nas linhas
 * novas. A versão não serve: o próprio desfazer das edições da pessoa (que vêm
 * antes na pilha) a muda, e o aviso acusaria alteração onde o conteúdo voltou
 * a ser exatamente o da inclusão.
 */
export async function assinaturas(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const colunas = (await colunasDeConexos())
    .map((coluna) => coluna.name)
    .filter(
      (nome) => nome !== "atualizado_em" && nome !== "criado_em" && !nome.startsWith("calc_"),
    );
  const out: Record<string, string> = {};
  for (const parte of fatias([...new Set(ids)], LOTE)) {
    const bag = new ParamBag();
    const ph = parte.map((id) => bag.add(id)).join(", ");
    const linhas = await query<{ id: string; h: string }>(
      `select c.id, convert(varchar(64), hashbytes('SHA2_256',
                (select ${colunas.map((nome) => `c2.${col(nome)}`).join(", ")}
                   from conexos c2 where c2.id = c.id
                   for json path, without_array_wrapper, include_null_values)), 2) as h
         from conexos c where c.id in (${ph})`,
      bag.params,
    );
    for (const linha of linhas) out[linha.id] = linha.h;
  }
  return out;
}
