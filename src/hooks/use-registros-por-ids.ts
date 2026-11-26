import { useEffect, useState } from "react";

/**
 * Busca no servidor só os registros que a tela REFERENCIA (1.1.13).
 *
 * O detalhe de um produto mostra o número de uns poucos contratos e o nome de
 * umas poucas pessoas — e baixava, para isso, todos os contratos e todas as
 * pessoas. Este hook pede só os ids citados, uma vez por conjunto de ids.
 *
 * `buscar` deve ser estável (função de módulo ou `useCallback`).
 */
export function useRegistrosPorIds<T>(
  ids: readonly (string | undefined | null)[],
  buscar: (ids: string[]) => Promise<T[]>,
  chave: (t: T) => string,
): { porId: Map<string, T>; carregando: boolean } {
  const unicos = [...new Set(ids.filter((id): id is string => !!id))].sort();
  // A lista vira texto para servir de dependência: o array muda de identidade a
  // cada renderização, os ids não.
  const assinatura = unicos.join("\u0000");
  const [estado, setEstado] = useState<{ assinatura: string; porId: Map<string, T> } | null>(null);

  useEffect(() => {
    if (!assinatura) return;
    let vivo = true;
    buscar(assinatura.split("\u0000"))
      .then((rows) => {
        if (vivo)
          setEstado({
            assinatura,
            porId: new Map(rows.map((registro) => [chave(registro), registro])),
          });
      })
      .catch((err) => {
        console.error("[registros por id] falha ao carregar:", err);
        if (vivo) setEstado({ assinatura, porId: new Map() });
      });
    return () => {
      vivo = false;
    };
    // `chave` e `buscar` são estáveis por contrato; a assinatura é o que muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);

  if (!assinatura) return { porId: new Map(), carregando: false };
  // Enquanto chega o conjunto novo, continua mostrando o anterior (sem piscar).
  return {
    porId: estado?.porId ?? new Map(),
    carregando: estado?.assinatura !== assinatura,
  };
}
