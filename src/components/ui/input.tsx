import * as React from "react";

import { cn } from "@/lib/utils";
import { dataIsoParaBr, lerDataFlexivel } from "@/lib/data-hora";

/**
 * Escreve num input CONTROLADO por fora do React.
 *
 * Atribuir `el.value` direto não adianta: o React guarda o último valor num
 * rastreador interno, vê que "não mudou" e não dispara `onChange` — a tela
 * voltaria ao valor antigo no próximo render. Usar o setter do protótipo
 * atualiza esse rastreador, e o evento `input` acorda o `onChange` do React.
 */
function escreverValor(el: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, valor);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onPaste, onCopy, ...props }, ref) => {
    const interno = React.useRef<HTMLInputElement | null>(null);
    const guardarRef = React.useCallback(
      (el: HTMLInputElement | null) => {
        interno.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = el;
      },
      [ref],
    );

    /**
     * ─── Colar em campo de data ───────────────────────────────────────────
     *
     * O `<input type="date">` do Chrome não aceita Ctrl+V: ele é um controle
     * de três casas (dia/mês/ano), não uma caixa de texto, e a colagem é
     * ignorada sem aviso nenhum. Foi o que barrou copiar o início da vigência
     * para o término, no cadastro de contrato.
     *
     * O que salva é que o EVENTO `paste` chega normalmente, com o texto — só a
     * ação padrão é que não existe. Então lemos o texto, entendemos o formato
     * e escrevemos o valor nós mesmos.
     *
     * Fica aqui, no `Input` compartilhado, de propósito: é o componente que
     * todos os campos de data do sistema usam, inclusive o editor de célula e
     * os filtros da grade de Conexos. Campo de data novo nasce funcionando.
     */
    const aplicarColagem = (texto: string, el: HTMLInputElement): boolean => {
      const data = lerDataFlexivel(texto);
      if (!data) return false; // não parece data: não mexe no que já está lá
      escreverValor(el, data);
      return true;
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      onPaste?.(e);
      if (e.defaultPrevented || type !== "date") return;
      if (aplicarColagem(e.clipboardData.getData("text"), e.currentTarget)) e.preventDefault();
    };

    /**
     * ─── Copiar de campo de data ──────────────────────────────────────────
     *
     * O Ctrl+C também não funciona sozinho, e por outro motivo: não há texto
     * selecionado para copiar. Medido no Chrome 153:
     *
     *   Ctrl+C          → o evento `copy` dispara no campo, mas a seleção está
     *                     vazia e a área de transferência recebe "".
     *   Ctrl+A, Ctrl+C  → o Ctrl+A seleciona a PÁGINA INTEIRA, e o Ctrl+C copia
     *                     "Início OPERACIONAL Cadastros Contratos…". Pior que
     *                     copiar nada: troca a área de transferência por lixo.
     *
     * Como o evento `copy` chega, escrevemos nós o conteúdo — no formato que a
     * pessoa vê na tela, "15/01/2026", que é também o que `lerDataFlexivel`
     * sabe ler de volta.
     *
     * ⚠️ Via `clipboardData.setData`, e NÃO `navigator.clipboard.writeText`.
     * A API assíncrona só existe em contexto seguro; a instalação direta no
     * cliente roda em HTTP simples na rede interna, onde `navigator.clipboard`
     * é `undefined` e o copiar voltaria a não funcionar — sem nada na tela
     * denunciando.
     */
    const copiarData = (el: HTMLInputElement, area: DataTransfer | null): boolean => {
      const texto = dataIsoParaBr(el.value);
      if (!texto || !area) return false; // campo vazio: não há o que copiar
      area.setData("text/plain", texto);
      return true;
    };

    const handleCopy = (e: React.ClipboardEvent<HTMLInputElement>) => {
      onCopy?.(e);
      if (e.defaultPrevented || type !== "date") return;
      if (copiarData(e.currentTarget, e.clipboardData)) e.preventDefault();
    };

    /**
     * Rede de segurança para o Ctrl+C e o Ctrl+V que erram o alvo.
     *
     * Ctrl+A num campo de data não seleciona o campo — seleciona o DOCUMENTO.
     * A partir daí o evento seguinte é entregue ao que ficou selecionado (um
     * <div> da página, uma imagem da grade), não ao campo, e os handlers acima
     * nunca rodam. E "Ctrl+A, Ctrl+C" / "Ctrl+A, Ctrl+V" é gesto automático de
     * quem vai copiar ou substituir um valor.
     *
     * Impedir o Ctrl+A resolveria só metade: sem seleção nenhuma o Ctrl+C não
     * copia nada, e foi assim que eu quebrei o copiar tentando arrumar o colar.
     * Então o Ctrl+A continua livre e o evento perdido é recolhido aqui — o
     * campo segue sendo o `activeElement` mesmo quando o evento vai para outro
     * lugar, e é isso que nos deixa reconhecê-lo.
     */
    React.useEffect(() => {
      if (type !== "date") return;
      const meu = (ev: Event) => {
        const el = interno.current;
        return el && document.activeElement === el && ev.target !== el ? el : null;
      };
      const aoColar = (ev: ClipboardEvent) => {
        const el = meu(ev);
        if (el && aplicarColagem(ev.clipboardData?.getData("text") ?? "", el)) ev.preventDefault();
      };
      const aoCopiar = (ev: ClipboardEvent) => {
        const el = meu(ev);
        if (el && copiarData(el, ev.clipboardData)) ev.preventDefault();
      };
      document.addEventListener("paste", aoColar, true);
      document.addEventListener("copy", aoCopiar, true);
      return () => {
        document.removeEventListener("paste", aoColar, true);
        document.removeEventListener("copy", aoCopiar, true);
      };
      // `aplicarColagem` e `copiarData` são recriadas a cada render e não guardam
      // estado; prendê-las na dependência só trocaria os listeners à toa.
    }, [type]);

    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-full border border-[var(--vidro-borda)] bg-[var(--vidro-controle)] px-3.5 py-1 text-base shadow-[inset_0_1px_0_var(--vidro-spec)] transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={guardarRef}
        onPaste={handlePaste}
        onCopy={handleCopy}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
