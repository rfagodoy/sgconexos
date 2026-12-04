/**
 * Avisos do SERVIDOR para os navegadores que estão com o sistema aberto.
 *
 * Existe por um motivo só, e é bom não confundi-lo com autorização: a
 * autorização SEMPRE foi ao vivo. `sessaoAtual()` lê o perfil do banco a cada
 * server function, então tirar uma permissão de alguém já valia na requisição
 * seguinte. O que ficava velho era o ESPELHO de tela — o `user.permissions` do
 * contexto React, carregado uma vez por `meAction()` a cada carga de página. Na
 * prática o usuário continuava vendo botões que o servidor já recusava.
 *
 * Este módulo é o empurrão que faz o espelho se atualizar sozinho. Nada que
 * trafega por aqui concede acesso: o evento é um aviso vazio ("algo mudou para
 * você"), e quem decide o que mudou é o `meAction()` que o cliente dispara em
 * seguida — contra o banco, como sempre. Mesmo que alguém forjasse um evento, o
 * resultado seria o cliente reler as próprias permissões verdadeiras.
 *
 * ── Duas máquinas (1.4.36) ──
 *
 * As conexões abertas continuam na memória do processo — uma conexão SSE é,
 * por natureza, de uma máquina só. O que mudou é o caminho do aviso: cada
 * `publicar…` entrega aos conectados DESTA máquina na hora, como sempre, e
 * grava o aviso na tabela `eventos` (migração 058). A outra máquina lê a
 * tabela a cada 2 s (`ponte-banco.ts`) e entrega aos conectados DELA, pelas
 * funções `entregar…` abaixo — que não gravam de novo. Com uma máquina só, a
 * ponte lê e não acha nada de outra origem: o comportamento é o de antes. O
 * `poll` de 60 s do cliente continua como rede só para as PERMISSÕES; coluna
 * e importação não têm poll, e dependem da ponte não perder aviso.
 */

/**
 * Manda um evento por uma conexão aberta. Devolve `false` se ela já morreu.
 *
 * `dados` é o corpo do evento SSE. Fica opcional porque o primeiro evento deste
 * canal (`EVENTO_PERMISSOES`) é deliberadamente vazio; quem não manda nada
 * continua produzindo o mesmo `data: 1` de sempre.
 */
export type Enviar = (evento: string, dados?: string) => boolean;

/**
 * userId → conexões daquele usuário (uma por aba aberta).
 *
 * Em `globalThis` (1.4.36), como os outros registros do servidor: o
 * empacotador pode gerar mais de uma cópia deste módulo, e a ponte (que entra
 * pelo `server.ts`) precisa entregar nas MESMAS conexões que a rota registrou.
 */
const CHAVE_ASSINANTES = Symbol.for("sgconexos.eventos.assinantes");
const assinantes: Map<string, Set<Enviar>> = ((globalThis as Record<symbol, unknown>)[
  CHAVE_ASSINANTES
] ??= new Map<string, Set<Enviar>>()) as Map<string, Set<Enviar>>;

// Reexportado para quem publica não precisar conhecer dois módulos.
export { EVENTO_PERMISSOES, EVENTO_PRESENCA, EVENTO_COLUNAS, EVENTO_IMPORTACAO } from "./protocolo";

/**
 * Registra uma conexão e devolve a função que a remove.
 *
 * Quem chama é obrigado a chamar o retorno quando a conexão cair — sem isso o
 * `Map` cresce para sempre. A rota faz isso no `abort` da requisição e no
 * `cancel` do stream, que são os dois caminhos por onde um navegador some.
 */
export function inscrever(userId: string, enviar: Enviar): () => void {
  let conexoes = assinantes.get(userId);
  if (!conexoes) {
    conexoes = new Set();
    assinantes.set(userId, conexoes);
  }
  conexoes.add(enviar);

  return () => {
    const atuais = assinantes.get(userId);
    if (!atuais) return;
    atuais.delete(enviar);
    if (atuais.size === 0) assinantes.delete(userId);
  };
}

/** Para onde vai um aviso gravado em `eventos` (coluna `alvo`). */
export type AlvoEvento = "todos" | "usuarios" | "perfil";

/**
 * Grava o aviso em `eventos`, para a outra máquina entregar aos conectados
 * dela (1.4.36). Não espera nem lança: quem publica é uma gravação que já
 * aconteceu (perfil salvo, coluna criada), e o aviso é acessório — se a
 * gravação falhar, a tela da outra máquina fica velha: até o `poll` de 60 s
 * do cliente nas permissões, até o F5 nas colunas e na importação.
 */
