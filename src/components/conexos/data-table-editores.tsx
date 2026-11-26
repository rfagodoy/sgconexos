/**
 * Grade de Conexos — os editores de célula e a barra de valor (1.4.25).
 *
 * Saiu de `data-table.tsx`. O código é o mesmo, movido sem alteração.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Calculator, Check, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { digitsToRaw, formatAmount } from "@/lib/money";
import { casasDoCampo } from "@/lib/decimal";
import { type ColumnDef, DENSIDADES } from "./data-table-tipos";
import { ehNumerica, valorCompleto } from "./data-table-formatacao";
import type { Densidade } from "@/lib/densidade";

export function InlineCellEditor({
  col,
  value,
  densidade,
  onChange,
  onSave,
  onCancel,
  onSalvarEMover,
  numeroLivre,
  onIncluir,
  onCorrigir,
}: {
  col: ColumnDef<unknown>;
  value: string;
  /** "Incluir" da lista longa (ver `ColumnDef.incluirOpcao`). */
  onIncluir?: (texto: string) => void;
  /** "Corrigir o nome" da lista longa (ver `ColumnDef.corrigirOpcao`). */
  onCorrigir?: (texto: string) => void;
  /**
   * ⚠️ O editor PRECISA ter a altura da CÉLULA, não da linha.
   *
   * Ele era `h-7` (28px) fixo, acima da linha inteira na densidade média — a
   * linha crescia ao entrar em edição, e numa grade virtualizada isso
   * reposiciona tudo abaixo dela: o conteúdo salta sob o cursor no instante em
   * que a pessoa clica para editar.
   *
   * Medir contra a LINHA também não resolve: o editor substitui só o conteúdo
   * interno da `td`, e o `padding` da densidade continua somando por fora.
   * Igualar `celula` é o que faz a linha ficar parada — por isso a altura sai
   * de `DENSIDADES`, e não de uma segunda tabela que precisaria ser mantida em
   * dia junto com ela.
   */
  densidade: Densidade;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  /**
   * Modo planilha: Enter/Tab gravam E andam, como no Excel (Shift inverte o
   * sentido). Sem ele, Enter só grava — o comportamento das demais telas.
   */
  onSalvarEMover?: (dLinha: number, dColuna: number) => void;
  /**
   * Número como TEXTO livre no formato brasileiro ("1234,12345678"), sem a
   * máscara de centavos. A máscara só deixa digitar 2 casas, e o modo planilha
   * aceita até `CASAS_DECIMAIS_MAX`.
   */
  numeroLivre?: boolean;
}) {
  const alturaEditor = DENSIDADES[densidade].celula;
  const handleKeyDown = (evento: React.KeyboardEvent) => {
    if (evento.key === "Enter") {
      evento.preventDefault();
      if (onSalvarEMover) onSalvarEMover(evento.shiftKey ? -1 : 1, 0);
      else onSave();
    }
    if (evento.key === "Tab" && onSalvarEMover) {
      evento.preventDefault();
      onSalvarEMover(0, evento.shiftKey ? -1 : 1);
    }
    if (evento.key === "Escape") {
      evento.preventDefault();
      onCancel();
    }
    evento.stopPropagation();
  };

  // Lista LONGA (as ~2 mil pessoas de Cliente/Contratada): um <select> com
  // milhares de opções não deixa procurar. Vira campo com sugestões
  // (`datalist`), que filtra enquanto se digita. Texto que não casa com nenhuma
  // opção não é gravado — ver `TEXTO_FORA_DA_LISTA`.
  if (col.editOptions && col.editOptions.length > LIMITE_SELECT) {
    return (
      <EditorComBusca
        opcoes={col.editOptions}
        value={value}
        obrigatorio={!!col.editOptionsRequired}
        alturaEditor={alturaEditor}
        onChange={onChange}
        onSave={onSave}
        onKeyDown={handleKeyDown}
        incluir={
          col.incluirOpcao && onIncluir
            ? { rotulo: col.incluirOpcao.rotulo, aoIncluir: onIncluir }
            : undefined
        }
        corrigir={
          col.corrigirOpcao && onCorrigir
            ? { rotulo: col.corrigirOpcao.rotulo, aoCorrigir: onCorrigir }
            : undefined
        }
      />
    );
  }

  if (col.editOptions) {
    return (
      <select
        autoFocus
        className={cn(
          alturaEditor,
          "w-full rounded border border-primary/60 bg-background px-1 text-[11px] leading-none outline-none focus:ring-1 focus:ring-primary",
        )}
        value={value}
        onChange={(evento) => onChange(evento.target.value)}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(evento) => evento.stopPropagation()}
      >
        {!col.editOptionsRequired && <option value="">—</option>}
        {col.editOptions.map((opcao) => (
          <option key={opcao.value} value={opcao.value}>
            {opcao.label}
          </option>
        ))}
      </select>
    );
  }

  if (numeroLivre && ehNumerica(col.type)) {
    return (
      <Input
        autoFocus
        inputMode="decimal"
        className={cn(alturaEditor, "min-w-0 py-0 text-right text-[11px] leading-none")}
        value={value}
        onChange={(evento) => onChange(evento.target.value)}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(evento) => evento.stopPropagation()}
        onDoubleClick={(evento) => evento.stopPropagation()}
      />
    );
  }

  // Dinheiro: máscara automática — o usuário digita só números e a pontuação
  // (milhar/decimal) é preenchida em tempo real. `value` permanece o valor cru.
  if (col.type === "money") {
    return (
      <Input
        autoFocus
        inputMode="numeric"
        className={cn(alturaEditor, "min-w-0 py-0 text-right text-[11px] leading-none")}
        value={formatAmount(value)}
        onChange={(evento) => onChange(digitsToRaw(evento.target.value))}
        onBlur={onSave}
        onKeyDown={handleKeyDown}
        onClick={(evento) => evento.stopPropagation()}
      />
    );
  }

  const inputType =
    col.type === "date"
      ? "date"
      : col.type === "number" || col.type === "percent"
        ? "number"
        : "text";

  return (
    <Input
      autoFocus
      type={inputType}
      step={inputType === "number" ? "0.01" : undefined}
      className={cn(alturaEditor, "min-w-0 py-0 text-[11px] leading-none")}
      value={value}
      onChange={(evento) => onChange(evento.target.value)}
      onBlur={onSave}
      onKeyDown={handleKeyDown}
      onClick={(evento) => evento.stopPropagation()}
    />
  );
}

