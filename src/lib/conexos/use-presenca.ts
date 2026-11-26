/**
 * A presença do lado da tela: quem está na grade, em que célula, e onde EU estou.
 *
 * Duas vias, porque o canal de eventos é de mão única:
 *
 *   desce  `EventSource` em `/api/eventos`, evento `presenca-conexos`
 *   sobe   `sincronizarPresenca`, um server function
 *
 * A mesma chamada de subida faz chegada, troca de célula, saída e sinal de
 * vida. Ver `presenca-registro.ts`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EVENTO_PRESENCA } from "@/lib/eventos/protocolo";
import { assinarEventos } from "@/lib/eventos/canal";
import { sincronizarPresenca, sairDaPresenca } from "./presenca-actions";
import {
  chaveDaCelula,
  corDaPresenca,
  type CelulaOcupada,
  type EstadoPresenca,
  type PessoaNaTela,
} from "./presenca-tipos";

const VAZIO: EstadoPresenca = { celulas: [], pessoas: [] };

/**
 * Lê a carga do evento. Devolve `null` para qualquer coisa que não tenha a
 * forma esperada, e a tela então ignora aquele evento.
 *
 * ⚠️ Não é zelo excessivo. Isto já quebrou a grade uma vez: o canal entregou
 * `data: 1` (o aviso VAZIO, que é o formato do `EVENTO_PERMISSOES`) e o
 * `JSON.parse` devolveu o número `1` — daí `estado.celulas` virou `undefined`
 * e a tela inteira caiu no "Esta página não carregou". Um defeito no
 * PROTOCOLO derrubou a TELA.
 *
 * A causa foi corrigida, mas a lição fica: o que chega pelo canal é entrada
 * externa. Presença é um enfeite útil; ela não tem o direito de tirar a grade
 * de Conexos do ar.
 */
function lerEstado(cru: string): EstadoPresenca | null {
  try {
    const lido = JSON.parse(cru) as unknown;
    if (!lido || typeof lido !== "object") return null;
    const estadoLido = lido as Partial<EstadoPresenca>;
    if (!Array.isArray(estadoLido.celulas) || !Array.isArray(estadoLido.pessoas)) return null;
    // `cor` fora do formato vira 0 em vez de derrubar o evento: é enfeite.
    const pessoas = estadoLido.pessoas.map((pessoa) => ({
      ...pessoa,
      cor: Number.isInteger(pessoa?.cor) ? pessoa.cor : 0,
    }));
    return { celulas: estadoLido.celulas, pessoas };
  } catch {
    return null;
  }
}

export interface Presenca {
  /** Quem está com a grade aberta, EU incluído, na ordem de chegada. */
  pessoas: PessoaNaTela[];
  /** A cor (valor CSS) de uma pessoa — a mesma no avatar e na borda da célula. */
  corDe: (userId: string) => string;
  /** A célula em que a pessoa está agora, se estiver em alguma. */
  celulaDe: (userId: string) => CelulaOcupada | null;
  /** Quem está nesta célula, se for OUTRA pessoa. `null` quando está livre. */
  donoDaCelula: (conexoId: string, colId: string) => CelulaOcupada | null;
  /** Entrei numa célula. Devolve `false` se ela já era de outra pessoa. */
  entrar: (conexoId: string, colId: string) => Promise<boolean>;
  /** Saí da célula em que eu estava. */
  sair: () => void;
  /** Meu próprio id, para a tela distinguir a minha borda da dos outros. */
  meuId: string | null;
  /** O canal está de pé? Quando não está, a tela não promete exclusividade. */
  ligado: boolean;
}

/**
 * @param ativo desliga tudo quando a grade não está na tela (ou o usuário não
 *        pode editar). Sem isso, abrir outra rota deixaria o `EventSource` e o
 *        sinal de vida rodando à toa.
 */
