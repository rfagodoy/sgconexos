/**
 * O contrato do canal de eventos: o endereço e os nomes dos eventos.
 *
 * Fica num arquivo só de constantes porque os DOIS LADOS precisam dele. O
 * servidor (`rota.ts`, `hub.ts`) puxa `@/db/client` e a sessão; o cliente
 * (`auth.tsx`) não pode encostar nisso — importar o módulo do servidor para
 * pegar uma string arrastaria o banco inteiro para o pacote do navegador. Este
 * arquivo não importa nada, então atravessa a fronteira sem carregar nada junto.
 */

/** Endereço do canal SSE. Atendido em `src/server.ts`, fora do roteador. */
export const CAMINHO_EVENTOS = "/api/eventos";

/**
 * "Suas permissões podem ter mudado — releia."
 *
 * O evento é deliberadamente VAZIO. Ele não diz o que mudou nem manda permissão
 * nenhuma: quem responde a essa pergunta é o `meAction()` que o cliente dispara
 * em seguida, contra o banco. Assim o canal nunca vira uma via de concessão de
 * acesso — no pior caso ele faz o cliente reler o que já era verdade.
 */
export const EVENTO_PERMISSOES = "permissoes-alteradas";
