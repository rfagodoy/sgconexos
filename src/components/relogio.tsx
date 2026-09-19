import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { formatarData, formatarHora } from "@/lib/data-hora";

/**
 * Relógio do cabeçalho: data e hora desta estação, batendo a cada segundo.
 *
 * É um componente-folha de propósito. O `setState` do tique re-renderiza só
 * este nó; se o estado morasse no `AppHeader`, o breadcrumb, o botão de tema e
 * o menu do usuário re-renderizariam uma vez por segundo — por cima da grade
 * de Conexos, que é o lugar errado para gastar quadro.
 *
 * Nasce VAZIO, e é de propósito também. O app é SSR: um `new Date()` avaliado
 * no render iria para o HTML com a hora do SERVIDOR, e o cliente hidrataria
 * com a hora da máquina do usuário — o React acusa mismatch e o valor pula na
 * primeira pintura. Só o efeito, que não roda no servidor, liga o relógio.
 */
export function Relogio() {
  const [agora, setAgora] = useState<Date | null>(null);

  useEffect(() => {
    setAgora(new Date());
    const id = setInterval(() => setAgora(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    // A pílula existe porque sem ela o relógio era texto derramado no vazio da
    // barra: o único elemento da metade direita, e em forma de texto entre dois
    // botões redondos. Com o fundo ele vira um elemento deliberado, e o traço
    // vertical que vem depois (no AppHeader) o agrupa com os controles.
    //
    // ⚠️ SEM `vidro` aqui. O cabeçalho já é uma superfície de vidro, e
    // `backdrop-filter` dentro de `backdrop-filter` paga duas composições por
    // quadro sem mudar um pixel — a regra 1 do bloco `.vidro` em styles.css.
    // Só a cor translúcida, a mesma família do hover do botão da sidebar.
    <div
      className="hidden items-center gap-2 rounded-lg bg-[oklch(1_0_0_/_0.10)] px-2.5 py-1 text-xs sm:flex"
      title="Data e hora desta estação de trabalho"
    >
      <Clock className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/60" />
      {/* `tabular-nums` + largura mínima: sem os dois, cada segundo muda a
          largura do texto e empurra o resto da barra. A largura mínima também
          reserva o espaço enquanto o relógio está vazio, então a hidratação
          não desloca nada. */}
      <time dateTime={agora?.toISOString()} className="min-w-[9.75rem] tabular-nums tracking-tight">
        {agora && (
          <>
            {/* A hora é o que se olha de relance; a data é contexto. A
                diferença de peso faz a leitura em vez de gritar. */}
            <span className="text-sidebar-foreground/65">{formatarData(agora)}</span>{" "}
            <span className="font-medium text-sidebar-foreground/95">{formatarHora(agora)}</span>
          </>
        )}
      </time>
    </div>
  );
}
