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
 *   4. O rastro e o CABEÇALHO saem por último, depois do recálculo (1.4.33).
 *      Enquanto o cabeçalho existe, o desfazer pode ser repetido: até a 1.4.32
 *      ele saía antes do recálculo, e uma queda nesse ponto deixava os valores
 *      calculados da carga desfeita, sem rastro e sem como repetir.
 *
 * Desde a 1.4.33 o desfazer pela tela SEGURA A TRAVA de importação (status
 * DESFAZENDO, ver `tomarDesfazer`): ninguém grava, gera conexos nem importa
 * enquanto ele roda. Se o processo cair no meio, a varredura
 * (`import-recuperacao`) o retoma — cada passo pode ser repetido. Desde a
 * 1.4.36 todo desfazer roda com a posse da carga no banco (`seNinguemDesfaz`):
 * a varredura de outra máquina só o retoma quando essa posse vence.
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
import type { CadastroHistorico } from "@/lib/historico/cadastros";
import type { Fotografia } from "@/lib/historico/diferencas";
import { executorDireto, registrarVarias } from "@/lib/historico/registrar";
import { instancia, nomeInstancia } from "@/lib/instancia";
import { iniciarPulso, sqlDonoVivo, sqlTomarPosse, type Posse } from "@/lib/trava-com-dono";
import { fotografiasDeContratos } from "@/lib/contratos/historico";
import { fotografiasDeProdutos } from "@/lib/produtos/historico";
import {
  descricaoDeContrato,
  descricaoDeProduto,
  ORIGEM_IMPORTACAO,
  registrarExclusoesDaCarga,
  type AutorCarga,
} from "./import-historico";

export interface ResultadoDesfazer {
  conexos: number;
  produtos: number;
  contratos: number;
  pessoas: number;
  lookups: number;
  /**
   * Cadastros que a carga criou e que FICARAM, porque outro registro passou a
   * usá-los (1.4.33, ver `USOS_DE_CADASTRO`).
   */
  mantidos: { produtos: number; contratos: number; pessoas: number };
  camposRestaurados: number;
  registrosRestaurados: number;
  recalculados: number;
}

/**
 * Tabelas de lookup que a carga pode ter criado, na chave `lookupNovo`, com
 * quem as usa (as FKs do banco). Tipos de solicitação, situações de pagamento
 * e origens de despesa entraram na 1.4.30: a carga os criava desde sempre, e
 * o desfazer os deixava para trás.
 *
 * Um lookup que a carga criou mas que outro registro passou a usar depois
 * (outra carga, uma edição pela tela) FICA: apagá-lo esbarraria na FK e
 * interromperia o desfazer no meio.
 */
export const LOOKUPS: Record<string, Array<[tabela: string, coluna: string]>> = {
  funcoes: [
    ["conexos", "funcao_id"],
    ["elenco_items", "funcao_id"],
  ],
  tipos_obra: [["produtos", "tipo_obra_id"]],
  orcamento: [
    ["conexos", "orcamento_id"],
    ["licenciamentos", "orcamento_id"],
    ["reexibicoes", "orcamento_id"],
  ],
  moedas: [["contratos", "moeda_id"]],
  paises: [
    ["conexos", "territorio_exibicao_id"],
    ["contratos", "pais_origem_id"],
  ],
  indices_reajuste: [
    ["conexos", "indice_reajuste_id"],
    ["contratos", "indice_reajuste_id"],
  ],
  tipos_solicitacao: [["conexos", "tipo_solicitacao_id"]],
  situacoes_pagamento: [["conexos", "situacao_pagamento_id"]],
  origem_despesa: [["conexos", "origem_despesa_id"]],
};

/**
 * Quem usa um produto, um contrato ou uma pessoa — as chaves estrangeiras do
 * banco que NÃO são `ON DELETE CASCADE` (1.4.33). O bloco 0 de
 * `scripts/verificar-desfazer-seguro.ts` confere esta lista (e a de
 * `LOOKUPS`) com o catálogo do banco.
 *
 * O cadastro que a carga criou e que outro registro passou a usar FICA: um
 * contrato cadastrado pela tela com uma pessoa da carga, um elenco de outra
 * obra, outra carga que reaproveitou a pessoa. Até a 1.4.32 o desfazer só
 * conferia os conexos de fora (`conflitoDesfazer`), apagava conexos, produtos
 * e contratos e falhava na chave estrangeira ao apagar as pessoas — a base
 * ficava pela metade, e repetir falhava no mesmo ponto. É a mesma regra que os
 * lookups já seguiam.
 */
