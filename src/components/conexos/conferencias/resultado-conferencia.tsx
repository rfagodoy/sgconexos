/**
 * O resultado da conferência (1.1.15) — "Modelo 1 · Passo a passo".
 *
 *   1. A resposta: os números batem ou não, e quantos motivos explicam.
 *   2. Os números: a coluna mais diferente em destaque, as outras que diferem
 *      numa lista curta, as que batem numa linha recolhida.
 *   3. Um cartão por motivo: o que é, as colunas que ele afeta e quanto, um
 *      conexo real de exemplo, como corrigir e o botão para baixar só aqueles
 *      conexos. Quando o motivo se corrige pela planilha (1.2.2), o botão
 *      principal baixa a PLANILHA DE CORREÇÃO: os conexos no layout da
 *      importação, já com o valor do SharePoint; a comparação fica ao lado.
 *
 * "Gerar PDF" abre a impressão do navegador ("Salvar como PDF"), com só o
 * relatório na página — decisão de 15/10: nada para instalar no servidor.
 */
import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  FileDown,
  Info,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { Conferencia } from "@/lib/conexos/conferencia/acoes";
import { COLUNA_DO_CAMPO } from "@/lib/conexos/conferencia/colunas";
import {
  CAMINHO_PLANILHA_CONFERENCIA,
  type ColunaDoModelo,
} from "@/lib/conexos/conferencia/protocolo";
import {
  temPlanilhaDeCorrecao,
  type CalcId,
  type Motivo,
  type OndeCorrigir,
} from "@/lib/conexos/conferencia/tipos";

const moeda = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
const qtd = (n: number) => n.toLocaleString("pt-BR");
const rotulo = (c: CalcId) => COLUNA_DO_CAMPO.get(c)?.rotulo ?? c;
/** O Perc. Calculado é uma razão, não dinheiro. */
const RAZAO: ReadonlySet<CalcId> = new Set(["percCalculado"]);
const valor = (c: CalcId, n: number) =>
  RAZAO.has(c)
    ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : moeda(n);
/** "R$ 5.454.787,07 a menos" — sempre do ponto de vista do sistema. */
const diferenca = (c: CalcId, v: number) =>
  `${valor(c, Math.abs(v))} ${v < 0 ? "a menos" : "a mais"}`;

