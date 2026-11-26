/**
 * Quem está com a grade de Conexos aberta, e em qual célula cada um está.
 *
 * ── O que isto é, e o que NÃO é ──
 *
 * É conforto: faz a tela mostrar a borda colorida com o nome de quem está na
 * célula, e faz o `updateConexoFields` recusar a gravação de quem tentar
 * escrever numa célula ocupada por outro. Evita o encontrão.
 *
 * NÃO é a garantia de que ninguém perde trabalho. Essa é a gravação
 * condicional da migração 014: a versão da linha volta ao servidor e o UPDATE
 * só acontece se a linha ainda estiver nela. A trava daqui pode cair, expirar
 * ou sumir num restart; a versão continua correta em qualquer um desses casos.
 * Se um dia for preciso escolher entre as duas, é esta que se descarta.
 *
 * ── Por que memória de processo ──
 *
 * Mesma escolha (e mesmo limite) do `eventos/hub.ts`, que já guarda as conexões
 * abertas assim: o sistema roda como UM processo atrás do nginx. Uma tabela
 * daria durabilidade que este dado não quer — trava não deve sobreviver ao
 * restart, e um `delete` a cada blur num banco que já recebe importação de 200
 * mil linhas é custo sem retorno.
 *
 * 🔴 O DIA EM QUE RODAR EM DOIS PROCESSOS, ISTO PASSA A MENTIR. Cada instância
 * veria metade das travas e a tela diria "livre" sobre célula ocupada — pior
 * que não ter trava, porque a pessoa confia nela. Nesse dia o registro sai
 * daqui para uma tabela com poda curta, e o `updateConexoFields` passa a
 * consultá-la. A gravação condicional continua valendo sem mudar nada.
 *
 * ── Prazo, e por que ele é obrigatório ──
 *
 * Toda entrada morre sozinha. Sem isso, o notebook que fechou a tampa deixaria
 * a célula travada para sempre, sem ninguém no sistema capaz de destravá-la —
 * o modo clássico de uma trava colaborativa virar suporte por telefone.
 */
import { publicarParaUsuarios, EVENTO_PRESENCA } from "@/lib/eventos/hub";
import {
  chaveDaCelula,
  TOTAL_CORES_PRESENCA,
  type CelulaOcupada,
  type EstadoPresenca,
} from "./presenca-tipos";

/**
 * Quanto tempo uma entrada vale sem notícias. O cliente renova a cada
 * `INTERVALO_SINAL_MS`; três sinais perdidos derrubam a trava.
 *
 * Folgado de propósito: a aba em segundo plano tem os temporizadores
 * estrangulados pelo navegador, e um prazo curto derrubaria a trava de quem só
 * olhou outra janela por um instante.
 */
const VALIDADE_MS = 30_000;

/** De quanto em quanto tempo o cliente deve dar sinal de vida. */
export const INTERVALO_SINAL_MS = 10_000;

interface Entrada {
  userId: string;
  nome: string;
  desde: number;
  expiraEm: number;
}

/**
 * Quem está com a grade aberta. userId → nome + cor + prazo.
 *
 * A ordem do `Map` é a ordem de chegada (renovar com `set` numa chave que já
 * existe não a move), e é nessa ordem que os avatares aparecem.
 */
const assistindo = new Map<string, { nome: string; cor: number; expiraEm: number }>();

/**
 * A primeira cor da paleta que ninguém presente está usando.
 *
 * Decidida AQUI, e não no navegador, porque todas as telas precisam concordar:
 * se cada uma derivasse a cor da própria lista, uma pessoa podia ser violeta
 * para um e âmbar para outro. Com mais gente do que cores, repete a partir da
 * primeira — é o único caso em que duas pessoas dividem cor.
 */
function corLivre(): number {
  const usadas = new Set([...assistindo.values()].map((presenca) => presenca.cor));
  for (let i = 0; i < TOTAL_CORES_PRESENCA; i++) if (!usadas.has(i)) return i;
  return assistindo.size % TOTAL_CORES_PRESENCA;
}

/** Célula ocupada. `chaveDaCelula(conexoId, colId)` → quem. */
const ocupadas = new Map<string, Entrada & { conexoId: string; colId: string }>();

/** Onde cada pessoa está agora. userId → chave da célula. Uma por pessoa. */
const ondeEstou = new Map<string, string>();

/**
 * Descarta o que venceu. Roda a cada toque em vez de num temporizador: sem
 * ninguém mexendo na grade não há nada a expirar que interesse a alguém, e um
 * `setInterval` de módulo seguraria o processo vivo à toa.
 */
