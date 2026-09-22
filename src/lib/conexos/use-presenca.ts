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
import { CAMINHO_EVENTOS, EVENTO_PRESENCA } from "@/lib/eventos/protocolo";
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
    const v = JSON.parse(cru) as unknown;
    if (!v || typeof v !== "object") return null;
    const o = v as Partial<EstadoPresenca>;
    if (!Array.isArray(o.celulas) || !Array.isArray(o.pessoas)) return null;
    // `cor` fora do formato vira 0 em vez de derrubar o evento: é enfeite.
    const pessoas = o.pessoas.map((p) => ({
      ...p,
      cor: Number.isInteger(p?.cor) ? p.cor : 0,
    }));
    return { celulas: o.celulas, pessoas };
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
        const r = await sincronizarPresenca({ data: { celula } });
        setEstado(r.estado);
        intervaloMs.current = r.intervaloSinalMs;
        if (r.recusada) minhaCelula.current = null;
        return !r.recusada;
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

    // Um `EventSource` próprio, separado do que `auth.tsx` abre para as
    // permissões. O hub guarda um conjunto de conexões por usuário ("uma por
    // aba"), então duas na mesma aba são suportadas — e assim a presença não
    // precisa atravessar o contexto de autenticação, que não tem nada a ver
    // com ela e re-renderizaria a árvore inteira a cada evento.
    const fonte = new EventSource(CAMINHO_EVENTOS);
    fonte.addEventListener("open", () => setLigado(true));
    fonte.addEventListener(EVENTO_PRESENCA, (ev) => {
      const lido = lerEstado((ev as MessageEvent<string>).data);
      if (lido) setEstado(lido);
    });
    fonte.addEventListener("error", () => setLigado(false));

    return () => {
      fonte.close();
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
  // Sai da PRÓPRIA presença: o servidor me inclui em `pessoas`, e a minha
  // célula é a única cujo `userId` bate com um id que eu também tenho. Em vez
  // de pedir a identidade por outro caminho, deduzo do que já chega — menos
  // uma chamada e menos uma fonte da verdade.
  useEffect(() => {
    if (meuId) return;
    const minha = estado.celulas.find(
      (c) =>
        minhaCelula.current &&
        c.conexoId === minhaCelula.current.conexoId &&
        c.colId === minhaCelula.current.colId,
    );
    if (minha) setMeuId(minha.userId);
  }, [estado, meuId]);

  const porChave = useMemo(() => {
    const m = new Map<string, CelulaOcupada>();
    for (const c of estado.celulas) m.set(chaveDaCelula(c.conexoId, c.colId), c);
    return m;
  }, [estado.celulas]);

  const donoDaCelula = useCallback(
    (conexoId: string, colId: string): CelulaOcupada | null => {
      const c = porChave.get(chaveDaCelula(conexoId, colId));
      // A minha própria célula não é "ocupada por outro": ela é onde eu estou.
      return c && c.userId !== meuId ? c : null;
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
    (userId: string) => corDaPresenca(estado.pessoas.find((p) => p.userId === userId)?.cor ?? 0),
    [estado.pessoas],
  );

  const celulaDe = useCallback(
    (userId: string) => estado.celulas.find((c) => c.userId === userId) ?? null,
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