/** Acima disto, a lista da célula vira campo com sugestões. */
export const LIMITE_SELECT = 60;

/**
 * Prefixo do rascunho quando o texto digitado não é nenhuma opção da lista.
 * `fecharEdicao` reconhece e recusa, em vez de gravar vazio — gravar vazio
 * tiraria a parte do contrato por causa de um nome digitado pela metade.
 */
export const TEXTO_FORA_DA_LISTA = "\u0000";

/** Quantas sugestões a lista mostra de uma vez. */
export const SUGESTOES_MAX = 50;

/** Texto para comparar: sem acento, minúsculo, espaços simples. */
export const paraBusca = (texto: string) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Campo com sugestões para a lista LONGA (as ~2 mil pessoas de Participante,
 * Cliente, Contratada, Interveniente). Até a 1.3.2 era o `datalist` do
 * navegador, que desenha a lista do jeito dele — fora do padrão das telas e
 * diferente em cada navegador (1.4.0). Agora é a lista do sistema: filtra
 * enquanto se digita (sem diferenciar acentos), setas e Enter escolhem, e,
 * quando a coluna permite, o rodapé oferece incluir um cadastro novo.
 *
 * Só grava uma opção DA LISTA: texto que não é nenhuma vira
 * `TEXTO_FORA_DA_LISTA` e é recusado ao fechar — gravar vazio tiraria a parte
 * do contrato por causa de um nome digitado pela metade.
 */
