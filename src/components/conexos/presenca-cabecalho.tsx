import { useMemo, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  iniciais,
  nomesCurtos,
  type CelulaOcupada,
  type PessoaNaTela,
} from "@/lib/conexos/presenca-tipos";

/** Quantos avatares aparecem antes do "+N". */
const MAX_AVATARES = 3;

/**
 * Quem está com a grade de Conexos aberta — a versão DISCRETA.
 *
 * Desde a 1.1.15 aparece também com UMA pessoa só: o próprio avatar vem
 * sempre, primeiro e com um contorno da cor primária, para que a pessoa se
 * reconheça sem ler nada — e sozinha, para que o avatar não sugira companhia.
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
  meuId,
}: {
  pessoas: PessoaNaTela[];
  /** Quem sou eu entre `pessoas`; `null` enquanto o servidor não respondeu. */
  meuId: string | null;
  corDe: (userId: string) => string;
  celulaDe: (userId: string) => CelulaOcupada | null;
  rotuloDaColuna: (colId: string) => string;
}) {
  const [aberto, setAberto] = useState(false);
  const fechar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const curtos = useMemo(() => nomesCurtos(pessoas), [pessoas]);
  // Eu primeiro: a minha posição na barra não muda quando alguém chega ou sai.
  const ordenadas = useMemo(
    () =>
      [...pessoas].sort(
        (pessoaA, pessoaB) => Number(pessoaB.userId === meuId) - Number(pessoaA.userId === meuId),
      ),
    [pessoas, meuId],
  );
  const sozinho = pessoas.length === 1 && pessoas[0].userId === meuId;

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

  const visiveis = ordenadas.slice(0, MAX_AVATARES);
  const resto = pessoas.length - visiveis.length;

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-[3px] rounded-md px-1 py-[3px] transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
          aria-label={sozinho ? "Só você nesta tela" : `${pessoas.length} pessoas nesta tela`}
          onMouseEnter={entrar}
          onMouseLeave={sair}
        >
          {visiveis.map((pessoa) => (
            <span
              key={pessoa.userId}
              className={cn(
                "flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full text-[8.5px] font-bold tracking-wide text-white",
                pessoa.userId === meuId &&
                  "ring-[1.5px] ring-primary ring-offset-1 ring-offset-card",
              )}
              style={{ backgroundColor: corDe(pessoa.userId) }}
            >
              {iniciais(pessoa.nome)}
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
        onOpenAutoFocus={(evento) => evento.preventDefault()}
      >
        <div className="px-1.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          Nesta tela agora
        </div>
        {ordenadas.map((pessoa) => {
          const celula = celulaDe(pessoa.userId);
          const eu = pessoa.userId === meuId;
          return (
            <div
              key={pessoa.userId}
              className="grid grid-cols-[auto_1fr] items-center gap-x-2 rounded px-1.5 py-1"
              title={pessoa.nome}
            >
              <span
                className={cn(
                  "row-span-2 flex h-[19px] w-[19px] items-center justify-center rounded-full text-[8.5px] font-bold text-white",
                  eu && "ring-[1.5px] ring-primary ring-offset-1 ring-offset-popover",
                )}
                style={{ backgroundColor: corDe(pessoa.userId) }}
              >
                {iniciais(pessoa.nome)}
              </span>
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="truncate text-[13px] font-semibold">
                  {curtos.get(pessoa.userId)}
                </span>
                {eu && (
                  <span className="shrink-0 text-[10px] font-bold tracking-wide text-primary uppercase">
                    Você
                  </span>
                )}
              </span>
              {/* Quebra em vez de cortar: com rótulo de coluna longo, cortar
                  escondia justamente o número do conexo. */}
              <span className="text-[11.5px] leading-snug text-muted-foreground break-words">
                {celula ? (
                  <>
                    editando {rotuloDaColuna(celula.colId)} ·{" "}
                    <span className="font-mono">#{celula.conexoId}</span>
                  </>
                ) : eu && sozinho ? (
                  "Só você nesta tela"
                ) : (
                  "consultando"
                )}
              </span>
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