export const USOS_DE_CADASTRO: Record<"produtos" | "contratos" | "pessoas", [string, string][]> = {
  produtos: [["conexos", "produto_id"]],
  contratos: [
    ["conexos", "contrato_id"],
    ["elenco_items", "contrato_id"],
    ["licenciamentos", "contrato_id"],
  ],
  pessoas: [
    ["conexos", "pessoa_id"],
    ["conexos", "empresa_contratada_id"],
    ["conexos", "favorecido_pessoa_id"],
    ["contrato_partes", "pessoa_id"],
    ["elenco_items", "pessoa_id"],
  ],
};

/** `not (exists … or exists …)`: ninguém usa a linha `alias.id` da tabela. */
function semUso(usos: [string, string][], alias: string): string {
  return `not (${usos
    .map(
      ([filha, coluna]) =>
        `exists (select 1 from ${identificadorSql(filha)} u where u.${identificadorSql(coluna)} = ${alias}.id)`,
    )
    .join(" or ")})`;
}

/**
 * A carga aplicada DEPOIS desta que ainda não foi desfeita, se houver (1.4.33).
 *
 * Só a carga mais recente pode ser desfeita. O rastro de uma atualização
 * aponta para os registros pelo ID, e o número de um conexo de carga desfeita
 * volta a ser usado (`sequencia-ids.ts`): desfazer a carga A, recarregar e
 * depois desfazer uma atualização B feita sobre A gravava, nos conexos novos,
 * os valores antigos dos conexos de A. Desfazendo sempre de trás para frente,
 * o rastro de uma carga nunca encontra registros que não são os dela.
 *
 * Só contam as cargas que AINDA têm cabeçalho: a que perdeu o staging não
 * tem rastro para ser desfeita nem para gravar por cima.
 */
export async function cargaPosterior(
  importId: string,
): Promise<{ quando: Date; arquivo: string | null } | null> {
  // "Quando foi aplicada": a linha da Auditoria nasce no início da aplicação;
  // a carga do roteiro de linha de comando não tem Auditoria, e vale a criação
  // do cabeçalho. A carga cuja Auditoria já diz "desfeita" não conta.
  const aplicadaEm = (alias: string) =>
    `coalesce((select max(a.criado_em) from conexos_audit a where a.import_id = ${alias}.id),
              ${alias}.criado_em)`;
  return queryOne<{ quando: Date; arquivo: string | null }>(
    `select top (1) ${aplicadaEm("i")} as quando, i.arquivo_nome as arquivo
       from conexos_import i
      where i.id <> @p0
        and i.status in ('APLICANDO', 'APLICADA', 'ERRO_APLICACAO', 'DESFAZENDO')
        and not exists (select 1 from conexos_audit a
                         where a.import_id = i.id and a.desfeito_em is not null)
        and ${aplicadaEm("i")} >
            (select ${aplicadaEm("esta")} from conexos_import esta where esta.id = @p0)
      order by 1 desc`,
    [importId],
  );
}

/** A frase da recusa de `cargaPosterior`. */
export function recusaDeOrdem(posterior: { quando: Date; arquivo: string | null }): string {
  const quando = new Date(posterior.quando).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    "Só a carga mais recente pode ser desfeita. Desfaça antes a carga de " +
    `${quando}${posterior.arquivo ? ` ("${posterior.arquivo}")` : ""}.`
  );
}

/**
 * Toma a trava de importação para DESFAZER a carga (1.4.33): status
 * DESFAZENDO e prazo que não expira, na mesma aquisição atômica do envio — só
 * se nenhuma outra carga estiver viva e os dados não estiverem sendo zerados.
 * Com a trava, as gravações da tela são recusadas (423) e ninguém inicia outra
 * importação enquanto conexos e cadastros são apagados.
 *
 * Aceita a carga que já está DESFAZENDO: é o desfazer que caiu no meio sendo
 * retomado (pela varredura ou por um novo clique). Aceita também a carga
 * INTERROMPIDA (ERRO_APLICACAO) cujo desfazer automático foi recusado ou que um
 * administrador liberou: o botão da Auditoria é o caminho que a tela manda
 * usar nesse caso. `false` = não tomou.
 *
 * Recusa a carga que OUTRO dono vivo segura (1.4.36): o desfazer, automático
 * ou pelo botão, que outra máquina ainda está fazendo. Quem chama pela tela já
 * tem a posse (`seNinguemDesfaz`), e a própria posse não atrapalha.
 */