export function usePresenca(ativo: boolean): Presenca {
  const [estado, setEstado] = useState<EstadoPresenca>(VAZIO);
  const [meuId, setMeuId] = useState<string | null>(null);
  const [ligado, setLigado] = useState(false);

  /**
   * Onde eu estou, em `ref` e não em `state`: o sinal de vida precisa ler o
   * valor mais recente de dentro de um `setInterval` que não pode ser recriado
   * a cada troca de célula — recriá-lo reiniciaria o relógio e, numa grade em
   * que se anda rápido, o sinal nunca chegaria a disparar.
   */
  const minhaCelula = useRef<{ conexoId: string; colId: string } | null>(null);
  const intervaloMs = useRef(10_000);

  /** Uma subida ao servidor. Devolve se a célula pedida foi aceita. */
  const subir = useCallback(
    async (celula: { conexoId: string; colId: string } | null): Promise<boolean> => {
      try {
        const resultado = await sincronizarPresenca({ data: { celula } });
        setEstado(resultado.estado);
        setMeuId(resultado.voce);
        intervaloMs.current = resultado.intervaloSinalMs;
        if (resultado.recusada) minhaCelula.current = null;
        return !resultado.recusada;
      } catch {
        // Rede caiu, sessão expirou, servidor reiniciando. A presença é
        // conforto: quando ela falha, a tela segue funcionando SEM a marcação,
        // em vez de bloquear a edição de quem não fez nada de errado.
        return true;
      }
    },
    [],
  );

  // ── Descida: o canal ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ativo || typeof window === "undefined") return;

    // Assina o canal compartilhado da janela (1.4.19, ver `eventos/canal.ts`),
    // em vez de abrir um `EventSource` só seu. Continua fora do contexto de
    // autenticação, que re-renderizaria a árvore inteira a cada evento.
    const sair = assinarEventos({
      eventos: {
        [EVENTO_PRESENCA]: (ev) => {
          const lido = lerEstado(ev.data);
          if (lido) setEstado(lido);
        },
      },
      aoAbrir: () => setLigado(true),
      aoCair: () => setLigado(false),
    });

    return () => {
      sair();
      setLigado(false);
    };
  }, [ativo]);

  // ── Subida: chegada, sinal de vida e saída ─────────────────────────────────
  useEffect(() => {
    if (!ativo || typeof window === "undefined") return;

    let vivo = true;
    void subir(null);

    // Um temporizador que se reagenda, em vez de `setInterval`: assim ele
    // acompanha o `intervaloSinalMs` que o servidor mandou, sem uma cópia do
    // número aqui.
    let id: ReturnType<typeof setTimeout>;
    const bater = () => {
      id = setTimeout(async () => {
        if (!vivo) return;
        await subir(minhaCelula.current);
        bater();
      }, intervaloMs.current);
    };
    bater();

    // Fechar a aba não dispara o `return` do efeito. `sendBeacon` seria o certo
    // aqui, mas o server function não é um endpoint simples — então a saída
    // limpa é a melhor tentativa, e quem cobre o resto é o PRAZO do registro.
    const aoFechar = () => void sairDaPresenca({ data: {} }).catch(() => {});
    window.addEventListener("pagehide", aoFechar);

    return () => {
      vivo = false;
      clearTimeout(id);
      window.removeEventListener("pagehide", aoFechar);
      minhaCelula.current = null;
      void sairDaPresenca({ data: {} }).catch(() => {});
    };
  }, [ativo, subir]);

  // ── Quem sou eu ────────────────────────────────────────────────────────────
  //
  // Vem na resposta de `sincronizarPresenca` (`voce`), já na chegada. Até a
  // 1.1.14 era deduzido da própria célula, e por isso só se sabia depois de
  // entrar numa — tarde para marcar o próprio avatar na barra.

  const porChave = useMemo(() => {
    const porCelula = new Map<string, CelulaOcupada>();
    for (const celula of estado.celulas)
      porCelula.set(chaveDaCelula(celula.conexoId, celula.colId), celula);
    return porCelula;
  }, [estado.celulas]);

  const donoDaCelula = useCallback(
    (conexoId: string, colId: string): CelulaOcupada | null => {
      const celula = porChave.get(chaveDaCelula(conexoId, colId));
      // A minha própria célula não é "ocupada por outro": ela é onde eu estou.
      return celula && celula.userId !== meuId ? celula : null;
    },
    [porChave, meuId],
  );

  const entrar = useCallback(
    async (conexoId: string, colId: string) => {
      if (!ativo) return true;
      minhaCelula.current = { conexoId, colId };
      const aceita = await subir({ conexoId, colId });
      if (!aceita) minhaCelula.current = null;
      return aceita;
    },
    [ativo, subir],
  );

  const sair = useCallback(() => {
    if (!minhaCelula.current) return;
    minhaCelula.current = null;
    void subir(null);
  }, [subir]);

  const corDe = useCallback(
    (userId: string) =>
      corDaPresenca(estado.pessoas.find((pessoa) => pessoa.userId === userId)?.cor ?? 0),
    [estado.pessoas],
  );

  const celulaDe = useCallback(
    (userId: string) => estado.celulas.find((celula) => celula.userId === userId) ?? null,
    [estado.celulas],
  );

  return {
    pessoas: estado.pessoas,
    corDe,
    celulaDe,
    donoDaCelula,
    entrar,
    sair,
    meuId,
    ligado,
  };
}