function podar(agora: number): boolean {
  let mudou = false;
  for (const [userId, presenca] of assistindo) {
    if (presenca.expiraEm > agora) continue;
    assistindo.delete(userId);
    mudou = true;
  }
  for (const [chave, entrada] of ocupadas) {
    if (entrada.expiraEm > agora) continue;
    ocupadas.delete(chave);
    ondeEstou.delete(entrada.userId);
    mudou = true;
  }
  return mudou;
}

/** O estado como ele viaja para as telas. */
function estado(): EstadoPresenca {
  return {
    celulas: [...ocupadas.values()].map(
      ({ conexoId, colId, userId, nome, desde }): CelulaOcupada => ({
        conexoId,
        colId,
        userId,
        nome,
        desde,
      }),
    ),
    pessoas: [...assistindo].map(([userId, presenca]) => ({
      userId,
      nome: presenca.nome,
      cor: presenca.cor,
    })),
  };
}

/**
 * Manda o estado para quem está com a grade aberta — e só para eles.
 *
 * Não é `publicarParaTodos` de propósito: quem está em Contratos não tem o que
 * fazer com isso, e a carga traz nome de pessoa e o que ela está editando.
 * Mandar só a quem a tela interessa é ao mesmo tempo menos tráfego e menos
 * exposição.
 */
function anunciar() {
  const dados = JSON.stringify(estado());
  publicarParaUsuarios(assistindo.keys(), EVENTO_PRESENCA, dados);
}

/**
 * "Estou na grade, e (talvez) nesta célula." Renova o prazo e devolve o estado.
 *
 * É a ÚNICA porta de entrada: serve de chegada, de saída de célula (`celula`
 * nula), e de sinal de vida. Uma função só evita o descompasso entre três
 * caminhos que precisariam concordar sobre o mesmo prazo.
 *
 * Devolve `{ estado, recusada }` — `recusada` quando a célula pedida já é de
 * outra pessoa. Nesse caso a pessoa continua assistindo, mas sem célula: é o
 * que faz a tela não abrir o editor.
 */
export function sincronizar(
  userId: string,
  nome: string,
  celula: { conexoId: string; colId: string } | null,
): { estado: EstadoPresenca; recusada: boolean } {
  const agora = Date.now();
  podar(agora);

  // A cor fica com a pessoa enquanto ela estiver na tela; só quem CHEGA agora
  // recebe uma nova.
  const cor = assistindo.get(userId)?.cor ?? corLivre();
  assistindo.set(userId, { nome, cor, expiraEm: agora + VALIDADE_MS });

  const anterior = ondeEstou.get(userId);
  let recusada = false;

  if (!celula) {
    if (anterior) {
      ocupadas.delete(anterior);
      ondeEstou.delete(userId);
    }
  } else {
    const chave = chaveDaCelula(celula.conexoId, celula.colId);
    const dono = ocupadas.get(chave);
    if (dono && dono.userId !== userId) {
      // Ocupada por outro. Solta a minha anterior mesmo assim: eu saí dela de
      // qualquer forma, e mantê-la presa seria travar duas células por pessoa.
      if (anterior) {
        ocupadas.delete(anterior);
        ondeEstou.delete(userId);
      }
      recusada = true;
    } else {
      // Uma célula por pessoa: entrar numa nova solta a anterior. Sem isto,
      // atravessar a grade clicando deixaria um rastro de células travadas.
      if (anterior && anterior !== chave) ocupadas.delete(anterior);
      ocupadas.set(chave, {
        conexoId: celula.conexoId,
        colId: celula.colId,
        userId,
        nome,
        // `desde` é preservado ao renovar: é o que a tela mostra como "há 14
        // segundos". Reiniciá-lo a cada sinal de vida faria o contador nunca
        // passar de 10 s.
        desde: dono?.userId === userId ? dono.desde : agora,
        expiraEm: agora + VALIDADE_MS,
      });
      ondeEstou.set(userId, chave);
    }
  }

  anunciar();
  return { estado: estado(), recusada };
}

/** "Fechei a grade." Tira a pessoa e a célula dela. */
export function sair(userId: string): void {
  const chave = ondeEstou.get(userId);
  if (chave) ocupadas.delete(chave);
  ondeEstou.delete(userId);
  assistindo.delete(userId);
  anunciar();
}

/**
 * Quem está nesta célula, se houver alguém e não for `exceto`.
 *
 * É o que o `updateConexoFields` consulta para recusar a gravação. Poda antes
 * de responder: uma trava vencida não pode barrar ninguém.
 */
export function donoDaCelula(
  conexoId: string,
  colId: string,
  exceto?: string,
): { userId: string; nome: string } | null {
  if (podar(Date.now())) anunciar();
  const entrada = ocupadas.get(chaveDaCelula(conexoId, colId));
  if (!entrada || entrada.userId === exceto) return null;
  return { userId: entrada.userId, nome: entrada.nome };
}
