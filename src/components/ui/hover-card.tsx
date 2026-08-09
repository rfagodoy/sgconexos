import * as React from "react";
import * as HoverCardPrimitive from "@radix-ui/react-hover-card";

import { cn } from "@/lib/utils";

const HoverCard = HoverCardPrimitive.Root;

const HoverCardTrigger = HoverCardPrimitive.Trigger;

const HoverCardContent = React.forwardRef<
  React.ElementRef<typeof HoverCardPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof HoverCardPrimitive.Content>
>(({ className, align = "center", sideOffset = 4, ...props }, ref) => (
  // PORTAL é obrigatório aqui, não é detalhe de estilo: sem ele o conteúdo
  // renderiza no lugar em que o gatilho está e HERDA o contexto de layout dele.
  // O primeiro uso ficou dentro do cabeçalho da grade, num `<span>` com
  // `truncate` (= `white-space: nowrap`): o texto não quebrava linha e vazava
  // para fora do cartão, cortado pela borda da tela. O portal também evita que
  // um contêiner com `overflow: hidden` recorte o cartão.
  <HoverCardPrimitive.Portal>
    <HoverCardPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        // `whitespace-normal` reancora a quebra de linha mesmo que o gatilho
        // esteja num contexto `nowrap`; `break-words` segura palavra longa
        // (nome técnico de coluna, fórmula sem espaço) dentro da largura.
        "z-50 w-64 whitespace-normal break-words rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-(--radix-hover-card-content-transform-origin)",
        className,
      )}
      {...props}
    />
  </HoverCardPrimitive.Portal>
));
HoverCardContent.displayName = HoverCardPrimitive.Content.displayName;

export { HoverCard, HoverCardTrigger, HoverCardContent };
