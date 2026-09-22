import { useMemo, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  iniciais,
  nomesCurtos,
  type CelulaOcupada,
  type PessoaNaTela,
} from "@/lib/conexos/presenca-tipos";

/** Quantos avatares aparecem antes do "+N". */
const MAX_AVATARES = 3;

/**
 * Quem mais está com a grade de Conexos aberta — a versão DISCRETA.
 *
 * Avatares pequenos LADO A LADO (antes eram sobrepostos e as iniciais se
 * cobriam), no máximo três e um "+N". Os nomes aparecem só quando se pergunta:
 * passar o mouse, ou clicar, abre a lista com o nome curto desambiguado e o que
 * cada um está editando. A presença marca quem está na tela sem disputar
 * atenção com os dados.
 *
 * As cores são as mesmas das bordas das células, e é isso que liga uma coisa à
 * outra sem legenda.
 */
export function PresencaCabecalho({
  pessoas,
  corDe,
  celulaDe,
  rotuloDaColuna,
}: {
  pessoas: PessoaNaTela[];
  corDe: (userId: string) => string;
  celulaDe: (userId: string) => CelulaOcupada | null;
  rotuloDaColuna: (colId: string) => string;
}) {
  const [aberto, setAberto] = useState(false);
  const fechar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const curtos = useMemo(() => nomesCurtos(pessoas), [pessoas]);

  // Abre ao passar o mouse e fecha com um respiro, para dar tempo de o cursor
  // atravessar do botão até a lista sem ela sumir no caminho.
  const entrar = () => {
    if (fechar.current) clearTimeout(fechar.current);
    setAberto(true);
  };
  const sair = () => {
    if (fechar.current) clearTimeout(fechar.current);
    fechar.current = setTimeout(() => setAberto(false), 150);
  };

  const visiveis = pessoas.slice(0, MAX_AVATARES);
  const resto = pessoas.length - visiveis.length;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-[3px] rounded-md px-1 py-[3px] transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={`${pessoas.length} pessoas nesta tela`}
          onMouseEnter={entrar}
          onMouseLeave={sair}
        >
          {visiveis.map((p) => (
            <span
              key={p.userId}
              className="flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full text-[8.5px] font-bold tracking-wide text-white"
              style={{ backgroundColor: corDe(p.userId) }}
            >
              {iniciais(p.nome)}
            </span>
          ))}
          {resto > 0 && (
            <span className="pl-0.5 text-[11px] font-semibold text-muted-foreground">+{resto}</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-72 p-1.5"
        onMouseEnter={entrar}
        onMouseLeave={sair}
        // Abrir pelo mouse não pode roubar o foco do que a pessoa está digitando.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="px-1.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          Nesta tela agora
        </div>
        {pessoas.map((p) => {
          const celula = celulaDe(p.userId);
          return (
            <div
              key={p.userId}
              className="grid grid-cols-[auto_1fr] items-center gap-x-2 rounded px-1.5 py-1"
              title={p.nome}
            >
              <span
                className="row-span-2 flex h-[19px] w-[19px] items-center justify-center rounded-full text-[8.5px] font-bold text-white"
                style={{ backgroundColor: corDe(p.userId) }}
              >
                {iniciais(p.nome)}
              </span>
              <span className="truncate text-[13px] font-semibold">{curtos.get(p.userId)}</span>
              {/* Quebra em vez de cortar: com rótulo de coluna longo, cortar
                  escondia justamente o número do conexo. */}
              <span className="text-[11.5px] leading-snug text-muted-foreground break-words">
                {celula ? (
                  <>
                    editando {rotuloDaColuna(celula.colId)} ·{" "}
                    <span className="font-mono">#{celula.conexoId}</span>
                  </>
                ) : (
                  "só olhando"
                )}
              </span>
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
