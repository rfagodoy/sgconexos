/**
 * Abas de trabalho (1.4.19) — a barra, os quadros e a conversa entre janelas.
 * O porquê de cada escolha está em `src/lib/abas.ts`.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { AppWindow, Plus, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTelasDoMenu } from "@/components/app-sidebar";
import {
  ABA_PRINCIPAL,
  MAX_ABAS,
  abaDaJanela,
  abrirEmNovaAba,
  ativarAba,
  atualizarAba,
  estaDentroDeAba,
  fecharAba,
  nomeDaJanela,
  registrarJanela,
  tituloDaRota,
  useAbas,
  type Aba,
} from "@/lib/abas";
import { cn } from "@/lib/utils";

// ─── Janela principal ────────────────────────────────────────────────────────

/** Ouve as abas: endereço novo (`sgc:local`) e pedido de aba (`sgc:abrir-aba`). */
export function useMensagensDasAbas(): void {
  useEffect(() => {
    const aoReceber = (evento: MessageEvent) => {
      if (evento.origin !== location.origin) return;
      const mensagem = evento.data as { tipo?: string; href?: unknown; titulo?: unknown } | null;
      if (!mensagem || typeof mensagem.href !== "string") return;
      const id = abaDaJanela(evento.source);
      if (!id) return; // só os quadros desta janela falam com ela
      if (mensagem.tipo === "sgc:local") atualizarAba(id, mensagem.href);
      else if (mensagem.tipo === "sgc:abrir-aba")
        abrirEmNovaAba(
          mensagem.href,
          typeof mensagem.titulo === "string" ? mensagem.titulo : undefined,
        );
    };
    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, []);
}

/**
 * A faixa das abas, entre o cabeçalho e a tela. Só aparece quando há alguma
 * aba além da principal: sem abas, a tela não perde altura nenhuma.
 */
export function BarraDeAbas() {
  const { abas, ativa } = useAbas();
  const caminho = useRouterState({ select: (estado) => estado.location.pathname });
  const enderecoDaPrincipal = useRouterState({ select: (estado) => estado.location.href });
  const telas = useTelasDoMenu();
  if (!abas.length) return null;

  const hrefAtivo =
    ativa === ABA_PRINCIPAL
      ? enderecoDaPrincipal
      : (abas.find((aba) => aba.id === ativa)?.href ?? enderecoDaPrincipal);

  const todas: Array<Pick<Aba, "id" | "titulo">> = [
    { id: ABA_PRINCIPAL, titulo: tituloDaRota(caminho) },
    ...abas,
  ];

  return (
    <div
      role="tablist"
      aria-label="Telas abertas"
      className="mx-1.5 mb-1.5 flex h-8 shrink-0 items-center gap-1 overflow-x-auto rounded-xl bg-[var(--vidro-topo)] px-1 text-sidebar-foreground vidro"
    >
      {todas.map((aba) => {
        const ehAtiva = aba.id === ativa;
        const principal = aba.id === ABA_PRINCIPAL;
        return (
          <div
            key={aba.id}
            className={cn(
              "group/aba flex h-6 max-w-56 shrink-0 items-center rounded-lg text-[12.5px] transition-colors",
              ehAtiva
                ? "bg-background text-foreground shadow-sm"
                : "text-sidebar-foreground/75 hover:bg-[oklch(1_0_0_/_0.12)] hover:text-sidebar-foreground",
            )}
            // Botão do meio fecha, como no navegador.
            onMouseDown={(evento) => {
              if (evento.button === 1) evento.preventDefault();
            }}
            onAuxClick={(evento) => {
              if (evento.button === 1 && !principal) fecharAba(aba.id);
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={ehAtiva}
              title={principal ? `${aba.titulo} (aba principal)` : aba.titulo}
              onClick={() => ativarAba(aba.id)}
              className={cn(
                "flex h-full min-w-0 items-center gap-1.5 truncate pl-2.5",
                principal ? "pr-2.5" : "pr-1",
                ehAtiva && "font-semibold",
              )}
            >
              {principal && (
                <span
                  aria-hidden
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    ehAtiva ? "bg-primary" : "bg-sidebar-foreground/60",
                  )}
                />
              )}
              <span className="truncate">{aba.titulo}</span>
            </button>
            {!principal && (
              <button
                type="button"
                aria-label={`Fechar a aba ${aba.titulo}`}
                title="Fechar (botão do meio do mouse)"
                onClick={() => fecharAba(aba.id)}
                className={cn(
                  "mr-1 flex size-4 shrink-0 items-center justify-center rounded",
                  ehAtiva
                    ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                    : "text-sidebar-foreground/60 hover:bg-[oklch(1_0_0_/_0.18)] hover:text-sidebar-foreground",
                )}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        );
      })}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Abrir outra tela numa nova aba"
            title="Abrir outra tela numa nova aba"
            disabled={abas.length >= MAX_ABAS}
            className="flex size-6 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/75 hover:bg-[oklch(1_0_0_/_0.12)] hover:text-sidebar-foreground disabled:opacity-40"
          >
            <Plus className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[70vh] w-64 overflow-y-auto">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            Abrir numa nova aba
          </DropdownMenuLabel>
          {telas.map((tela) => (
            <DropdownMenuItem key={tela.url} onSelect={() => abrirEmNovaAba(tela.url)}>
              <tela.icon className="mr-2 h-3.5 w-3.5" />
              {tela.title}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex-1" />
      <button
        type="button"
        title="Abrir a tela desta aba numa janela do navegador"
        aria-label="Abrir a tela desta aba numa janela do navegador"
        onClick={() => window.open(hrefAtivo, "_blank", "noopener")}
        className="flex h-6 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] text-sidebar-foreground/75 hover:bg-[oklch(1_0_0_/_0.12)] hover:text-sidebar-foreground"
      >
        <AppWindow className="size-3.5" />
        <span className="hidden lg:inline">Janela do navegador</span>
      </button>
    </div>
  );
}

/**
 * Os quadros das abas, por cima da tela principal. Todos ficam carregados; só
 * o da aba ativa aparece. Escondidos com `visibility`, não `display: none`:
 * assim cada tela guarda o seu tamanho e a grade não se remede ao voltar.
 */
export function QuadrosDasAbas() {
  const { abas, ativa } = useAbas();
  if (!abas.length) return null;
  return (
    <>
      {abas.map((aba) => (
        <QuadroDaAba key={aba.id} aba={aba} ativa={aba.id === ativa} />
      ))}
    </>
  );
}

function QuadroDaAba({ aba, ativa }: { aba: Aba; ativa: boolean }) {
  // O endereço do quadro é o de quando ele nasceu. Depois quem navega é a
  // própria aba: trocar o `src` recarregaria a tela e perderia o que há nela.
  const [src] = useState(aba.href);
  const ref = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    registrarJanela(aba.id, ref.current?.contentWindow ?? null);
    return () => registrarJanela(aba.id, null);
  }, [aba.id]);

  // Ao mostrar a aba, o teclado vai para ela (as setas da grade, o Ctrl+F…).
  useEffect(() => {
    if (ativa) ref.current?.contentWindow?.focus();
  }, [ativa]);

  return (
    <iframe
      ref={ref}
      name={nomeDaJanela(aba.id)}
      src={src}
      title={aba.titulo}
      aria-hidden={!ativa}
      tabIndex={ativa ? 0 : -1}
      className={cn(
        "absolute inset-0 h-full w-full border-0 bg-transparent",
        !ativa && "pointer-events-none invisible",
      )}
    />
  );
}

// ─── Dentro de uma aba ───────────────────────────────────────────────────────

/**
 * Dentro de uma aba: avisa a janela principal a cada troca de tela (para o
 * título e para o F5 reabrir no mesmo lugar) e obedece ao `sgc:navegar` do
 * menu lateral.
 */
export function PonteDaAba() {
  const router = useRouter();
  const href = useRouterState({ select: (estado) => estado.location.href });

  useEffect(() => {
    if (!estaDentroDeAba()) return;
    window.parent.postMessage({ tipo: "sgc:local", href }, location.origin);
  }, [href]);

  useEffect(() => {
    if (!estaDentroDeAba()) return;
    const aoReceber = (evento: MessageEvent) => {
      if (evento.origin !== location.origin || evento.source !== window.parent) return;
      const mensagem = evento.data as { tipo?: string; href?: unknown } | null;
      if (mensagem?.tipo !== "sgc:navegar" || typeof mensagem.href !== "string") return;
      if (!mensagem.href.startsWith("/") || mensagem.href.startsWith("//")) return;
      router.history.push(mensagem.href);
    };
    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, [router]);

  return null;
}
