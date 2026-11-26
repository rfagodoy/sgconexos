/**
 * O evento de "clique fora" de uma janela (Radix) aconteceu sobre um AVISO?
 *
 * Os avisos (Sonner) ficam fora de qualquer janela, então para o Radix clicar
 * no X de um aviso é "clicar fora" — e as janelas que fecham assim fechavam
 * junto. Quem fecha um aviso não quer fechar a janela embaixo dele.
 *
 * `data-avisos` marca o que é da pilha mas não é do Sonner (o "Fechar todas").
 */
export function eventoEmAviso(evento: { target: EventTarget | null }): boolean {
  return (
    evento.target instanceof Element &&
    !!evento.target.closest("[data-sonner-toaster], [data-avisos]")
  );
}