const ONDE: Record<OndeCorrigir, { texto: string; classe: string }> = {
  planilha: {
    texto: "Corrigir na planilha",
    classe: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  sistema: { texto: "Corrigir no sistema", classe: "bg-sky-500/15 text-sky-800 dark:text-sky-300" },
  dados: {
    texto: "Corrigir os dados",
    classe: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  decisao: {
    texto: "Decisão sobre o sistema",
    classe: "bg-violet-500/15 text-violet-800 dark:text-violet-300",
  },
  analisar: { texto: "Precisa de análise", classe: "bg-muted text-muted-foreground" },
  precisao: {
    texto: "Menos de um centavo",
    classe: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  },
};

/** Se o valor é "zero" na precisão em que a tela mostra: centavos. */
const zeroCentavos = (v: number) => Math.abs(v) < 0.005;

/** `corpo`: a planilha de correção vai por POST, com o layout do modelo. */
async function baixar(url: string, corpo?: { colunas: ColunaDoModelo[] }) {
  const id = toast.loading("Gerando a planilha…");
  try {
    const r = await fetch(
      url,
      corpo
        ? {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(corpo),
          }
        : { credentials: "same-origin" },
    );
    if (!r.ok) throw new Error((await r.text()) || `HTTP ${r.status}`);
    const nome =
      /filename\*=UTF-8''([^;]+)/.exec(r.headers.get("content-disposition") ?? "")?.[1] ??
      "conferencia.xlsx";
    const href = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = decodeURIComponent(nome);
    a.click();
    URL.revokeObjectURL(href);
    toast.dismiss(id);
  } catch (e) {
    toast.dismiss(id);
    toast.error(`Não foi possível gerar a planilha: ${(e as Error).message}`);
  }
}

/**
 * "Gerar PDF": copia o relatório para um contêiner direto no `body` e abre a
 * impressão. Imprimir o relatório no lugar não dá: ele está dentro do layout
 * (menu, abas, histórico), e posicioná-lo por cima deixava margem e fundo
 * sobrando; a cópia ocupa a página inteira e quebra em várias páginas.
 */
function imprimir() {
  const original = document.querySelector(".relatorio-conferencia");
  if (!original) return;
  const copia = document.createElement("div");
  copia.id = "impressao-conferencia";
  copia.appendChild(original.cloneNode(true));
  document.body.appendChild(copia);
  document.body.classList.add("imprimindo-conferencia");
  const fim = () => {
    document.body.classList.remove("imprimindo-conferencia");
    copia.remove();
    window.removeEventListener("afterprint", fim);
  };
  window.addEventListener("afterprint", fim);
  window.print();
}

function CartaoMotivo({
  m,
  n,
  conf,
  layoutModelo,
}: {
  m: Motivo;
  n: number;
  conf: Conferencia;
  layoutModelo: ColunaDoModelo[];
}) {
  const correcao = temPlanilhaDeCorrecao(m);
  // Os de um lado só e os de precisão aparecem discretos, com um "i" no lugar do número.
  const unico = m.chave.startsWith("so_") || m.onde === "precisao";
  // A razão (Perc. Calculado) não tem efeito que se some: fica de fora.
  const efeitos = (Object.entries(m.efeito) as [CalcId, number][])
    .filter(([c, v]) => !RAZAO.has(c) && !zeroCentavos(v))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const [maior] = efeitos;
  const urlBase = `${CAMINHO_PLANILHA_CONFERENCIA}?id=${encodeURIComponent(conf.id)}&motivo=${encodeURIComponent(m.chave)}`;
  return (
    <article
      className={cn(
        "grid content-start gap-1.5 rounded-xl border bg-card/80 p-2.5 break-inside-avoid",
        unico && "bg-muted/40",
      )}
    >
      <header className="flex items-start gap-2">
        <span
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-primary-foreground",
            unico ? "bg-muted-foreground" : "bg-primary",
          )}
          aria-hidden="true"
        >
          {unico ? <Info className="h-3 w-3" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="text-[13px] leading-snug font-semibold">{m.titulo}</h4>
          <p className="mt-0.5 text-xs text-muted-foreground">{m.explicacao}</p>
        </div>
        {maior && (
          <div className="shrink-0 text-right">
            <p className="text-[13px] font-bold tabular-nums">
              {valor(maior[0], Math.abs(maior[1]))}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {maior[1] < 0 ? "a menos" : "a mais"} em {rotulo(maior[0])}
            </p>
          </div>
        )}
      </header>

      {efeitos.length > 1 && (
        <div className="rounded-lg border px-2.5 py-1">
          <p className="mb-0.5 text-[11px] font-semibold text-muted-foreground">
            Afeta {efeitos.length} colunas
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 text-xs">
            {efeitos.map(([c, v]) => (
              <div key={c} className="contents">
                <dt className="text-muted-foreground">{rotulo(c)}</dt>
                <dd className="text-right tabular-nums">{diferenca(c, v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {m.exemplo && (
        <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-x-4 gap-y-0.5 rounded-lg bg-muted/60 px-2.5 py-1.5 text-xs max-sm:grid-cols-1">
          <p className="col-span-full text-[11px] font-semibold text-muted-foreground">
            Exemplo · Conexo {m.exemplo.conexoId}
            {m.exemplo.obra ? ` · ${m.exemplo.obra}` : ""}
          </p>
          {m.exemplo.insumo ? (
            <>
              <span className="text-muted-foreground">{m.exemplo.insumo}</span>
              <span className="grid">
                <small className="text-[11px] text-muted-foreground">
                  {m.onde === "planilha" ? "Na planilha importada" : "No sistema"}
                </small>
                <b className="text-destructive tabular-nums">{m.exemplo.sistema}</b>
              </span>
              <span className="grid">
                <small className="text-[11px] text-muted-foreground">No SharePoint</small>
                <b className="tabular-nums">{m.exemplo.sharepoint}</b>
              </span>
            </>
          ) : (
            <span className="col-span-full text-muted-foreground">
              {m.chave === "so_sistema"
                ? "Está no sistema e não está no SharePoint."
                : "Está no SharePoint e não está no sistema."}
            </span>
          )}
        </div>
      )}

      {m.comoCorrigir.length > 0 && (
        <div className="grid gap-0.5 border-l-[3px] border-primary py-0.5 pl-2.5 text-xs">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            Como corrigir
            {!unico && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-bold",
                  ONDE[m.onde].classe,
                )}
              >
                {ONDE[m.onde].texto}
              </span>
            )}
          </p>
          <ol className="list-decimal space-y-0.5 pl-5">
            {m.comoCorrigir.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="flex flex-wrap gap-2 print:hidden">
        {correcao ? (
          <>
            <Button
              size="sm"
              data-acao="baixar-corrigida"
              title="No layout da importação, com o valor do SharePoint nas células em verde. Confira e importe como atualização."
              onClick={() => void baixar(`${urlBase}&modo=correcao`, { colunas: layoutModelo })}
            >
              <Download />
              Baixar{" "}
              {m.linhas === 1
                ? "o conexo já corrigido"
                : `os ${qtd(m.linhas)} conexos já corrigidos`}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void baixar(urlBase)}>
              <Download />
              Baixar a comparação
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" onClick={() => void baixar(urlBase)}>
            <Download />
            Baixar {m.linhas === 1 ? "o conexo" : `os ${qtd(m.linhas)} conexos`}
          </Button>
        )}
      </div>
    </article>
  );
}

export function ResultadoConferencia({
  conferencia: conf,
  onAbrir,
  layoutModelo,
}: {
  conferencia: Conferencia;
  onAbrir: (id: string) => void;
  layoutModelo: ColunaDoModelo[];
}) {
  const [verBatem, setVerBatem] = useState(false);
  const r = conf.resumo;
  if (!r) return null;
  const linhas = (
    Object.entries(r.totais) as [CalcId, NonNullable<(typeof r.totais)[CalcId]>][]
  ).map(([c, t]) => ({ c, ...t }));
  // A razão vai para o fim: somar razões de conexos diferentes não dá um
  // total que se compare; dela só se diz em quantos conexos difere.
  const diferem = linhas
    .filter((l) => !zeroCentavos(l.diferenca) || l.conexos > 0)
    .sort(
      (a, b) =>
        Number(RAZAO.has(a.c)) - Number(RAZAO.has(b.c)) ||
        Math.abs(b.diferenca) - Math.abs(a.diferenca),
    );
  const batem = r.colunas.filter((c) => !diferem.some((d) => d.c === c));
  // A precisão (menos de um centavo) fica num grupo à parte, depois do que
  // pede correção: é informação, não problema.
  const precisao = conf.motivosLista.filter((m) => m.onde === "precisao");
  const motivos = conf.motivosLista.filter(
    (m) => !m.chave.startsWith("so_") && m.onde !== "precisao",
  );
  const conexosPrecisao = precisao.reduce((s, m) => s + m.linhas, 0);
  const lados = conf.motivosLista.filter((m) => m.chave.startsWith("so_"));
  const semMotivo = motivos.find((m) => m.chave === "nao_explicado");
  const comMotivo = motivos.filter((m) => m.chave !== "nao_explicado").length;
  const deUmLado = lados.reduce((s, m) => s + m.linhas, 0);
  const tudoBate = conf.motivosLista.length === 0;
  const corrigiveis = conf.motivosLista.filter(temPlanilhaDeCorrecao);
  const [principal, ...outras] = diferem;

  return (
    <section className="relatorio-conferencia grid gap-2 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-2.5">
      <p className="hidden text-lg font-semibold print:block">Conferência com o SharePoint</p>

      {/* 1. A resposta */}
      <div
        className={cn(
          "flex items-start gap-2.5 rounded-lg border px-2.5 py-2",
          tudoBate
            ? "border-emerald-500/40 bg-emerald-500/10"
            : "border-destructive/40 bg-destructive/[0.06]",
        )}
      >
        <span
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white",
            tudoBate ? "bg-emerald-600" : "bg-destructive",
          )}
        >
          {tudoBate ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5" />
          )}
        </span>
        <div>
          <h3 className="text-[13.5px] font-semibold">
            {tudoBate
              ? "Os números batem com o SharePoint"
              : diferem.length
                ? `Os números não batem em ${diferem.length} de ${r.colunas.length} colunas`
                : "Há conexos diferentes entre o sistema e o SharePoint"}
          </h3>
          <p className="text-sm text-muted-foreground">
            {tudoBate
              ? `As ${r.colunas.length} colunas conferidas batem nos ${qtd(r.casadas)} conexos.`
              : [
                  comMotivo || deUmLado
                    ? [
                        comMotivo
                          ? `Encontramos ${comMotivo} ${comMotivo === 1 ? "motivo" : "motivos"}`
                          : null,
                        deUmLado
                          ? `${comMotivo ? "e " : ""}${qtd(deUmLado)} ${deUmLado === 1 ? "conexo que só existe" : "conexos que só existem"} de um lado`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" ") +
                      (semMotivo
                        ? "."
                        : `; ${comMotivo + (deUmLado ? 1 : 0) > 1 ? "juntos, explicam" : "isso explica"} toda a diferença.`)
                    : null,
                  semMotivo
                    ? `${qtd(semMotivo.linhas)} ${semMotivo.linhas === 1 ? "conexo ficou" : "conexos ficaram"} sem motivo identificado.`
                    : null,
                  conexosPrecisao
                    ? `${qtd(conexosPrecisao)} ${conexosPrecisao === 1 ? "conexo difere" : "conexos diferem"} só abaixo de um centavo, pela precisão de cada sistema.`
                    : null,
                  batem.length ? `As outras ${batem.length} colunas conferidas batem.` : null,
                ]
                  .filter(Boolean)
                  .join(" ")}
          </p>
        </div>
      </div>

      {r.anterior && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1 text-xs print:hidden">
          <RefreshCw className="h-3.5 w-3.5 text-primary" />
          <span>
            Na conferência de {new Date(r.anterior.criadoEm).toLocaleDateString("pt-BR")} eram{" "}
            <b>
              {r.anterior.motivos} {r.anterior.motivos === 1 ? "motivo" : "motivos"}
            </b>
            .{" "}
            {r.anterior.resolvidos.length
              ? `${r.anterior.resolvidos.length} ${r.anterior.resolvidos.length === 1 ? "foi resolvido" : "foram resolvidos"}`
              : "Nenhum foi resolvido"}
            {r.anterior.novos.length
              ? ` e ${r.anterior.novos.length} ${r.anterior.novos.length === 1 ? "é novo" : "são novos"}.`
              : "."}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => onAbrir(r.anterior!.id)}
          >
            Ver a anterior
          </Button>
        </div>
      )}

      {/* 2. Os números */}
      {principal && (
        <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
          <div className="rounded-lg border px-2.5 py-1">
            <p className="text-xs text-muted-foreground">{rotulo(principal.c)} no sistema</p>
            <p className="text-[15px] font-bold tabular-nums">
              {valor(principal.c, principal.sistema)}
            </p>
          </div>
          <div className="rounded-lg border px-2.5 py-1">
            <p className="text-xs text-muted-foreground">No SharePoint</p>
            <p className="text-[15px] font-bold tabular-nums">
              {valor(principal.c, principal.sharepoint)}
            </p>
          </div>
          <div className="rounded-lg border border-destructive/60 px-2.5 py-1">
            <p className="text-xs text-muted-foreground">Diferença</p>
            <p className="text-[15px] font-bold text-destructive tabular-nums">
              {diferenca(principal.c, principal.diferenca)}
            </p>
          </div>
        </div>
      )}
      {outras.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-[11.5px] text-muted-foreground">
              <tr>
                <th className="px-2.5 py-1 font-medium">Também diferem</th>
                <th className="px-2.5 py-1 text-right font-medium">No sistema</th>
                <th className="px-2.5 py-1 text-right font-medium">No SharePoint</th>
                <th className="px-2.5 py-1 text-right font-medium">Diferença</th>
              </tr>
            </thead>
            <tbody>
              {outras.map((l) => (
                <tr key={l.c} className="border-t">
                  <td className="px-2.5 py-0.5">{rotulo(l.c)}</td>
                  <td className="px-2.5 py-0.5 text-right tabular-nums">
                    {RAZAO.has(l.c) ? "—" : valor(l.c, l.sistema)}
                  </td>
                  <td className="px-2.5 py-0.5 text-right tabular-nums">
                    {RAZAO.has(l.c) ? "—" : valor(l.c, l.sharepoint)}
                  </td>
                  <td className="px-2.5 py-0.5 text-right text-destructive tabular-nums">
                    {RAZAO.has(l.c)
                      ? `difere em ${qtd(l.conexos)} ${l.conexos === 1 ? "conexo" : "conexos"}`
                      : diferenca(l.c, l.diferenca)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!tudoBate && batem.length > 0 && (
        <div className="text-xs">
          <button
            type="button"
            onClick={() => setVerBatem((v) => !v)}
            aria-expanded={verBatem}
            className="flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {batem.length} {batem.length === 1 ? "coluna bate" : "colunas batem"}
            <ChevronRight
              className={cn("h-4 w-4 transition-transform print:hidden", verBatem && "rotate-90")}
            />
          </button>
          <p className={cn("mt-1 text-muted-foreground", !verBatem && "hidden print:block")}>
            {batem.map(rotulo).join(" · ")}
          </p>
        </div>
      )}

      {/* 3. Os motivos — dois por linha em tela larga (1.2.1). */}
      <div className="grid gap-2 xl:grid-cols-2 print:grid-cols-1">
        {motivos.map((m, i) => (
          <CartaoMotivo key={m.chave} m={m} n={i + 1} conf={conf} layoutModelo={layoutModelo} />
        ))}
      </div>
      {precisao.length > 0 && (
        <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
          Diferenças abaixo de um centavo
        </p>
      )}
      {(precisao.length > 0 || lados.length > 0) && (
        <div className="grid gap-2 xl:grid-cols-2 print:grid-cols-1">
          {precisao.map((m) => (
            <CartaoMotivo key={m.chave} m={m} n={0} conf={conf} layoutModelo={layoutModelo} />
          ))}
          {lados.map((m) => (
            <CartaoMotivo key={m.chave} m={m} n={0} conf={conf} layoutModelo={layoutModelo} />
          ))}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <p className="text-xs text-muted-foreground">
          Conferido por {conf.usuarioNome} em{" "}
          {new Date(conf.criadoEm).toLocaleString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })}{" "}
          · {conf.arquivoNome}
          {conf.alcance === "CARGA" && conf.cargaNome
            ? ` × importação ${conf.cargaNome}`
            : ""} · {qtd(r.casadas)} conexos comparados
          {r.origens.length ? ` (${r.origens.join(", ")})` : ""}
        </p>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button size="sm" variant="outline" onClick={imprimir}>
            <FileDown /> Gerar PDF
          </Button>
          {!tudoBate && (
            <Button
              size="sm"
              variant={corrigiveis.length ? "outline" : "default"}
              onClick={() =>
                void baixar(`${CAMINHO_PLANILHA_CONFERENCIA}?id=${encodeURIComponent(conf.id)}`)
              }
            >
              <Download /> Baixar todas as diferenças
            </Button>
          )}
          {corrigiveis.length > 0 && (
            <Button
              size="sm"
              data-acao="baixar-todas-corrigidas"
              title={`Os ${qtd(corrigiveis.reduce((s, m) => s + m.linhas, 0))} conexos das ${corrigiveis.length} divergências que se corrigem pela planilha, agrupados, já com o valor do SharePoint.`}
              onClick={() =>
                void baixar(
                  `${CAMINHO_PLANILHA_CONFERENCIA}?id=${encodeURIComponent(conf.id)}&modo=correcao`,
                  { colunas: layoutModelo },
                )
              }
            >
              <Download /> Baixar todas para corrigir
            </Button>
          )}
        </div>
      </footer>
    </section>
  );
}
