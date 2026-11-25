import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import type { Agregado, FilterValue } from "@/components/conexos/data-table";
import {
  buscarTodasAsLinhas,
  type ConsultaPagina,
  type PaginaCadastro,
} from "@/lib/cadastros/pagina";

type ConsultaDaTabela = Omit<ConsultaPagina, "totalizadores">;

/**
 * Liga uma DataTable em modo servidor a uma lista paginada de cadastro (1.1.13).
 *
 * A tabela avisa a consulta (`onServerChange`) e os totalizadores
 * (`onTotalizadasChange`); o hook pede a página e devolve o que a tabela
 * precisa. `versao` é a dependência que força reler a MESMA consulta — o store
 * a incrementa a cada gravação (excluir, ativar/inativar, salvar o formulário).
 *
 * Só a resposta do pedido MAIS RECENTE é aplicada: digitar na busca dispara um
 * pedido por pausa, e uma resposta lenta de um termo antigo não pode
 * sobrescrever a do termo atual.
 */
export function usePaginaServidor<R extends PaginaCadastro<unknown>>(
  buscar: (consulta: ConsultaPagina) => Promise<R>,
  versao: number,
) {
  const [consulta, setConsulta] = useState<ConsultaDaTabela | null>(null);
  const [totalizadores, setTotalizadores] = useState<Record<string, Agregado>>({});
  const [resultado, setResultado] = useState<R | null>(null);
  const [carregando, setCarregando] = useState(true);
  const seq = useRef(0);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    if (!consulta) return;
    const meu = ++seq.current;
    setCarregando(true);
    buscarRef
      .current({ ...consulta, totalizadores })
      .then((pagina) => {
        if (meu === seq.current) setResultado(pagina);
      })
      .catch((err) => {
        console.error("[lista] falha ao carregar a página:", err);
        if (meu === seq.current) toast.error("Não foi possível carregar a lista.");
      })
      .finally(() => {
        if (meu === seq.current) setCarregando(false);
      });
  }, [consulta, totalizadores, versao]);

  const onServerChange = useCallback(
    (novaConsulta: {
      page: number;
      pageSize: number;
      search: string;
      sort: { id: string; dir: "asc" | "desc" } | null;
      filters: Record<string, FilterValue | undefined>;
    }) => setConsulta(novaConsulta),
    [],
  );

  // A tabela avisa os totalizadores também na montagem e a cada renderização
  // em que a assinatura muda; comparar evita refazer a consulta à toa.
  const onTotalizadasChange = useCallback((novos: Record<string, Agregado>) => {
    setTotalizadores((atual) => (JSON.stringify(atual) === JSON.stringify(novos) ? atual : novos));
  }, []);

  /** Exportação (1.4.13): todas as linhas da consulta que a tela está mostrando. */
  const buscarTodas = useCallback(async (): Promise<R["rows"]> => {
    if (!consulta) return [];
    return buscarTodasAsLinhas((pedido) => buscarRef.current(pedido), consulta) as Promise<
      R["rows"]
    >;
  }, [consulta]);

  return {
    resultado,
    buscarTodas,
    /** `true` só até a PRIMEIRA página chegar — depois a tabela mostra o indicador sutil. */
    carregandoInicial: carregando && !resultado,
    carregando,
    onServerChange,
    onTotalizadasChange,
  };
}
