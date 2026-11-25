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
 * ⚠️ O registro é MEMÓRIA DE PROCESSO. Funciona porque o sistema roda como um
 * processo único atrás do nginx (ver `installer/manual/nginx/`). Se um dia
 * passar a rodar em mais de um processo ou máquina, cada um enxergará só os seus
 * conectados e o aviso deixará de alcançar todo mundo — aí o registro precisa
 * sair para fora (uma tabela com polling curto, ou um barramento). O `poll` de
 * 60 s no cliente é a rede que segura esse caso: ele não depende deste módulo.
 */

/**
 * Manda um evento por uma conexão aberta. Devolve `false` se ela já morreu.
 *
 * `dados` é o corpo do evento SSE. Fica opcional porque o primeiro evento deste
 * canal (`EVENTO_PERMISSOES`) é deliberadamente vazio; quem não manda nada
 * continua produzindo o mesmo `data: 1` de sempre.
 */
export type Enviar = (evento: string, dados?: string) => boolean;

/** userId → conexões daquele usuário (uma por aba aberta). */
const assinantes = new Map<string, Set<Enviar>>();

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

/** Manda o evento para todos os `userIds` conectados. Devolve quantos receberam. */
export function publicarParaUsuarios(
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

/** Manda o evento para TODAS as conexões abertas. Devolve quantas receberam. */
export function publicarParaTodos(evento: string, dados?: string): number {
  // Cópia das chaves: `publicarParaUsuarios` remove quem já caiu do `Map`.
  return publicarParaUsuarios([...assinantes.keys()], evento, dados);
}

/**
 * Manda o evento para todo mundo que usa um perfil de acesso.
 *
 * A consulta ao banco só acontece se houver ALGUÉM conectado. Sem essa guarda,
 * salvar um perfil às três da manhã, com o sistema vazio, ainda pagaria uma
 * consulta — barata, mas inútil, e o administrador costuma salvar várias vezes
 * seguidas enquanto ajusta as caixinhas.
 */
export async function publicarParaPerfil(profileId: string, evento: string): Promise<number> {
  if (assinantes.size === 0) return 0;
  const { query } = await import("@/db/client");
  const rows = await query<{ id: string }>(`select id from managed_users where profile_id = @p0`, [
    profileId,
  ]);
  return publicarParaUsuarios(
    rows.map((linha) => linha.id),
    evento,
  );
}

/** Quantas conexões abertas existem agora — só para diagnóstico. */
export function totalConexoes(): number {
  let total = 0;
  for (const conexoes of assinantes.values()) total += conexoes.size;
  return total;
}