export async function tomarDesfazer(importId: string, pedidoPor: string): Promise<boolean> {
  const { TRAVA_SEM_FIM, TRAVA_VIVA } = await import("./import-servidor");
  const alteradas = await execute(
    `update conexos_import
        set status = 'DESFAZENDO', trava_ate = @p1,
            mensagem = case when status = 'DESFAZENDO' then mensagem else @p2 end
      where id = @p0 and status in ('APLICADA', 'ERRO_APLICACAO', 'DESFAZENDO')
        and not exists (
            select 1 from conexos_import with (updlock, holdlock)
             where id <> @p0 and ${TRAVA_VIVA})
        and not exists (
            select 1 from tarefas_avulsas with (updlock, holdlock)
             where status = N'EXECUTANDO')
        and (dono = @p3 or not ${sqlDonoVivo("@p3", "@p4")})`,
    // O formato é lido por `importacaoEmAndamento` (sessao.ts) para dizer aos
    // outros usuários quem está desfazendo, e desde quando.
    [
      importId,
      TRAVA_SEM_FIM,
      `Desfazer pedido por ${pedidoPor.slice(0, 300)} em ${new Date().toISOString()}`,
      instancia(),
      nomeInstancia(),
    ],
  );
  return alteradas > 0;
}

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
 * Quem está desfazendo cada carga (1.4.3; no banco desde a 1.4.36).
 *
 * Em 29/10/2026 dois Desfazer da mesma carga rodaram juntos (o primeiro falhou
 * na tela com o banco fora do ar e o usuário clicou de novo). São quatro
 * caminhos — o botão, o fim da aplicação que caiu, a varredura (desfazer
 * automático) e a retomada do desfazer que caiu no meio —, e só um pode rodar
 * por carga.
 *
 * Até a 1.4.35 a guarda era um `Set` na memória do processo. Com duas máquinas
 * no mesmo banco (1.4.36), o `Set` de B não vê o desfazer de A: os dois
 * desfaziam a mesma carga, e a varredura de B retomava o desfazer que A ainda
 * fazia. A guarda passou a ser a posse no banco (`dono`/`vivo_ate`, ver
 * `trava-com-dono.ts`), tomada numa instrução só: de duas máquinas (ou dois
 * pedidos do mesmo processo), uma toma e a outra recebe `undefined`.
 */

/** Alguém (de qualquer máquina, este processo inclusive) segura a carga agora? */
export async function estaSendoDesfeita(importId: string): Promise<boolean> {
  const viva = await queryOne<{ x: number }>(
    `select 1 as x from conexos_import where id = @p0 and ${sqlDonoVivo("@p1", "@p2")}`,
    [importId, instancia(), nomeInstancia()],
  );
  return !!viva;
}

/**
 * Roda `fn` com a posse da carga, se ninguém vivo a segura; senão devolve
 * `undefined` sem rodar (1.4.36).
 *
 * A posse vale enquanto `fn` roda: o pulso a renova a cada minuto, e `fn`
 * recebe o `sinal`, que aborta se ela se perder (o banco ficou fora além do
 * prazo e outra máquina assumiu) — passado a `desfazerImportacaoCompleta`, o
 * desfazer para no próximo passo e não grava mais nada. No fim a posse é
 * devolvida (`dono`/`vivo_ate` nulos), tenha `fn` dado certo ou não: o
 * desfazer que falhou fica para a varredura retomar, de qualquer máquina.
 *
 * A carga cujo dono é ESTE processo conta como viva (`sqlDonoVivo`): é o que
 * barra o segundo clique do mesmo servidor. Se a devolução falhar (banco
 * fora), a carga fica presa a este processo até o prazo vencer.
 */
export async function seNinguemDesfaz<R>(
  importId: string,
  fn: (posse: Posse) => Promise<R>,
): Promise<R | undefined> {
  // Lido ANTES do update: a desistência local conta daqui (ver `iniciarPulso`).
  const tomadaEm = Date.now();
  const tomou = await execute(
    `update conexos_import set ${sqlTomarPosse("@p1")}
      where id = @p0 and not ${sqlDonoVivo("@p1", "@p2")}`,
    [importId, instancia(), nomeInstancia()],
  );
  if (!tomou) return undefined;
  const posse = iniciarPulso("conexos_import", "id", importId, tomadaEm);
  try {
    return await fn(posse);
  } finally {
    await posse.soltar();
  }
}

