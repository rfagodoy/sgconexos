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

/**
 * "Quem está editando o quê, na grade de Conexos."
 *
 * ⚠️ ESTE EVENTO TEM CARGA, e é o primeiro a ter. O `EVENTO_PERMISSOES` acima é
 * vazio de propósito, para o canal nunca virar via de concessão de acesso. A
 * regra não muda; ela só precisa ser dita com mais precisão:
 *
 *   o canal pode CARREGAR o que é de exibição, e nunca o que é de AUTORIZAÇÃO.
 *
 * A carga daqui é nome de pessoa e endereço de célula — serve para desenhar
 * borda e etiqueta. Ela não autoriza nada e não é acreditada por ninguém: a
 * trava que de fato recusa uma gravação é conferida NO SERVIDOR, contra o
 * registro em memória, dentro do `updateConexoFields`. Um evento forjado pinta
 * uma borda errada na tela de alguém; não escreve uma linha no banco.
 *
 * A carga é o mapa INTEIRO, não um diff. São poucas entradas (uma por pessoa
 * editando agora, não por célula da grade), e mandar o estado completo faz o
 * cliente se curar sozinho de qualquer evento perdido — com diff, uma queda de
 * conexão deixaria bordas fantasmas até o próximo F5.
 */
export const EVENTO_PRESENCA = "presenca-conexos";

/**
 * "As colunas da grade de Conexos mudaram — releia."
 *
 * Rótulo de coluna nativa, e definição de coluna de usuário, são de TODOS: quem
 * renomeia "Produto" para "Obra" espera que a equipe veja "Obra" já, não no
 * próximo F5. Vazio, como o `EVENTO_PERMISSOES`: quem responde o que mudou são
 * `listarRotulosColunas` e `listarColunasUsuario`, contra o banco.
 */
export const EVENTO_COLUNAS = "colunas-alteradas";

/**
 * "A trava de importação mudou de mão — releia."
 *
 * Só uma importação roda por vez no sistema inteiro (migração 016). Sem este
 * aviso, quem estivesse com a tela de Conexos aberta veria o botão "Importar
 * XLS" desabilitado até dar F5, mesmo depois de o colega ter terminado — e,
 * pior, quem abriu a tela ANTES de o colega começar veria o botão habilitado e
 * só descobriria a trava ao escolher o arquivo e esperar o envio.
 *
 * Vazio, como o `EVENTO_PERMISSOES`: quem responde "travada por quem, desde
 * quando" é o `estadoImportacao`, contra o banco. A trava que de fato recusa um
 * envio é o INSERT condicional no servidor; um evento forjado, no máximo,
 * desabilita um botão na tela de alguém.
 */
export const EVENTO_IMPORTACAO = "importacao-alterada";

/**
 * Nome do evento de JANELA pelo qual `auth.tsx` repassa avisos do canal para o
 * resto do cliente. Serve para não abrir um `EventSource` a mais por aba: o
 * navegador aceita só 6 conexões HTTP/1.1 por endereço, e cada canal SSE ocupa
 * uma o tempo todo — com três por aba, duas abas abertas já travariam o sistema.
 */
export const EVENTO_JANELA_COLUNAS = "sg:colunas-alteradas";

/** Idem, para a trava de importação. Ver `EVENTO_JANELA_COLUNAS`. */
export const EVENTO_JANELA_IMPORTACAO = "sg:importacao-alterada";
