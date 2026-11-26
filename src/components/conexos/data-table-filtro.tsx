/**
 * Grade de Conexos — o filtro de coluna: editor de condição, prévia e lista de
 * valores (1.4.25).
 *
 * Saiu de `data-table.tsx`. O código é o mesmo, movido sem alteração.
 */
import { toast } from "@/lib/toast";
import { selecaoComValoresNaoVistos, type SelecaoDeValores } from "./selecao-valores";
import { useEffect, useRef, useState } from "react";
import {
  Filter,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Loader2,
  Search,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import {
  type Agregado,
  AGREGADOS,
  agregadosDe,
  type ColumnDef,
  type ColumnType,
  type DateOp,
  type FilterExpression,
  type FilterValue,
  type NumberOp,
  type SortDir,
  type TextOp,
} from "./data-table-tipos";
import { ehNumerica } from "./data-table-formatacao";
import {
  defaultExpression,
  rotuloDaChave,
  tamanhoDoFiltro,
  toCompound,
} from "./data-table-filtro-logica";

export function ExpressionEditor({
  type,
  expr,
  onChange,
  enumOptions,
}: {
  type: ColumnType;
  expr: FilterExpression;
  onChange: (e: FilterExpression) => void;
  enumOptions?: string[];
}) {
  if (expr.kind === "enum") {
    return (
      <div className="max-h-40 space-y-1 overflow-auto rounded border p-1.5">
        {(enumOptions ?? []).map((opt) => (
          <label key={opt} className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={expr.selected.includes(opt)}
              onCheckedChange={(marcado) => {
                const next = marcado
                  ? [...expr.selected, opt]
                  : expr.selected.filter((selecionada) => selecionada !== opt);
                onChange({ kind: "enum", selected: next });
              }}
            />
            <span className="truncate">{opt || "(vazio)"}</span>
          </label>
        ))}
        {(enumOptions ?? []).length === 0 && (
          <span className="text-xs text-muted-foreground">Sem opções</span>
        )}
      </div>
    );
  }

  if (expr.kind === "text") {
    return (
      <div className="space-y-2">
        <select
          className="h-8 w-full rounded border bg-background px-2 text-xs"
          value={expr.op}
          onChange={(evento) => onChange({ ...expr, op: evento.target.value as TextOp })}
        >
          <option value="contains">Contém</option>
          <option value="notContains">Não contém</option>
          <option value="equals">Igual a</option>
          <option value="notEquals">Diferente de</option>
          <option value="starts">Começa com</option>
          <option value="notStarts">Não começa com</option>
          <option value="ends">Termina com</option>
          <option value="notEnds">Não termina com</option>
          <option value="empty">Vazio</option>
        </select>
        {expr.op !== "empty" && (
          <Input
            value={expr.value}
            onChange={(evento) => onChange({ ...expr, value: evento.target.value })}
            className="h-8 text-xs"
          />
        )}
      </div>
    );
  }

  if (expr.kind === "number") {
    return (
      <div className="space-y-2">
        <select
          className="h-8 w-full rounded border bg-background px-2 text-xs"
          value={expr.op}
          onChange={(evento) => onChange({ ...expr, op: evento.target.value as NumberOp })}
        >
          <option value="eq">Igual a (=)</option>
          <option value="neq">Diferente de (≠)</option>
          <option value="gt">Maior que (&gt;)</option>
          <option value="gte">Maior ou igual (≥)</option>
          <option value="lt">Menor que (&lt;)</option>
          <option value="lte">Menor ou igual (≤)</option>
          <option value="between">Entre</option>
          <option value="empty">Vazio</option>
        </select>
        {expr.op !== "empty" && (
          <Input
            type="number"
            value={expr.a}
            onChange={(evento) => onChange({ ...expr, a: evento.target.value })}
            className="h-8 text-xs"
          />
        )}
        {expr.op === "between" && (
          <Input
            type="number"
            value={expr.b}
            onChange={(evento) => onChange({ ...expr, b: evento.target.value })}
            className="h-8 text-xs"
          />
        )}
      </div>
    );
  }

  // A lista de valores tem editor próprio (`ListaDeValores`), fora daqui.
  if (expr.kind === "valores") return null;

  return (
    <div className="space-y-2">
      <select
        className="h-8 w-full rounded border bg-background px-2 text-xs"
        value={expr.op}
        onChange={(evento) => onChange({ ...expr, op: evento.target.value as DateOp })}
      >
        <option value="eq">Igual</option>
        <option value="neq">Diferente</option>
        <option value="before">Antes de (&lt;)</option>
        <option value="beforeEq">Antes ou igual (≤)</option>
        <option value="after">Depois de (&gt;)</option>
        <option value="afterEq">Depois ou igual (≥)</option>
        <option value="between">Entre</option>
        <option value="empty">Vazio</option>
      </select>
      {expr.op !== "empty" && (
        <Input
          type="date"
          value={expr.a}
          onChange={(evento) => onChange({ ...expr, a: evento.target.value })}
          className="h-8 text-xs"
        />
      )}
      {expr.op === "between" && (
        <Input
          type="date"
          value={expr.b}
          onChange={(evento) => onChange({ ...expr, b: evento.target.value })}
          className="h-8 text-xs"
        />
      )}
    </div>
  );
}

/** Um valor da lista do filtro, com quantas linhas o têm. `v: null` = vazias. */
export interface ValorDeColuna {
  v: string | null;
  n: number;
}

/**
 * Busca os valores distintos de uma coluna (para a lista do filtro). No modo
 * servidor quem responde é o backend; nas demais grades a tabela conta sobre o
 * que tem em mãos.
 */
export type CarregarValores = (
  colId: string,
  busca: string,
  /** Expressões ainda não aplicadas, para a prévia de "Filtros de texto" (1.1.8). */
  previa?: FilterValue,
  /** Quantos valores a lista já tem — a resposta é a página seguinte (1.4.7). */
  offset?: number,
) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;

/**
 * Prévia de "Filtros de texto" (1.1.8): enquanto se digita, os valores da
 * coluna que atendem às expressões, com quantas linhas cada um tem. A grade só
 * muda no Aplicar — a mesma regra da pesquisa da lista de valores (1.1.7), e o
 * que evita refazer a grade inteira a cada tecla.
 *
 * A consulta sai 0,3 s depois da última mudança e usa a MESMA tradução de
 * filtro que o Aplicar (`buildWhere` no servidor).
 */
export function PreviaDoFiltro({
  draft,
  carregar,
}: {
  draft: { logic: "AND" | "OR"; exprs: FilterExpression[] };
  carregar: (
    busca: string,
    previa?: FilterValue,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;
}) {
  // Só as expressões que já dizem algo: "Vazio" vale sozinho; as outras
  // precisam de texto.
  const validas = draft.exprs.filter(
    (expressao) =>
      expressao.kind === "text" && (expressao.op === "empty" || expressao.value.trim() !== ""),
  );
  const previa: FilterValue | undefined = !validas.length
    ? undefined
    : validas.length === 1
      ? validas[0]
      : { kind: "compound", logic: draft.logic, exprs: validas };
  const chave = previa ? JSON.stringify(previa) : "";
  const [estado, setEstado] = useState<
    | { tipo: "carregando" }
    | { tipo: "erro" }
    | {
        tipo: "ok";
        itens: ValorDeColuna[];
        truncado: boolean;
        linhas: number;
        /** Sem expressão: é a lista COMPLETA da coluna (1.1.11). */
        completa: boolean;
      }
  >({ tipo: "carregando" });

  useEffect(() => {
    let vivo = true;
    setEstado({ tipo: "carregando" });
    // Sem nada digitado, a prévia mostra a coluna inteira na hora (1.1.11) —
    // antes mostrava "Digite para ver…" e a pessoa não sabia o que havia ali.
    // Com expressão, espera a digitação assentar.
    const espera = setTimeout(
      () => {
        carregar("", previa)
          .then((resposta) => {
            if (!vivo) return;
            setEstado({
              tipo: "ok",
              itens: resposta.itens,
              truncado: resposta.truncado,
              linhas: resposta.linhas ?? resposta.itens.reduce((total, i) => total + i.n, 0),
              completa: !previa,
            });
          })
          .catch(() => {
            if (vivo) setEstado({ tipo: "erro" });
          });
      },
      previa ? 300 : 0,
    );
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
    // `chave` resume `previa`; o objeto muda a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  // O trecho digitado em "Contém", para destacar na lista.
  const destaque = validas.find(
    (expressao) => expressao.kind === "text" && expressao.op === "contains",
  );
  const termo = destaque && destaque.kind === "text" ? destaque.value.trim() : "";
  const marcar = (texto: string) => {
    if (!termo) return texto;
    const i = texto.toLowerCase().indexOf(termo.toLowerCase());
    if (i < 0) return texto;
    return (
      <>
        {texto.slice(0, i)}
        <mark className="rounded-sm bg-yellow-200 px-px text-foreground dark:bg-yellow-500/40">
          {texto.slice(i, i + termo.length)}
        </mark>
        {texto.slice(i + termo.length)}
      </>
    );
  };

  return (
    <div
      className="rounded border border-dashed border-primary/50 bg-primary/5 px-2 py-1.5 text-xs"
      data-previa-filtro
      aria-live="polite"
    >
      {estado.tipo === "carregando" && (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" /> Procurando…
        </span>
      )}
      {estado.tipo === "erro" && (
        <span className="text-destructive">Não foi possível montar a prévia.</span>
      )}
      {estado.tipo === "ok" && (
        <>
          <div className="mb-1 font-semibold text-primary" data-previa-resumo>
            {estado.itens.length === 0
              ? estado.completa
                ? "A coluna não tem valores"
                : "Nenhuma linha atende"
              : estado.completa
                ? `${estado.truncado ? "Os primeiros" : "Todos os"} ${estado.itens.length.toLocaleString("pt-BR")} ${
                    estado.itens.length === 1 ? "valor" : "valores"
                  } · digite para estreitar`
                : `${estado.truncado ? "Mais de " : ""}${estado.itens.length.toLocaleString("pt-BR")} ${
                    estado.itens.length === 1 ? "valor" : "valores"
                  } · ${estado.linhas.toLocaleString("pt-BR")} ${
                    estado.linhas === 1 ? "linha atende" : "linhas atendem"
                  }`}
          </div>
          {estado.itens.length > 0 && (
            <ul className="max-h-36 space-y-0.5 overflow-y-auto">
              {estado.itens.map((i) => (
                <li key={i.v ?? "(vazias)"} className="flex justify-between gap-2">
                  <span className="truncate">{i.v === null ? "(Vazias)" : marcar(i.v)}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {i.n.toLocaleString("pt-BR")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Lista de valores para marcar — o filtro do Excel (1.1.7).
 *
 * A pesquisa filtra a LISTA, não a grade: a grade só muda no "Aplicar". Foi a
 * escolha do cliente, e é também o que evita uma consulta sobre 200 mil linhas
 * a cada tecla.
 *
 * Marcar é sobre o que está NA LISTA: com pesquisa, "Selecionar tudo" marca os
 * resultados dela, e aplicar filtra por eles — de novo como o Excel.
 */
export function ListaDeValores({
  type,
  carregar,
  inicial,
  onMudou,
}: {
  type: ColumnType;
  carregar: (
    busca: string,
    previa?: undefined,
    offset?: number,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean }>;
  /** O filtro de valores já aplicado, ou `null` (= tudo marcado). */
  inicial: SelecaoDeValores | null;
  /**
   * Avisa o que o "Aplicar" deve gravar: `undefined` = sem filtro (tudo
   * marcado, sem pesquisa); `"nada"` = nada marcado; senão a seleção.
   */
  onMudou: (f: SelecaoDeValores | undefined | "nada") => void;
}) {
  const [busca, setBusca] = useState("");
  // `truncado` = o servidor tem mais valores do que a lista já trouxe.
  const [lista, setLista] = useState<{ itens: ValorDeColuna[]; truncado: boolean } | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState(false);
  // A pesquisa da resposta que está na lista: uma página que chega depois de
  // a pesquisa mudar é de outra lista e é jogada fora.
  const buscaDaLista = useRef("");
  // Marcação por chave. O que nunca foi tocado segue o padrão: tudo marcado
  // sem filtro aplicado; só o que estava no filtro, quando havia um.
  const [marcas, setMarcas] = useState<Map<string, boolean>>(() => new Map());
  // "(Selecionar tudo)" sem pesquisa vale também para os valores que a lista
  // ainda não trouxe (1.4.7): vira o padrão de todos, e as marcas recomeçam.
  const [padraoGeral, setPadraoGeral] = useState<boolean | null>(null);
  const [anosAbertos, setAnosAbertos] = useState<Set<string>>(() => new Set());
  const chave = (valor: string | null) => (valor === null ? "\u0000vazias" : valor);
  const padrao = (valor: string | null) => {
    if (padraoGeral !== null) return padraoGeral;
    if (!inicial) return true;
    const naLista = valor === null ? inicial.vazias : inicial.valores.includes(valor);
    return inicial.exceto ? !naLista : naLista;
  };
  const marcado = (valor: string | null) => marcas.get(chave(valor)) ?? padrao(valor);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    const espera = setTimeout(
      () => {
        carregar(busca)
          .then((resposta) => {
            if (!vivo) return;
            buscaDaLista.current = busca;
            setLista(resposta);
            setErro(false);
          })
          .catch(() => {
            if (vivo) setErro(true);
          })
          .finally(() => {
            if (vivo) setCarregando(false);
          });
      },
      busca ? 250 : 0,
    );
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  const itens = lista?.itens ?? [];

  /**
   * Próxima página, quando a rolagem chega perto do fim (1.4.7). Até a 1.4.6
   * a lista parava nos primeiros 1.000 valores.
   */
  const carregarMais = () => {
    if (!lista?.truncado || carregandoMais || carregando) return;
    const deBusca = buscaDaLista.current;
    setCarregandoMais(true);
    carregar(deBusca, undefined, lista.itens.length)
      .then((resposta) => {
        if (buscaDaLista.current !== deBusca) return;
        setLista((anterior) =>
          anterior
            ? { itens: [...anterior.itens, ...resposta.itens], truncado: resposta.truncado }
            : anterior,
        );
      })
      .catch(() => toast.error("Não foi possível carregar mais valores."))
      .finally(() => setCarregandoMais(false));
  };

  // Avisa o painel do que o "Aplicar" deve gravar, a cada mudança.
  useEffect(() => {
    if (!lista) return;
    if (!busca && lista.truncado) {
      // Os valores que a lista ainda não trouxe seguem o padrão (1.4.7).
      const marcasPorValor = new Map<string | null, boolean>();
      for (const [chaveMarca, estaMarcado] of marcas)
        marcasPorValor.set(chaveMarca === chave(null) ? null : chaveMarca, estaMarcado);
      onMudou(
        selecaoComValoresNaoVistos({
          carregadas: itens.map((i) => i.v),
          marcas: marcasPorValor,
          inicial,
          padraoGeral,
        }),
      );
      return;
    }
    const todos = itens.every((i) => marcado(i.v));
    if (!busca && todos) {
      onMudou(undefined);
      return;
    }
    const sel = itens.filter((i) => marcado(i.v));
    if (!sel.length) {
      onMudou("nada");
      return;
    }
    onMudou({
      valores: sel.filter((i) => i.v !== null).map((i) => i.v as string),
      vazias: sel.some((i) => i.v === null),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, marcas, busca, padraoGeral]);

  const alternar = (ks: (string | null)[], valor: boolean) =>
    setMarcas((anteriores) => {
      const prox = new Map(anteriores);
      for (const item of ks) prox.set(chave(item), valor);
      return prox;
    });

  const selecionarTudo = (valor: boolean) => {
    if (busca) {
      alternar(
        itens.map((i) => i.v),
        valor,
      );
      return;
    }
    setPadraoGeral(valor);
    setMarcas(new Map());
  };

  const todosMarcados = itens.length > 0 && itens.every((i) => marcado(i.v));
  const algumMarcado = itens.some((i) => marcado(i.v));

  // Datas agrupadas por ano, como o Excel: o ano marca/desmarca as datas dele.
  const grupos =
    type === "date"
      ? itens.reduce<Map<string, ValorDeColuna[]>>((porAno, i) => {
          const ano = i.v === null ? "" : i.v.slice(0, 4);
          porAno.set(ano, [...(porAno.get(ano) ?? []), i]);
          return porAno;
        }, new Map())
      : null;

  const linha = (i: ValorDeColuna, recuo = false) => (
    <label
      key={chave(i.v)}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted/60",
        recuo && "pl-6",
      )}
    >
      <Checkbox checked={marcado(i.v)} onCheckedChange={(estado) => alternar([i.v], !!estado)} />
      <span className={cn("min-w-0 flex-1 truncate", i.v === null && "italic")}>
        {rotuloDaChave(type, i.v)}
      </span>
      <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
        {i.n.toLocaleString("pt-BR")}
      </span>
    </label>
  );

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          placeholder="Pesquisar valores…"
          aria-label="Pesquisar valores"
          className="h-8 pl-7 text-xs"
        />
      </div>
      <div
        className="max-h-56 min-h-16 overflow-y-auto rounded border p-1"
        aria-busy={carregando || carregandoMais}
        data-lista-valores
        onScroll={(evento) => {
          const el = evento.currentTarget;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) carregarMais();
        }}
      >
        {erro ? (
          <p className="p-2 text-xs text-destructive">Não foi possível carregar os valores.</p>
        ) : !lista ? (
          <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Carregando valores…
          </p>
        ) : itens.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">
            {busca ? `Nenhum valor contém “${busca}”.` : "A coluna não tem valores."}
          </p>
        ) : (
          <>
            {/* Um <div>, e não um <label>: o Checkbox do Radix é um <button>,
                e o <label> não repassa o clique para ele. */}
            <div
              role="presentation"
              className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs font-medium hover:bg-muted/60"
              onClick={() => selecionarTudo(!todosMarcados)}
            >
              <Checkbox
                checked={todosMarcados ? true : algumMarcado ? "indeterminate" : false}
                aria-label="Selecionar tudo"
                className="pointer-events-none"
                tabIndex={-1}
              />
              {busca ? "(Selecionar todos os resultados)" : "(Selecionar tudo)"}
            </div>
            {grupos
              ? [...grupos.entries()].map(([ano, doAno]) => {
                  if (!ano) return doAno.map((i) => linha(i));
                  const aberto = anosAbertos.has(ano) || !!busca;
                  const todos = doAno.every((i) => marcado(i.v));
                  const algum = doAno.some((i) => marcado(i.v));
                  return (
                    <div key={ano}>
                      <div className="flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-muted/60">
                        <button
                          type="button"
                          className="text-muted-foreground"
                          aria-label={aberto ? `Recolher ${ano}` : `Expandir ${ano}`}
                          onClick={() =>
                            setAnosAbertos((anteriores) => {
                              const novos = new Set(anteriores);
                              if (novos.has(ano)) novos.delete(ano);
                              else novos.add(ano);
                              return novos;
                            })
                          }
                        >
                          {aberto ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                        <Checkbox
                          checked={todos ? true : algum ? "indeterminate" : false}
                          aria-label={`Marcar ${ano}`}
                          onCheckedChange={() =>
                            alternar(
                              doAno.map((i) => i.v),
                              !todos,
                            )
                          }
                        />
                        <span className="flex-1 font-medium">{ano}</span>
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                          {doAno.reduce((total, i) => total + i.n, 0).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      {aberto && doAno.map((i) => linha(i, true))}
                    </div>
                  );
                })
              : itens.map((i) => linha(i))}
            {lista.truncado && (
              <button
                type="button"
                className="flex w-full items-center justify-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted/60"
                onClick={carregarMais}
                disabled={carregandoMais}
              >
                {carregandoMais ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" /> Carregando mais valores…
                  </>
                ) : (
                  "Carregar mais valores"
                )}
              </button>
            )}
          </>
        )}
      </div>
      {lista?.truncado && (
        <p className="text-[10.5px] leading-snug text-muted-foreground">
          {itens.length.toLocaleString("pt-BR")} valores carregados; role a lista para ver os
          demais.{busca && " Só os valores carregados entram no filtro."}
        </p>
      )}
    </div>
  );
}

export function ColumnFilter<T>({
  column,
  value,
  onChange,
  onSort,
  currentSort,
  agregado,
  onAgregadoChange,
  carregarValores,
  aberto,
  onAbertoChange,
}: {
  column: ColumnDef<T>;
  value?: FilterValue;
  onChange: (v: FilterValue | undefined) => void;
  onSort: (dir: SortDir) => void;
  currentSort: SortDir;
  agregado?: Agregado;
  onAgregadoChange?: (a: Agregado | null) => void;
  carregarValores?: (
    busca: string,
    previa?: FilterValue,
    offset?: number,
  ) => Promise<{ itens: ValorDeColuna[]; truncado: boolean; linhas?: number }>;
  /** Aberto é CONTROLADO pela tabela: a etiqueta do filtro, acima da grade, o abre. */
  aberto: boolean;
  onAbertoChange: (o: boolean) => void;
}) {
  const active = !!value;
  const isEnum = column.type === "enum";
  // A lista de valores é o modo padrão sempre que há de onde tirá-la; as
  // expressões (Contém, Entre…) ficam em "Filtros de texto/número/data".
  const temLista = !!carregarValores;
  const modoInicial = (): "lista" | "expressoes" =>
    !temLista
      ? "expressoes"
      : !value || value.kind === "valores" || value.kind === "enum"
        ? "lista"
        : "expressoes";
  const [modo, setModo] = useState<"lista" | "expressoes">(modoInicial);
  const [draft, setDraft] = useState(() => toCompound(value, column.type));
  const [selecao, setSelecao] = useState<SelecaoDeValores | undefined | "nada">(undefined);
  const opcoes = onAgregadoChange
    ? agregadosDe(column.type).filter(
        (opcao) => !column.agregados || column.agregados.includes(opcao),
      )
    : [];
  const rotuloDe = (opcao: Agregado) => column.rotuloAgregado?.[opcao] ?? AGREGADOS[opcao].rotulo;
  // O totalizador começa recolhido: é decisão de leitura, não de recorte, e
  // aberto ele empurrava as condições para fora da tela (1.1.7).
  const [totalAberto, setTotalAberto] = useState(false);

  const nomeExpressoes =
    column.type === "date"
      ? "Filtros de data"
      : ehNumerica(column.type)
        ? "Filtros de número"
        : "Filtros de texto";

  const aplicar = () => {
    if (modo === "lista" && temLista) {
      if (selecao === "nada") return;
      onAbertoChange(false);
      onChange(selecao ? { kind: "valores", ...selecao } : undefined);
      return;
    }
    onAbertoChange(false);
    if (!draft.exprs.length) {
      onChange(undefined);
      return;
    }
    onChange(
      draft.exprs.length === 1
        ? draft.exprs[0]
        : { kind: "compound", logic: draft.logic, exprs: draft.exprs },
    );
  };

  const valoresIniciais: SelecaoDeValores | null =
    value?.kind === "valores"
      ? { valores: value.valores, vazias: value.vazias, exceto: value.exceto }
      : null;

  return (
    <Popover
      open={aberto}
      onOpenChange={(novoEstado) => {
        onAbertoChange(novoEstado);
        if (novoEstado) {
          setDraft(toCompound(value, column.type));
          setModo(modoInicial());
          setSelecao(undefined);
          setTotalAberto(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-5 shrink-0 items-center justify-center gap-0.5 rounded px-0.5",
            active
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "w-5 hover:bg-muted",
          )}
          aria-label={active ? `Filtro ativo em ${column.header}` : `Filtrar ${column.header}`}
          data-filtro-coluna={column.id}
        >
          <Filter className={cn("h-3 w-3", active && "fill-current")} />
          {active && value && (
            <span className="text-[9.5px] leading-none font-bold tabular-nums">
              {tamanhoDoFiltro(value)}
            </span>
          )}
        </button>
      </PopoverTrigger>
      {/* O painel cabe SEMPRE na tela (1.1.7): altura limitada ao espaço que o
          Radix calcula entre o gatilho e a borda, só o miolo rola, e Limpar /
          Aplicar ficam fixos embaixo. Antes ele crescia com as condições e a
          segunda saía da tela sem rolagem — não havia como preenchê-la. */}
      <PopoverContent
        className="flex w-80 flex-col overflow-hidden p-0"
        align="start"
        collisionPadding={8}
        style={{ maxHeight: "min(36rem, var(--radix-popover-content-available-height))" }}
        data-painel-filtro
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
          <span className="truncate text-xs font-medium">{column.header}</span>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant={currentSort === "asc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => onSort("asc")}
              title="Ordenar ascendente"
            >
              <ArrowUp className="h-3 w-3" /> A→Z
            </Button>
            <Button
              variant={currentSort === "desc" ? "secondary" : "ghost"}
              size="sm"
              className="h-6 gap-1 px-2 text-[11px]"
              onClick={() => onSort("desc")}
              title="Ordenar descendente"
            >
              <ArrowDown className="h-3 w-3" /> Z→A
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2" data-miolo-filtro>
          {/* TOTALIZAR — qual conta esta coluna mostra no rodapé. As opções
              dependem do TIPO (ver AGREGADOS) e valem na hora, sem passar pelo
              "Aplicar". Recolhido: aberto, empurrava as condições para baixo.

              Cada opção é um <button> de linha inteira, e NÃO um <label> em
              volta do Checkbox: o Checkbox do Radix é um <button>, que não é
              elemento "rotulável" — o <label> não repassa o clique. */}
          {opcoes.length > 0 && (
            <div className="rounded border">
              <button
                type="button"
                className="flex w-full items-center gap-1 px-2 py-1 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase hover:bg-muted/60"
                onClick={() => setTotalAberto((anterior) => !anterior)}
                aria-expanded={totalAberto}
              >
                {totalAberto ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                <span className="flex-1">Totalizar no rodapé</span>
                {agregado && (
                  <span className="normal-case">{rotuloDe(agregado).toLowerCase()}</span>
                )}
              </button>
              {totalAberto &&
                opcoes.map((opcao) => (
                  <button
                    key={opcao}
                    type="button"
                    className="flex w-full items-center gap-2 border-t px-2 py-1.5 text-left text-xs hover:bg-muted/60"
                    onClick={() => {
                      // Vale na hora E fecha: um "Aplicar" com a expressão em
                      // branco criaria um FILTRO ativo sem o usuário ter pedido.
                      onAgregadoChange?.(agregado === opcao ? null : opcao);
                      onAbertoChange(false);
                    }}
                  >
                    <Checkbox
                      checked={agregado === opcao}
                      tabIndex={-1}
                      className="pointer-events-none"
                    />
                    <span className="flex-1">{rotuloDe(opcao)}</span>
                    <span className="text-muted-foreground/70">{AGREGADOS[opcao].prefixo}</span>
                  </button>
                ))}
            </div>
          )}

          {temLista && (
            <button
              type="button"
              className="flex w-full items-center gap-1 text-left text-xs font-medium text-primary hover:underline"
              onClick={() => setModo((anterior) => (anterior === "lista" ? "expressoes" : "lista"))}
            >
              {modo === "lista" ? (
                <>
                  <ChevronRight className="h-3 w-3" /> {nomeExpressoes}
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" /> Voltar para a lista de valores
                </>
              )}
            </button>
          )}

          {modo === "lista" && carregarValores ? (
            <ListaDeValores
              type={column.type}
              carregar={carregarValores}
              inicial={valoresIniciais}
              onMudou={setSelecao}
            />
          ) : (
            <>
              {!isEnum && draft.exprs.length > 1 && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Combinar com:</span>
                  <select
                    className="h-7 rounded border bg-background px-2 text-xs"
                    value={draft.logic}
                    onChange={(evento) =>
                      setDraft({ ...draft, logic: evento.target.value as "AND" | "OR" })
                    }
                  >
                    <option value="AND">E (todos)</option>
                    <option value="OR">OU (qualquer)</option>
                  </select>
                </div>
              )}

              <div className="space-y-2">
                {draft.exprs.map((expr, idx) => (
                  <div key={idx} className="rounded border p-2" data-expressao={idx + 1}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10px] text-muted-foreground uppercase">
                        Expressão {idx + 1}
                      </span>
                      {!isEnum && draft.exprs.length > 1 && (
                        <button
                          type="button"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setDraft({ ...draft, exprs: draft.exprs.filter((_, i) => i !== idx) })
                          }
                          aria-label="Remover expressão"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <ExpressionEditor
                      type={column.type}
                      expr={expr}
                      enumOptions={column.enumOptions}
                      onChange={(editada) =>
                        setDraft({
                          ...draft,
                          exprs: draft.exprs.map((expressao, i) =>
                            i === idx ? editada : expressao,
                          ),
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              {column.type === "text" && carregarValores && (
                <PreviaDoFiltro draft={draft} carregar={carregarValores} />
              )}

              {!isEnum && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-full text-xs"
                  onClick={() =>
                    setDraft({ ...draft, exprs: [...draft.exprs, defaultExpression(column.type)] })
                  }
                >
                  <Plus className="mr-1 h-3 w-3" /> Adicionar expressão
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 justify-between gap-2 border-t bg-popover px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft({ logic: "AND", exprs: [defaultExpression(column.type)] });
              onChange(undefined);
              onAbertoChange(false);
            }}
          >
            Limpar
          </Button>
          <Button
            size="sm"
            onClick={aplicar}
            disabled={modo === "lista" && temLista && selecao === "nada"}
            title={modo === "lista" && selecao === "nada" ? "Marque ao menos um valor" : undefined}
          >
            Aplicar
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ─── EDITOR INLINE ───────────────────────────────────────────────────────────