/** O erro de quem parou porque a posse da carga não é mais sua (1.4.36). */
function semPosse(importId: string): Error {
  const erro = new Error(`A carga ${importId} não é mais deste servidor.`);
  erro.name = "AbortError";
  return erro;
}

/**
 * O desfazer parou porque a posse se perdeu (1.4.36): o sinal abortou, ou o
 * cabeçalho já não era deste processo. Não é defeito — quem tomou a carga a
 * termina —, e não vai para Administração › Erros.
 */
export function parouSemPosse(posse: Posse | null, erro: unknown): boolean {
  return (
    !!posse?.perdida() || (posse !== null && erro instanceof Error && erro.name === "AbortError")
  );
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
  /**
   * A posse da carga (1.4.36). Com ela, o laço roda aqui e não no servidor do
   * banco, um lote por instrução, e confere o sinal antes de cada lote: a
   * posse perdida para a exclusão no próximo lote, e não no fim da tabela
   * inteira (168 mil conexos). Sem ela, o laço de sempre, numa ida só.
   */
  sinal?: AbortSignal,
): Promise<number> {
  if (sinal) {
    let total = 0;
    for (;;) {
      sinal.throwIfAborted();
      const [lote] = await query<{ n: number }>(
        `delete top (${LOTE_APAGAR}) from ${tabela} where ${cond};
         select @@rowcount as n;`,
        [importId],
      );
      const apagadas = Number(lote?.n ?? 0);
      total += apagadas;
      if (apagadas === 0) return total;
    }
  }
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
 * Apaga o rastro de alterações de uma carga, em lotes, do FIM para o começo
 * (1.4.33). O desfazer restaura cada campo pelo PRIMEIRO registro de rastro
 * dele (o de menor `id`), que guarda o valor original; um campo gravado duas
 * vezes na mesma carga tem um segundo registro com o valor intermediário.
 * Se o desfazer cair no meio desta limpeza e for retomado, o que sobrou
 * precisa ser um PREFIXO do rastro: apagando do maior `id` para o menor, o
 * primeiro registro de cada campo é sempre o último a sair, e a retomada
 * nunca restaura o valor intermediário.
 */
export async function apagarRastroDaCarga(importId: string, lote = LOTE_APAGAR): Promise<number> {
  const [contagem] = await query<{ total: number }>(
    `declare @n int = 1, @total bigint = 0;
     while @n > 0
     begin
       with fim as (
         select top (${Math.max(1, Math.floor(lote))}) id
           from conexos_import_alteracoes where import_id = @p0 order by id desc)
       delete from conexos_import_alteracoes where id in (select id from fim);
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
export async function apagarStagingDaCarga(importId: string, sinal?: AbortSignal): Promise<void> {
  for (const tabela of [
    "conexos_import_linhas",
    "conexos_import_pendencias",
    "conexos_import_mapa",
  ]) {
    // (1.4.36) Posse perdida: para antes da próxima tabela (ver `seNinguemDesfaz`).
    sinal?.throwIfAborted();
    await apagarEmLotes(tabela, "import_id = @p0", importId, sinal);
  }
}

export async function desfazerImportacaoCompleta(
  importId: string,
  /**
   * Quem desfaz, para o histórico de cadastros (1.4.30): a sessão de quem
   * clicou em Desfazer. Omitido (desfazer automático, scripts) = o sistema.
   */
  autor: AutorCarga = null,
  /**
   * A posse da carga (1.4.36, ver `seNinguemDesfaz`). Abortado, o desfazer para
   * antes do próximo passo, sem gravar mais nada: outra máquina assumiu a carga
   * e vai desfazê-la do começo (cada passo pode ser repetido). Omitido nos
   * roteiros, que não disputam a carga com ninguém.
   */
  sinal?: AbortSignal,
): Promise<ResultadoDesfazer> {
  const passo = () => sinal?.throwIfAborted();
  const novos = (tipo: string) =>
    `select valor from conexos_import_mapa where import_id = @p0 and tipo = '${tipo}'`;
  /**
   * DELETE que devolve as linhas apagadas (`output deleted.*`): é a fotografia
   * da exclusão no histórico (1.4.30), sem SELECT antes. Só nos cadastros — os
   * conexos (centenas de milhares) seguem em `apagarEmLotes`, sem histórico.
   * `tabela` é sempre constante deste arquivo.
   */
  const apagarDevolvendo = (tabela: string, cond: string) =>
    query<Fotografia>(`delete from ${tabela} output deleted.* where ${cond}`, [importId]);
  const historico = (
    cadastro: CadastroHistorico,
    linhas: Fotografia[],
    descricao?: (foto: Fotografia) => string | null,
  ) =>
    registrarExclusoesDaCarga(
      autor,
      cadastro,
      linhas.map((foto) => ({ id: String(foto.id), foto, descricao: descricao?.(foto) })),
    );

  // 1. Atualizações primeiro — ver o cabeçalho. O rastro fica para o passo 3.
  passo();
  const rev = await desfazerAtualizacoes(importId, { manterRastro: true, autor });

  // 2. O que a carga criou, de filho para pai.
  passo();
  const conexos = await apagarEmLotes("conexos", `id in (${novos("conexoNovo")})`, importId, sinal);

  // Produtos na fotografia da tela e da grade (`fotografiasDeProdutos`: a linha
  // mais licenciamentos e reexibições com nomes; o elenco só pela quantidade,
  // ver `ModoElenco`), lidos ANTES
  // de apagar, em blocos de 1.000 ids. Obra que a carga criou → exclusão; obra
  // que JÁ existia e ganhou licenciamento/reexibição → alteração, com o
  // `depois` lido de novo depois de apagar.
  const idsDe = async (tipo: string) =>
    (await query<{ valor: string }>(novos(tipo), [importId])).map((linha) => linha.valor);
  const produtosNovos = await idsDe("produtoNovo");
  const fotosProdutos = await fotografiasDeProdutos(executorDireto, produtosNovos, "contagem");
  const obrasTocadas = (
    await query<{ produto_id: string }>(
      `select produto_id from licenciamentos where id in (${novos("licNovo")})
       union
       select produto_id from reexibicoes where id in (${novos("reexNovo")})`,
      [importId],
    )
  )
    .map((linha) => linha.produto_id)
    .filter((id) => !fotosProdutos.has(id));
  const obrasAntes = await fotografiasDeProdutos(executorDireto, obrasTocadas, "contagem");

  passo();
  for (const tabela of ["elenco_items", "licenciamentos", "reexibicoes"]) {
    await execute(`delete from ${tabela} where produto_id in (${novos("produtoNovo")})`, [
      importId,
    ]);
  }
  // Desde a 1.1.6 a carga também registra licenciamento e reexibição em obra
  // que JÁ existia — esses não saem pelo produto, saem pelo próprio mapa.
  await execute(`delete from licenciamentos where id in (${novos("licNovo")})`, [importId]);
  await execute(`delete from reexibicoes where id in (${novos("reexNovo")})`, [importId]);
  const obrasDepois = await fotografiasDeProdutos(executorDireto, obrasTocadas, "contagem");
  await registrarVarias(
    executorDireto,
    [...obrasAntes].map(([id, antes]) => ({
      autor,
      cadastro: "produtos" as const,
      registroId: id,
      antes,
      depois: obrasDepois.get(id) ?? null,
      origem: ORIGEM_IMPORTACAO,
    })),
  );

  // Daqui em diante, cada cadastro só sai se ninguém mais o usa (1.4.33, ver
  // `USOS_DE_CADASTRO`). O que fica é contado em `mantidos`.
  passo();
  const produtosApagados = await apagarDevolvendo(
    "produtos",
    `id in (${novos("produtoNovo")}) and ${semUso(USOS_DE_CADASTRO.produtos, "produtos")}`,
  );
  await historico(
    "produtos",
    produtosApagados.map((foto) => fotosProdutos.get(String(foto.id)) ?? foto),
    descricaoDeProduto,
  );
  const produtos = produtosApagados.length;

  // O contrato com as partes, na forma do cadastro (`fotografiasDeContratos`),
  // lido antes de apagar em blocos de 1.000 ids.
  passo();
  const idsContratos = await idsDe("contratoNovo");
  const fotosContratos = await fotografiasDeContratos(executorDireto, idsContratos);
  // As partes só do contrato que vai sair: o contrato que fica, fica inteiro.
  await execute(
    `delete from contrato_partes
      where contrato_id in (select ct.id from contratos ct
                             where ct.id in (${novos("contratoNovo")})
                               and ${semUso(USOS_DE_CADASTRO.contratos, "ct")})`,
    [importId],
  );
  const contratosApagados = await apagarDevolvendo(
    "contratos",
    `id in (${novos("contratoNovo")}) and ${semUso(USOS_DE_CADASTRO.contratos, "contratos")}`,
  );
  await historico(
    "contratos",
    contratosApagados.map((foto) => fotosContratos.get(String(foto.id)) ?? foto),
    descricaoDeContrato,
  );
  const contratos = contratosApagados.length;

  passo();
  const pessoasApagadas = await apagarDevolvendo(
    "pessoas",
    `id in (${novos("pessoaNova")}) and ${semUso(USOS_DE_CADASTRO.pessoas, "pessoas")}`,
  );
  await historico("pessoas", pessoasApagadas);
  const pessoas = pessoasApagadas.length;

  // O que a carga criou e ficou, por estar em uso. Contado ANTES de o mapa sair.
  const restam = async (tabela: string, tipo: string) =>
    Number(
      (
        await queryOne<{ n: number }>(
          `select count(*) as n from ${identificadorSql(tabela)} where id in (${novos(tipo)})`,
          [importId],
        )
      )?.n ?? 0,
    );
  const mantidos = {
    produtos: await restam("produtos", "produtoNovo"),
    contratos: await restam("contratos", "contratoNovo"),
    pessoas: await restam("pessoas", "pessoaNova"),
  };

  let lookups = 0;
  for (const [tabela, usos] of Object.entries(LOOKUPS)) {
    passo();
    const tabelaSql = identificadorSql(tabela);
    const emUso = usos
      .map(
        ([filha, coluna]) =>
          `exists (select 1 from ${identificadorSql(filha)} u where u.${identificadorSql(coluna)} = ${tabelaSql}.id)`,
      )
      .join(" or ");
    const apagados = await apagarDevolvendo(
      tabelaSql,
      `id in (select chave from conexos_import_mapa
               where import_id = @p0 and tipo = 'lookupNovo' and valor = '${tabela}')
         and not (${emUso})`,
    );
    await historico(tabela as CadastroHistorico, apagados);
    lookups += apagados.length;
  }

  // O staging sai em lotes: a FK em cascata levaria tudo junto com o
  // cabeçalho, mas num DELETE só (ver `apagarEmLotes`). O mapa é o último dos
  // filhos porque os passos acima ainda o consultavam. O rastro de ALTERAÇÕES
  // não vai com o cabeçalho: `conexos_import_alteracoes` é sem FK de propósito.
  await apagarStagingDaCarga(importId, sinal);

  // 3. Recálculo, só do que usa um registro que acabou de ser restaurado. O
  //    insumo restaurado pode pertencer a um contrato ou produto compartilhado
  //    com conexos que não estavam na carga: o escopo segue o rastro até eles.
  //    Era "todos" — numa base de 200 mil conexos, minutos de recálculo para
  //    desfazer uma carga que só tinha criado linhas e não alterado nenhuma.
  passo();
  const recalculados = await recalcularConexos({ tipo: "alteradosPelaImportacao", importId });

  // 4. Só agora saem o rastro e, por último, o cabeçalho (1.4.33). Se o
  //    recálculo falhar (tempo esgotado, banco fora do ar), os dois continuam
  //    lá e o desfazer pode ser repetido do começo: até a 1.4.32 o cabeçalho
  //    saía antes e o rastro num `finally`, e a falha deixava `calc_*` da
  //    carga desfeita sem como recalcular só o que mudou.
  passo();
  await apagarRastroDaCarga(importId);
  passo();
  // Com a posse (1.4.36), o cabeçalho só sai se ela ainda é deste processo —
  // conferido no próprio banco, e não só pelo sinal, que chega com até um
  // pulso de atraso. Sem `sinal` (roteiros), como sempre.
  // Nenhuma linha = a posse é de outro: para como se o sinal tivesse abortado,
  // e quem chama não marca a carga como desfeita.
  if (sinal) {
    const apagou = await execute(`delete from conexos_import where id = @p0 and dono = @p1`, [
      importId,
      instancia(),
    ]);
    if (!apagou) throw semPosse(importId);
  } else await execute(`delete from conexos_import where id = @p0`, [importId]);

  return {
    conexos,
    produtos,
    contratos,
    pessoas,
    lookups,
    mantidos,
    camposRestaurados: rev.campos,
    registrosRestaurados: rev.registros,
    recalculados,
  };
}