function gravarParaAOutraMaquina(
  alvo: AlvoEvento,
  alvos: string | null,
  evento: string,
  dados?: string,
): void {
  void (async () => {
    const [{ execute }, { instancia }] = await Promise.all([
      import("@/db/client"),
      import("@/lib/instancia"),
    ]);
    await execute(
      `insert into eventos (origem, alvo, alvos, evento, dados) values (@p0, @p1, @p2, @p3, @p4)`,
      [instancia(), alvo, alvos, evento, dados ?? null],
    );
  })().catch(async (erro) => {
    const { avisar } = await import("@/lib/aviso");
    avisar("eventos.nao_gravado", erro, { evento });
  });
}

/**
 * Entrega o evento às conexões DESTA máquina dos `userIds`, sem gravar em
 * `eventos`. Devolve quantas receberam. É o que a ponte usa para entregar o
 * que veio da outra máquina.
 */
export function entregarParaUsuarios(
  userIds: Iterable<string>,
  evento: string,
  dados?: string,
): number {
  let entregues = 0;
  for (const userId of userIds) {
    const conexoes = assinantes.get(userId);
    if (!conexoes) continue;
    // Cópia: `enviar` pode falhar e remover a própria conexão do Set.
    for (const enviar of [...conexoes]) {
      if (enviar(evento, dados)) entregues++;
      else conexoes.delete(enviar);
    }
    if (conexoes.size === 0) assinantes.delete(userId);
  }
  return entregues;
}

/** Entrega a TODAS as conexões desta máquina, sem gravar em `eventos`. */
export function entregarParaTodos(evento: string, dados?: string): number {
  // Cópia das chaves: `entregarParaUsuarios` remove quem já caiu do `Map`.
  return entregarParaUsuarios([...assinantes.keys()], evento, dados);
}

/**
 * Entrega a quem usa o perfil e está conectado NESTA máquina, sem gravar.
 *
 * A consulta ao banco só acontece se houver ALGUÉM conectado aqui. Sem essa
 * guarda, salvar um perfil às três da manhã, com o sistema vazio, ainda
 * pagaria uma consulta — barata, mas inútil, e o administrador costuma salvar
 * várias vezes seguidas enquanto ajusta as caixinhas.
 */
export async function entregarParaPerfil(
  profileId: string,
  evento: string,
  dados?: string,
): Promise<number> {
  if (assinantes.size === 0) return 0;
  const { query } = await import("@/db/client");
  const rows = await query<{ id: string }>(`select id from managed_users where profile_id = @p0`, [
    profileId,
  ]);
  return entregarParaUsuarios(
    rows.map((linha) => linha.id),
    evento,
    dados,
  );
}

/**
 * Manda o evento para os `userIds`: entrega aos conectados desta máquina e
 * grava para a outra (1.4.36). Devolve quantos receberam AQUI.
 */
export function publicarParaUsuarios(
  userIds: Iterable<string>,
  evento: string,
  dados?: string,
): number {
  const lista = [...userIds];
  if (lista.length === 0) return 0;
  gravarParaAOutraMaquina("usuarios", JSON.stringify(lista), evento, dados);
  return entregarParaUsuarios(lista, evento, dados);
}

/** Manda o evento para TODAS as conexões, nas duas máquinas. Devolve quantas receberam aqui. */
export function publicarParaTodos(evento: string, dados?: string): number {
  gravarParaAOutraMaquina("todos", null, evento, dados);
  return entregarParaTodos(evento, dados);
}

/**
 * Manda o evento para todo mundo que usa um perfil de acesso, nas duas
 * máquinas.
 *
 * O que vai para `eventos` é o ID DO PERFIL, e não a lista de usuários (1.4.36):
 * cada máquina resolve quem o usa na hora de entregar, e só se tiver alguém
 * conectado (a guarda de `entregarParaPerfil`). Gravar a lista obrigaria a
 * máquina que publica a consultar o banco mesmo sem ninguém conectado nela.
 */
export async function publicarParaPerfil(profileId: string, evento: string): Promise<number> {
  gravarParaAOutraMaquina("perfil", profileId, evento);
  return entregarParaPerfil(profileId, evento);
}

/** Quantas conexões abertas existem agora — só para diagnóstico. */
export function totalConexoes(): number {
  let total = 0;
  for (const conexoes of assinantes.values()) total += conexoes.size;
  return total;
}
