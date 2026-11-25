/**
 * Leva o foco e a rolagem até o PRIMEIRO campo inválido (o mais ao topo), depois
 * que o formulário marcou os erros. Em formulários de 600–1100 linhas, marcar o
 * erro lá em cima e mostrar só um toast deixava o usuário sem saber para onde
 * olhar.
 *
 * Recebe as CHAVES de erro (o path do zod, ex.: "vendaBruta" ou
 * "financeiroVenda.vendaBruta"). Casa cada uma com um elemento por `id` — o path
 * inteiro ou o último segmento —, escolhe o que está mais acima na tela e rola
 * até ele. Degrada em silêncio: chave sem elemento correspondente é ignorada.
 */
export function focarPrimeiroErro(chaves: string[]): void {
  if (typeof document === "undefined" || chaves.length === 0) return;
  // Espera o render dos estados de erro antes de medir posições.
  requestAnimationFrame(() => {
    let alvo: HTMLElement | null = null;
    let topo = Infinity;
    for (const chave of chaves) {
      const ids = [chave, chave.split(".").pop()].filter(Boolean) as string[];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const topoDoCampo = el.getBoundingClientRect().top;
        if (topoDoCampo < topo) {
          topo = topoDoCampo;
          alvo = el;
        }
      }
    }
    if (alvo) {
      alvo.scrollIntoView({ block: "center", behavior: "smooth" });
      alvo.focus?.({ preventScroll: true });
    }
  });
}
