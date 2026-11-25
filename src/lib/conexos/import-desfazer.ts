/**
 * Desfazer de uma importação — a implementação única, usada pela tela de
 * Auditoria e pelo `scripts/importar-planilha.ts --desfazer`.
 *
 * Vivia só dentro do script. Ao ligar o botão na tela, copiar a lógica criaria
 * duas versões do que é uma operação destrutiva e sem volta; ela mora aqui e os
 * dois caminhos chamam a mesma função.
 *
 * ⚠️ A ORDEM importa e não é arbitrária:
 *
 *   1. Restaurar as ATUALIZAÇÕES antes de apagar o que foi criado. Uma
 *      atualização pode ter apontado um conexo para um lookup novo; restaurar
 *      primeiro é o que libera a remoção desse lookup adiante.
 *   2. Apagar filho antes de pai (conexos → elenco/licenciamento/reexibição →
 *      produtos; partes → contratos), senão a chave estrangeira recusa.
 *   3. Recalcular no fim. O desfazer restaura VALORES DE INSUMO, e as colunas
 *      `calc_*` derivadas deles continuariam com o resultado da carga desfeita.
 *      Só o que usa um registro restaurado é recalculado (1.4.21): o rastro
 *      diz quais são, e por isso ele só é apagado depois.
 *
 * Só os mapas de "novo" são consultados (`conexoNovo`, `produtoNovo`,
 * `contratoNovo`, `pessoaNova`, `lookupNovo`). Os mapas de RESOLUÇÃO apontam
 * também para registros que já existiam antes da carga — usá-los aqui apagaria
 * cadastro alheio.
 */
import { execute, query, queryOne } from "@/db/client";
import { identificadorSql } from "@/db/identificador";
import { desfazerAtualizacoes } from "./import-atualizacao";
import { recalcularConexos } from "./recalculo";

export interface ResultadoDesfazer {
  conexos: number;
  produtos: number;
  contratos: number;
  pessoas: number;
  lookups: number;
  camposRestaurados: number;
  registrosRestaurados: number;
  recalculados: number;
}

/** Tabelas de lookup que a carga pode ter criado, na chave `lookupNovo`. */
const LOOKUPS = [
  "funcoes",
  "tipos_obra",
  "orcamento",
  "moedas",
  "paises",
  "indices_reajuste",
] as const;

/**
 * O rastro de uma carga sobrevive? Sem `conexos_import` não há mapa (a FK é
 * ON DELETE CASCADE), e sem mapa não há como saber o que a carga criou.
 *
 * Isso acontece de verdade: a manutenção do ambiente limpa o staging, e o log
 * de auditoria continua lá. A tela precisa saber disso ANTES de oferecer o
 * botão, em vez de descobrir no meio da operação.
 */
export async function podeDesfazer(importId: string): Promise<boolean> {
  const contagem = await queryOne<{ n: number }>(
    `select count(*) as n from conexos_import where id = @p0`,
    [importId],
  );
  return Number(contagem?.n ?? 0) > 0;
}

/**
 * Verifica, ANTES de apagar qualquer coisa, se existe conexo que NÃO veio desta
 * carga apontando para um produto/contrato/pessoa que ela criou. Se existir, o
 * desfazer bateria numa FK ao apagar esse pai — mas só depois de já ter apagado
 * conexos e filhos, deixando estado parcial e o cabeçalho sem `desfeito_em`.
 * Melhor recusar limpo aqui. Devolve a mensagem de recusa, ou null se pode seguir.
 *
 * Usa NOT EXISTS/EXISTS (não `NOT IN`) para ser à prova de NULL na subconsulta.
 */
export async function conflitoDesfazer(importId: string): Promise<string | null> {
  const contagem = await queryOne<{ n: number }>(
    `select count(*) as n from conexos c
      where not exists (select 1 from conexos_import_mapa m
                         where m.import_id = @p0 and m.tipo = 'conexoNovo' and m.valor = c.id)
        and ( exists (select 1 from conexos_import_mapa m
                       where m.import_id = @p0 and m.tipo = 'produtoNovo' and m.valor = c.produto_id)
           or exists (select 1 from conexos_import_mapa m
                       where m.import_id = @p0 and m.tipo = 'contratoNovo' and m.valor = c.contrato_id)
           or exists (select 1 from conexos_import_mapa m
                       where m.import_id = @p0 and m.tipo = 'pessoaNova' and m.valor = c.pessoa_id)
           or exists (select 1 from conexos_import_mapa m
                       where m.import_id = @p0 and m.tipo = 'licNovo' and m.valor = c.licenciamento_id)
           or exists (select 1 from conexos_import_mapa m
                       where m.import_id = @p0 and m.tipo = 'reexNovo' and m.valor = c.reexibicao_id) )`,
    [importId],
  );
  if (Number(contagem?.n ?? 0) > 0) {
    return (
      "Não é possível desfazer esta carga: existem conexos criados fora dela que " +
      "dependem de produtos, contratos ou pessoas que ela criou. Remova esses conexos " +
      "antes de desfazer."
    );
  }
  return null;
}

/**
 * As cargas que este processo está desfazendo agora (1.4.3).
 *
 * Em 29/10/2026 dois Desfazer da mesma carga rodaram juntos (o primeiro falhou
 * na tela com o banco fora do ar e o usuário clicou de novo). Com o desfazer
 * automático são três caminhos — o botão, o fim da aplicação que caiu e a
 * varredura —, e só um pode rodar por carga. O servidor é um processo só.
 */