export function EditorComBusca({
  opcoes,
  value,
  obrigatorio,
  alturaEditor,
  onChange,
  onSave,
  onKeyDown,
  incluir,
  corrigir,
}: {
  opcoes: { value: string; label: string }[];
  value: string;
  obrigatorio: boolean;
  alturaEditor: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  /** "Incluir nova pessoa": fecha a edição e abre o cadastro com o texto digitado. */
  incluir?: { rotulo: string; aoIncluir: (texto: string) => void };
  /** "Corrigir o nome": fecha a edição e abre a correção do cadastro da linha. */
  corrigir?: { rotulo: string; aoCorrigir: (texto: string) => void };
}) {
  const [texto, setTexto] = useState(
    () => opcoes.find((opcao) => opcao.value === value)?.label ?? "",
  );
  const [destaque, setDestaque] = useState(-1);
  const listaRef = useRef<HTMLDivElement>(null);
  const busca = paraBusca(texto);
  const atual = opcoes.find((opcao) => opcao.value === value);
  // Mostra tudo enquanto o texto é o da opção atual; ao digitar, filtra. Os que
  // começam com o texto vêm antes dos que só o contêm.
  const filtradas = useMemo(() => {
    if (!busca || (atual && paraBusca(atual.label) === busca))
      return opcoes.slice(0, SUGESTOES_MAX);
    const comeca: typeof opcoes = [];
    const contem: typeof opcoes = [];
    for (const opcao of opcoes) {
      const rotulo = paraBusca(opcao.label);
      if (rotulo.startsWith(busca)) comeca.push(opcao);
      else if (rotulo.includes(busca)) contem.push(opcao);
      if (comeca.length >= SUGESTOES_MAX) break;
    }
    return [...comeca, ...contem].slice(0, SUGESTOES_MAX);
  }, [opcoes, busca, atual]);
  const exata = opcoes.some((opcao) => paraBusca(opcao.label) === busca);

  useEffect(() => {
    listaRef.current
      ?.querySelector<HTMLElement>(`[data-indice="${destaque}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [destaque]);

  const escolher = (opcao: { value: string; label: string }, depois: () => void) => {
    setTexto(opcao.label);
    onChange(opcao.value);
    // Grava no quadro seguinte: o rascunho da tabela precisa já ter o valor.
    requestAnimationFrame(depois);
  };

  const teclas = (evento: React.KeyboardEvent) => {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      evento.stopPropagation();
      if (!filtradas.length) return;
      const proximo =
        evento.key === "ArrowDown"
          ? Math.min(filtradas.length - 1, destaque + 1)
          : Math.max(0, destaque - 1);
      setDestaque(proximo);
      return;
    }
    // Enter/Tab com uma sugestão destacada (ou a única que sobrou) escolhem
    // ela e seguem o caminho de sempre (gravar, e no modo planilha andar).
    const alvo =
      destaque >= 0 ? filtradas[destaque] : !exata && filtradas.length === 1 ? filtradas[0] : null;
    if ((evento.key === "Enter" || evento.key === "Tab") && alvo && alvo.value !== value) {
      evento.preventDefault();
      evento.stopPropagation();
      const { key, shiftKey } = evento;
      escolher(alvo, () =>
        onKeyDown({
          key,
          shiftKey,
          preventDefault() {},
          stopPropagation() {},
        } as unknown as React.KeyboardEvent),
      );
      return;
    }
    onKeyDown(evento);
  };

  return (
    <Popover open>
      <PopoverAnchor asChild>
        <Input
          autoFocus
          role="combobox"
          aria-expanded
          aria-autocomplete="list"
          className={cn(alturaEditor, "min-w-0 py-0 text-[11px] leading-none")}
          value={texto}
          placeholder={obrigatorio ? "Digite para procurar" : "Digite para procurar (vazio tira)"}
          onChange={(evento) => {
            const digitado = evento.target.value;
            setTexto(digitado);
            setDestaque(-1);
            const op = opcoes.find((opcao) => paraBusca(opcao.label) === paraBusca(digitado));
            onChange(
              op ? op.value : digitado.trim() === "" ? "" : `${TEXTO_FORA_DA_LISTA}${digitado}`,
            );
          }}
          onBlur={onSave}
          onKeyDown={teclas}
          onClick={(evento) => evento.stopPropagation()}
          onDoubleClick={(evento) => evento.stopPropagation()}
        />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={2}
        className="w-96 p-0"
        onOpenAutoFocus={(evento) => evento.preventDefault()}
        onCloseAutoFocus={(evento) => evento.preventDefault()}
        // A lista não fecha sozinha: quem fecha é a edição (Enter, Esc, sair).
        onInteractOutside={(evento) => evento.preventDefault()}
        onEscapeKeyDown={(evento) => evento.preventDefault()}
        // Clicar na lista não pode tirar o foco do campo (o blur gravaria).
        onMouseDown={(evento) => evento.preventDefault()}
      >
        <div ref={listaRef} role="listbox" className="max-h-64 overflow-y-auto p-1">
          {filtradas.length === 0 ? (
            <p className="px-2 py-1.5 text-[12px] text-muted-foreground">
              Nenhum cadastro com esse nome.
            </p>
          ) : (
            filtradas.map((opcao, i) => (
              <div
                key={opcao.value}
                role="option"
                data-indice={i}
                aria-selected={opcao.value === value}
                onMouseEnter={() => setDestaque(i)}
                onClick={() => escolher(opcao, onSave)}
                className={cn(
                  "relative flex w-full cursor-pointer select-none items-center rounded-sm py-1 pl-2 pr-7 text-[12.5px]",
                  i === destaque && "bg-accent text-accent-foreground",
                )}
              >
                <span className="truncate">{opcao.label}</span>
                {opcao.value === value && <Check className="absolute right-2 h-3.5 w-3.5" />}
              </div>
            ))
          )}
        </div>
        {(filtradas.length === SUGESTOES_MAX || incluir || corrigir) && (
          <div className="flex items-center justify-between gap-2 border-t px-2 py-1 text-[11px] text-muted-foreground">
            <span>
              {filtradas.length === SUGESTOES_MAX
                ? `Mostrando ${SUGESTOES_MAX}: digite mais para filtrar`
                : "↑ ↓ escolhem · Enter grava"}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {corrigir && (
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-accent"
                  // Texto de OUTRO cadastro não é correção de nome: vai vazio
                  // e a confirmação começa com o nome atual.
                  onClick={() => corrigir.aoCorrigir(exata ? "" : texto.trim())}
                >
                  <Pencil className="h-3 w-3" /> {corrigir.rotulo}
                </button>
              )}
              {incluir && (
                <button
                  type="button"
                  className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-accent"
                  onClick={() => incluir.aoIncluir(exata ? "" : texto.trim())}
                >
                  <Plus className="h-3.5 w-3.5" /> {incluir.rotulo}
                </button>
              )}
            </span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

// ─── BARRA DE VALOR (modo planilha) ─────────────────────────────────────────

/**
 * A "barra de fórmulas" da grade de Conexos — sem fórmulas: mostra a célula
 * selecionada com TODAS as casas guardadas e é um dos caminhos para editá-la.
 *
 * Três partes, como no Excel: o endereço (qual conexo, qual coluna), o valor, e
 * uma etiqueta que diz quando a célula não aceita edição e por quê.
 *
 * O rascunho é o MESMO da edição na célula (`editValue` da tabela): digitar
 * aqui aparece lá e vice-versa, e fechar por qualquer um dos dois lados grava
 * uma vez só (ver `fecharEdicao`).
 */
export function BarraDeValor<T>({
  celula,
  descreverLinha,
  podeEditar,
  ocupante,
  editando,
  editandoNaBarra,
  rascunho,
  onRascunho,
  onAbrir,
  onFechar,
  onExplicar,
}: {
  celula: { col: ColumnDef<T>; row: T; rid: string } | null;
  descreverLinha: (row: T) => { titulo: string; detalhe?: string };
  podeEditar: boolean;
  ocupante: { nome: string } | null;
  editando: boolean;
  editandoNaBarra: boolean;
  rascunho: string;
  onRascunho: (v: string) => void;
  onAbrir: () => void;
  onFechar: (gravar: boolean, mover?: [number, number], devolverFoco?: boolean) => void;
  onExplicar?: () => void;
}) {
  const col = celula?.col;
  const endereco = celula ? descreverLinha(celula.row) : null;

  let valor = "";
  if (celula && col) {
    if (editando) {
      // Rascunho da edição aberta. Data e lista editam na célula (seletor de
      // data, lista de opções); aqui o rascunho aparece como se lê.
      valor = col.editOptions
        ? (col.editOptions.find((opcao) => opcao.value === rascunho)?.label ?? "")
        : col.type === "date"
          ? valorCompleto("date", rascunho)
          : rascunho;
    } else {
      valor = valorCompleto(col.type, col.accessor(celula.row), casasDoCampo(col.id));
    }
  }

  const estado: "vazia" | "calculada" | "ocupada" | "leitura" | "editavel" = !col
    ? "vazia"
    : col.computed
      ? "calculada"
      : ocupante
        ? "ocupada"
        : !col.editable || !podeEditar
          ? "leitura"
          : "editavel";

  return (
    <div
      data-barra-valor
      className="flex min-h-7 shrink-0 items-stretch overflow-hidden rounded-[10px] border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] text-xs"
    >
      <div className="flex w-56 min-w-0 shrink-0 flex-col justify-center border-r border-[var(--vidro-borda)] px-2.5 py-0.5 leading-tight max-sm:w-36">
        {col && endereco ? (
          <>
            <span className="truncate font-medium" data-barra-endereco>
              {endereco.titulo} · {col.header}
            </span>
            {endereco.detalhe && (
              <span className="truncate text-[10.5px] text-muted-foreground">
                {endereco.detalhe}
              </span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">Selecione uma célula</span>
        )}
      </div>
      <div
        aria-hidden="true"
        className="flex w-8 shrink-0 items-center justify-center border-r border-[var(--vidro-borda)] font-mono text-[11px] text-muted-foreground"
      >
        =
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 px-2",
          editando && editandoNaBarra && "bg-background ring-2 ring-inset ring-primary",
        )}
      >
        <input
          data-barra-campo
          aria-label={col ? `Valor de ${col.header}` : "Valor da célula selecionada"}
          className="h-full min-w-0 flex-1 bg-transparent py-1.5 font-mono text-xs tabular-nums outline-none read-only:text-foreground"
          value={valor}
          readOnly={!(editando && editandoNaBarra)}
          onFocus={() => {
            // Entrar no campo É começar a editar — como clicar na barra do
            // Excel. Data e lista abrem o editor da própria célula.
            if (estado === "editavel" && !editando) onAbrir();
          }}
          onChange={(evento) => onRascunho(evento.target.value)}
          onKeyDown={(evento) => {
            if (!editando || !editandoNaBarra) return;
            if (evento.key === "Enter") {
              evento.preventDefault();
              onFechar(true, [evento.shiftKey ? -1 : 1, 0]);
            } else if (evento.key === "Tab") {
              evento.preventDefault();
              onFechar(true, [0, evento.shiftKey ? -1 : 1]);
            } else if (evento.key === "Escape") {
              evento.preventDefault();
              onFechar(false, undefined, true);
            }
          }}
          onBlur={() => {
            if (editando && editandoNaBarra) onFechar(true);
          }}
        />
        {estado === "calculada" && (
          <>
            <span className="shrink-0 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10.5px] text-blue-700 dark:text-blue-300">
              calculada
            </span>
            {onExplicar && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                onClick={onExplicar}
              >
                <Calculator className="h-3 w-3" />
                Memória de cálculo
              </Button>
            )}
          </>
        )}
        {estado === "ocupada" && ocupante && (
          <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10.5px] text-destructive">
            {ocupante.nome} está editando
          </span>
        )}
        {estado === "leitura" && (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
            somente leitura
          </span>
        )}
        {estado === "editavel" && col?.avisoEdicao && (
          <span
            className="max-w-[45%] shrink truncate rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] text-amber-800 dark:text-amber-300"
            title={col.avisoEdicao}
            data-aviso-edicao
          >
            {col.avisoEdicao}
          </span>
        )}
        {editando && (
          <span className="shrink-0 text-[10.5px] text-muted-foreground max-sm:hidden">
            Enter grava · Esc desiste
          </span>
        )}
      </div>
    </div>
  );
}

// ─── COMPONENTE PRINCIPAL ────────────────────────────────────────────────────
