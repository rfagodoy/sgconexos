/**
 * Preferência de usuário persistida NO BANCO, com migração do que já estava no
 * navegador.
 *
 * Várias telas guardavam preferência do usuário (visões salvas, colunas
 * visíveis, ordem, fixação) direto em `window.localStorage`. Isso parece
 * funcionar até o usuário trocar de origem de acesso: `localStorage` é isolado
 * por ORIGEM, e o mesmo sistema aberto por `localhost`, pelo IP da máquina ou
 * pelo nome de rede são três armazenamentos diferentes. A visão salva num
 * simplesmente não existe no outro — e o sintoma aparece como "sumiu depois que
 * reiniciamos o sistema". Também some ao limpar cache, trocar de navegador,
 * de perfil, de máquina, ou em janela anônima.
 *
 * Aqui o valor vive em `user_preferences` (banco), com o `localStorage` do store
 * servindo só de cache para a primeira pintura. Segue o usuário para onde ele
 * for.
 *
 * A chave antiga é lida UMA vez e promovida para o banco (ver
 * `migrarDoLocalStorage`), então quem já tinha visões salvas não as perde.
 *
 * NÃO usar para o que é legitimamente do dispositivo: sessão (`auth.tsx`) e
 * tema (`theme.tsx`, que ainda precisa de leitura síncrona no `<head>` para não
 * piscar) continuam no `localStorage`, e é o certo.
 */
import { useCallback, useEffect } from "react";
import { usePreference, setPreference, getPreference, usePreferencesReady } from "./store";

/** Chaves já promovidas nesta sessão — evita repetir a migração a cada render. */
const jaMigradas = new Set<string>();

/**
 * Promove o valor que estava no `localStorage` para o banco, uma única vez.
 * Só age quando o banco AINDA não tem valor para a chave — o banco é a fonte da
 * verdade, e um valor antigo do navegador nunca sobrescreve o que já está lá.
 */
function migrarDoLocalStorage<T>(chave: string, valorNoBanco: T | undefined): T | undefined {
  if (typeof window === "undefined") return undefined;
  if (valorNoBanco !== undefined || jaMigradas.has(chave)) return undefined;
  jaMigradas.add(chave);
  try {
    const cru = window.localStorage.getItem(chave);
    if (!cru) return undefined;
    const valor = JSON.parse(cru) as T;
    void setPreference(chave, valor);
    // A chave antiga sai: deixá-la faria uma segunda máquina "ressuscitar" o
    // valor local por cima do que veio do banco.
    window.localStorage.removeItem(chave);
    return valor;
  } catch {
    return undefined;
  }
}

/**
 * Igual a `useState`, mas o valor mora no banco, por usuário.
 *
 * Enquanto as preferências carregam, devolve `padrao` (ou o que foi migrado do
 * navegador). A primeira pintura é instantânea nas visitas seguintes porque o
 * store semeia o cache pelo `localStorage` antes de consultar o banco.
 */
export function usePreferenciaPersistida<T>(
  chave: string,
  padrao: T,
): [T, (valor: T | ((anterior: T) => T)) => void] {
  const doBanco = usePreference<T>(chave);
  const pronto = usePreferencesReady();

  // A migração roda em efeito (não no render) porque escreve — em `localStorage`
  // e no banco — e efeito colateral em render quebra o modo estrito do React.
  useEffect(() => {
    if (!pronto) return;
    migrarDoLocalStorage<T>(chave, doBanco);
  }, [chave, pronto, doBanco]);

  const definir = useCallback(
    (valor: T | ((anterior: T) => T)) => {
      // O anterior sai do cache VIVO do store, não da closure: dois `definir`
      // no mesmo tick (marcar duas colunas em sequência, por exemplo) leriam o
      // mesmo valor obsoleto e a segunda escrita perderia a primeira.
      const anterior = getPreference<T>(chave) ?? padrao;
      const proximo = typeof valor === "function" ? (valor as (a: T) => T)(anterior) : valor;
      void setPreference(chave, proximo);
    },
    [chave, padrao],
  );

  return [doBanco ?? padrao, definir];
}