const desfazendo = new Set<string>();

export function estaSendoDesfeita(importId: string): boolean {
  return desfazendo.has(importId);
}

/** Roda `fn` se ninguém estiver desfazendo a carga; senão devolve `undefined`. */
export async function seNinguemDesfaz<R>(
  importId: string,
  fn: () => Promise<R>,
): Promise<R | undefined> {
  if (desfazendo.has(importId)) return undefined;
  desfazendo.add(importId);
  try {
    return await fn();
  } finally {
    desfazendo.delete(importId);
  }
}

/** Linhas por DELETE nas tabelas grandes, para não segurar lock nem inflar o log. */
const LOTE_APAGAR = 20_000;

/**
 * `delete from <tabela> where <cond>` em lotes de `LOTE_APAGAR` (1.4.21).
 *
 * Uma carga grande cria 168 mil conexos e outro tanto de linhas de staging: um
 * DELETE só segurava o lock da tabela e fazia o log de transação crescer pelo
 * tamanho de tudo. O laço roda no servidor e cada lote é autocommit. `tabela`
 * e `cond` são texto deste arquivo, nunca entrada de usuário.
 */
export async function apagarEmLotes(
  tabela: string,
  cond: string,
  importId: string,
): Promise<number> {
  const [contagem] = await query<{ total: number }>(
    `declare @n int = 1, @total bigint = 0;
     while @n > 0
     begin
       delete top (${LOTE_APAGAR}) from ${tabela} where ${cond};
       set @n = @@rowcount;
       set @total = @total + @n;
     end
     select @total as total;`,
    [importId],
  );
  return Number(contagem?.total ?? 0);
}

/**
 * As linhas de trabalho de uma carga (staging), em lotes. O cabeçalho
 * (`conexos_import`) fica para quem chama: a FK em cascata levaria tudo junto,
 * mas num DELETE só. O mapa é o último porque o desfazer ainda o consulta
 * enquanto apaga o que a carga criou. O que sobrar — a planilha guardada, uma
 * linha que chegou no meio — sai com o cabeçalho, pela cascata.
 */
export async function apagarStagingDaCarga(importId: string): Promise<void> {
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_pendencias",
    "conexos_import_mapa",
  ])
    await apagarEmLotes(tabela, "import_id = @p0", importId);
}

export async function desfazerImportacaoCompleta(importId: string): Promise<ResultadoDesfazer> {
  const novos = (tipo: string) =>
    `select valor from conexos_import_mapa where import_id = @p0 and tipo = '${tipo}'`;
  const apagar = (sql: string) => execute(sql, [importId]);

  // 1. Atualizações primeiro — ver o cabeçalho. O rastro fica para o passo 3.
  const rev = await desfazerAtualizacoes(importId, { manterRastro: true });

  // 2. O que a carga criou, de filho para pai.
  const conexos = await apagarEmLotes("conexos", `id in (${novos("conexoNovo")})`, importId);
  for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"]) {
    await apagar(`delete from ${tabela} where produto_id in (${novos("produtoNovo")})`);
  }
  // Desde a 1.1.6 a carga também registra licenciamento e reexibição em obra
  // que JÁ existia — esses não saem pelo produto, saem pelo próprio mapa.
  await apagar(`delete from licenciamentos where id in (${novos("licNovo")})`);
  await apagar(`delete from reexibicoes where id in (${novos("reexNovo")})`);
  const produtos = await apagar(`delete from produtos where id in (${novos("produtoNovo")})`);
  await apagar(`delete from contrato_partes where contrato_id in (${novos("contratoNovo")})`);
  const contratos = await apagar(`delete from contratos where id in (${novos("contratoNovo")})`);
  const pessoas = await apagar(`delete from pessoas where id in (${novos("pessoaNova")})`);

  let lookups = 0;
  for (const tabela of LOOKUPS) {
    lookups += await apagar(
      `delete from ${identificadorSql(tabela)} where id in (select chave from conexos_import_mapa
         where import_id = @p0 and tipo = 'lookupNovo' and valor = '${tabela}')`,
    );
  }

  // O staging sai em lotes, e o cabeçalho por último: a FK em cascata levaria
  // tudo junto, mas num DELETE só (ver `apagarEmLotes`). O mapa é o último dos
  // filhos porque os passos acima ainda o consultavam. O rastro de ALTERAÇÕES
  // não vai com o cabeçalho: `conexos_import_alteracoes` é sem FK de propósito.
  await apagarStagingDaCarga(importId);
  await execute(`delete from conexos_import where id = @p0`, [importId]);

  // 3. Recálculo, só do que usa um registro que acabou de ser restaurado. O
  //    insumo restaurado pode pertencer a um contrato ou produto compartilhado
  //    com conexos que não estavam na carga: o escopo segue o rastro até eles.
  //    Era "todos" — numa base de 200 mil conexos, minutos de recálculo para
  //    desfazer uma carga que só tinha criado linhas e não alterado nenhuma.
  //    O rastro sai no `finally`: com ou sem recálculo, não sobra para trás.
  let recalculados = 0;
  try {
    recalculados = await recalcularConexos({ tipo: "alteradosPelaImportacao", importId });
  } finally {
    await apagarEmLotes("conexos_import_alteracoes", "import_id = @p0", importId);
  }

  return {
    conexos,
    produtos,
    contratos,
    pessoas,
    lookups,
    camposRestaurados: rev.campos,
    registrosRestaurados: rev.registros,
    recalculados,
  };
}
