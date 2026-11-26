import { useEffect } from "react";
import { Toaster as Sonner, useSonner } from "sonner";
import { toast } from "@/lib/toast";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Avisos do sistema. Três coisas além do Sonner puro (o visual está em
 * `styles.css`, bloco "Avisos"):
 *
 *   - X em todo aviso (`closeButton`), menos no de carregamento.
 *   - Faixa de tempo restante, que pausa junto com o Sonner: mouse em cima
 *     (`data-expanded`) e aba escondida (`data-aba-oculta`, abaixo).
 *   - "Fechar todas" quando há dois avisos ou mais — uma importação mostra até três.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { toasts } = useSonner();
  const fechaveis = toasts.filter((aviso) => aviso.type !== "loading").length;

  // O Sonner pausa o prazo quando a aba some; a animação CSS não. Sem isto, a
  // faixa chegaria ao fim com a aba escondida e o aviso continuaria na tela.
  useEffect(() => {
    const marcar = () =>
      document.documentElement.toggleAttribute("data-aba-oculta", document.hidden);
    marcar();
    document.addEventListener("visibilitychange", marcar);
    return () => document.removeEventListener("visibilitychange", marcar);
  }, []);

  return (
    <>
      <Sonner
        className="toaster group"
        closeButton
        // Acima da barra de paginação das grades (que fica colada ao pé da
        // tela) e com espaço embaixo para o "Fechar todas" — no canto padrão
        // os dois cobriam o "Próxima".
        offset={{ bottom: 100, right: 24 }}
        toastOptions={{
          closeButtonAriaLabel: "Fechar aviso",
          classNames: {
            toast:
              "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
            description: "group-[.toast]:text-muted-foreground",
            actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
            cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          },
        }}
        {...props}
      />
      {fechaveis >= 2 && (
        <button
          type="button"
          data-avisos
          onClick={() => toast.dismiss()}
          className="pointer-events-auto fixed right-6 bottom-[64px] z-[999999999] rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground shadow-lg transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Fechar todas
        </button>
      )}
    </>
  );
};

export { Toaster };
