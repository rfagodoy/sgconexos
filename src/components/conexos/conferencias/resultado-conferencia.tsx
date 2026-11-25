/**
 * O resultado da conferência (1.1.15) — "Modelo 1 · Passo a passo".
 *
 *   1. A resposta: os números batem ou não, e quantos motivos explicam.
 *   2. Os números: a coluna mais diferente em destaque, as outras que diferem
 *      numa lista curta, as que batem numa linha recolhida.
 *   3. Um cartão por motivo (1.2.3: três por linha, compactos; o "como
 *      corrigir" recolhido): o que é, as colunas que ele afeta e quanto, um
 *      conexo real de exemplo, como corrigir e o botão para baixar só aqueles
 *      conexos. Quando o motivo se corrige pela planilha (1.2.2), o botão
 *      principal baixa a PLANILHA DE CORREÇÃO: os conexos no layout da
 *      importação, já com o valor do SharePoint; a comparação fica ao lado.
 *
 * Desde a 1.2.3 (opção C) a tela segue a densidade escolhida na barra
 * (Compacta, Média, Alta: `data-densidade` e as variáveis `--d-*`), e as ações
 * da conferência inteira ficam na barra de ações (`AcoesDaConferencia`).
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
  COMPARTILHADOS_PELA_PLANILHA,
  insumosCompartilhados,
  temPlanilhaDeCorrecao,
  type CalcId,
  type Motivo,
  type OndeCorrigir,
} from "@/lib/conexos/conferencia/tipos";
import type { Densidade } from "@/lib/densidade";
import { CargaCorrigida } from "./carga-corrigida";

const moeda = (numero: number) =>
  numero.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });
const qtd = (numero: number) => numero.toLocaleString("pt-BR");
const rotulo = (campo: CalcId) => COLUNA_DO_CAMPO.get(campo)?.rotulo ?? campo;
/** O Perc. Calculado é uma razão, não dinheiro. */
const RAZAO: ReadonlySet<CalcId> = new Set(["percCalculado"]);
const valor = (campo: CalcId, numero: number) =>
  RAZAO.has(campo)
    ? numero.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })
    : moeda(numero);
/** "R$ 5.454.787,07 a menos" — sempre do ponto de vista do sistema. */
const diferenca = (campo: CalcId, numero: number) =>
  `${valor(campo, Math.abs(numero))} ${numero < 0 ? "a menos" : "a mais"}`;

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
const zeroCentavos = (numero: number) => Math.abs(numero) < 0.005;

/** `corpo`: a planilha de correção vai por POST, com o layout do modelo. */
async function baixar(url: string, corpo?: { colunas: ColunaDoModelo[] }) {
  const id = toast.loading("Gerando a planilha…");
  try {
    const resposta = await fetch(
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
    if (!resposta.ok) throw new Error((await resposta.text()) || `HTTP ${resposta.status}`);
    const nome =
      /filename\*=UTF-8''([^;]+)/.exec(resposta.headers.get("content-disposition") ?? "")?.[1] ??
      "conferencia.xlsx";
    const href = URL.createObjectURL(await resposta.blob());
    const link = document.createElement("a");
    link.href = href;
    link.download = decodeURIComponent(nome);
    link.click();
    URL.revokeObjectURL(href);
    toast.dismiss(id);
  } catch (erro) {
    toast.dismiss(id);
    toast.error(`Não foi possível gerar a planilha: ${(erro as Error).message}`);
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
  const [verComo, setVerComo] = useState(false);
  const [verColunas, setVerColunas] = useState(false);
  const correcao = temPlanilhaDeCorrecao(m);
  // Capítulos reexibidos (1.2.3): a correção muda a reexibição, de todo o elenco.
  const compartilhados = correcao ? insumosCompartilhados(m) : [];
  // Os de um lado só e os de precisão aparecem discretos, com um "i" no lugar do número.
  const unico = m.chave.startsWith("so_") || m.onde === "precisao";
  // A razão (Perc. Calculado) não tem efeito que se some: fica de fora.
  const efeitos = (Object.entries(m.efeito) as [CalcId, number][])
    .filter(([campo, efeito]) => !RAZAO.has(campo) && !zeroCentavos(efeito))
    .sort((efeitoA, efeitoB) => Math.abs(efeitoB[1]) - Math.abs(efeitoA[1]));
  const [maior] = efeitos;
  const urlBase = `${CAMINHO_PLANILHA_CONFERENCIA}?id=${encodeURIComponent(conf.id)}&motivo=${encodeURIComponent(m.chave)}`;
  return (
    <article
      data-motivo={m.chave}
      className={cn(
        "flex flex-col gap-1 rounded-xl border bg-card/80 p-[var(--d-pad)] break-inside-avoid",
        unico && "bg-muted/40",
      )}
    >
      <header className="flex items-start gap-1.5">
        <span
          className={cn(
            "mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-primary-foreground",
            unico ? "bg-muted-foreground" : "bg-primary",
          )}
          aria-hidden="true"
        >
          {unico ? <Info className="h-2.5 w-2.5" /> : n}
        </span>
        <h4 className="min-w-0 flex-1 leading-snug font-semibold">{m.titulo}</h4>
        {maior && (
          <b className="shrink-0 leading-snug tabular-nums">
            {valor(maior[0], Math.abs(maior[1]))}
          </b>
        )}
      </header>

      <p
        className="line-clamp-2 leading-snug text-muted-foreground print:line-clamp-none"
        title={m.explicacao}
      >
        {m.explicacao}
      </p>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground">
        {!unico && (
          <span
            className={cn(
              "rounded-full px-1.5 text-[length:var(--d-rotulo)] leading-[18px] font-semibold",
              ONDE[m.onde].classe,
            )}
          >
            {ONDE[m.onde].texto}
          </span>
        )}
        {/* A explicação já diz quantos conexos; aqui vai onde o valor pesa. */}
        {maior && (
          <span>
            {maior[1] < 0 ? "a menos" : "a mais"} em {rotulo(maior[0])}
          </span>
        )}
        {efeitos.length > 1 && (
          <button
            type="button"
            aria-expanded={verColunas}
            onClick={() => setVerColunas((anterior) => !anterior)}
            className="flex items-center font-medium text-primary hover:underline print:hidden"
          >
            afeta {efeitos.length} colunas
            <ChevronRight
              className={cn("h-3.5 w-3.5 transition-transform", verColunas && "rotate-90")}
            />
          </button>
        )}
      </div>

      {efeitos.length > 1 && (
        <dl
          className={cn(
            "grid grid-cols-[1fr_auto] gap-x-3 leading-[var(--d-linha)] tabular-nums",
            !verColunas && "hidden print:grid",
          )}
        >
          <dt className="col-span-full hidden text-[length:var(--d-rotulo)] font-semibold text-muted-foreground print:block">
            Afeta {efeitos.length} colunas
          </dt>
          {efeitos.map(([campo, efeito]) => (
            <div key={campo} className="contents">
              <dt className="truncate border-t text-muted-foreground">{rotulo(campo)}</dt>
              <dd className="border-t text-right">{diferenca(campo, efeito)}</dd>
            </div>
          ))}
        </dl>
      )}

      {compartilhados.length > 0 && (
        <p
          data-aviso-compartilhado
          className="flex items-start gap-1 leading-snug text-amber-800 dark:text-amber-300"
        >
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            {compartilhados
              .map(
                (campo) =>
                  `${COMPARTILHADOS_PELA_PLANILHA[campo].rotulo} é da ${COMPARTILHADOS_PELA_PLANILHA[campo].cadastro}`,
              )
              .join("; ")}
            : a correção vale para todos os conexos dela. Se o SharePoint não for unânime, a célula
            vem em amarelo.
          </span>
        </p>
      )}

      {m.exemplo && (
        <div className="rounded-md bg-muted/60 px-1.5 py-0.5 leading-snug tabular-nums">
          <p className="text-[length:var(--d-rotulo)] font-semibold text-muted-foreground">
            Exemplo · Conexo {m.exemplo.conexoId}
            {m.exemplo.obra ? ` · ${m.exemplo.obra}` : ""}
          </p>
          {m.exemplo.insumo ? (
            <p className="flex flex-wrap gap-x-3">
              <span>{m.exemplo.insumo}</span>
              <span>
                <span className="text-muted-foreground">
                  {m.onde === "planilha" ? "Na planilha importada" : "No sistema"}
                </span>{" "}
                <b className="text-destructive">{m.exemplo.sistema}</b>
              </span>
              <span>
                <span className="text-muted-foreground">No SharePoint</span>{" "}
                <b>{m.exemplo.sharepoint}</b>
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground">
              {m.chave === "so_sistema"
                ? "Está no sistema e não está no SharePoint."
                : "Está no SharePoint e não está no sistema."}
            </p>
          )}
        </div>
      )}

      {m.comoCorrigir.length > 0 && (
        <div
          className={cn(
            "border-l-[3px] border-primary py-0.5 pl-2",
            !verComo && "hidden print:block",
          )}
        >
          <p className="hidden font-semibold print:block">Como corrigir</p>
          <ol className="list-decimal space-y-0.5 pl-4">
            {m.comoCorrigir.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1 pt-0.5 print:hidden">
        {m.comoCorrigir.length > 0 && (
          <button
            type="button"
            aria-expanded={verComo}
            onClick={() => setVerComo((anterior) => !anterior)}
            className="flex items-center gap-0.5 font-medium text-primary hover:underline"
          >
            Como corrigir
            <ChevronRight
              className={cn("h-3.5 w-3.5 transition-transform", verComo && "rotate-90")}
            />
          </button>
        )}
        <span aria-hidden className="flex-1" />
        {correcao ? (
          <>
            <Button
              size="xs"
              variant="ghost"
              aria-label="Baixar a comparação"
              title="A planilha com o valor do sistema e o do SharePoint, lado a lado."
              onClick={() => void baixar(urlBase)}
            >
              <Download />
              Comparação
            </Button>
            <Button
              size="xs"
              variant="outline"
              data-acao="baixar-corrigida"
              aria-label={`Baixar ${m.linhas === 1 ? "o conexo já corrigido" : `os ${qtd(m.linhas)} conexos já corrigidos`}`}
              title="No layout da importação, com o valor do SharePoint nas células em verde. Confira e importe como atualização."
              onClick={() => void baixar(`${urlBase}&modo=correcao`, { colunas: layoutModelo })}
            >
              <Download />
              {m.linhas === 1 ? "1 já corrigido" : `${qtd(m.linhas)} já corrigidos`}
            </Button>
          </>
        ) : (
          <Button size="xs" variant="outline" onClick={() => void baixar(urlBase)}>
            <Download />
            Baixar {m.linhas === 1 ? "o conexo" : `os ${qtd(m.linhas)} conexos`}
          </Button>
        )}
      </div>
    </article>
  );
}

/** O que a tela e a barra de ações precisam saber da conferência pronta. */
function analisar(conf: Conferencia) {
  const tudoBate = conf.motivosLista.length === 0;
  const corrigiveis = conf.motivosLista.filter(temPlanilhaDeCorrecao);
  return { tudoBate, corrigiveis };
}

/**
 * As ações da conferência inteira (1.2.3): moram na barra de ações da aba, ao
 * lado do histórico, e não mais no rodapé do relatório. "Baixar todas para
 * corrigir" é a ação azul da tela, quando existe.
 */
export function AcoesDaConferencia({
  conferencia: conf,
  layoutModelo,
}: {
  conferencia: Conferencia;
  layoutModelo: ColunaDoModelo[];
}) {
  const { tudoBate, corrigiveis } = analisar(conf);
  return (
    <>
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
          title={`Os ${qtd(corrigiveis.reduce((total, motivo) => total + motivo.linhas, 0))} conexos das ${corrigiveis.length} divergências que se corrigem pela planilha, agrupados, já com o valor do SharePoint.`}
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
    </>
  );
}

export function ResultadoConferencia({
  conferencia: conf,
  onAbrir,
  layoutModelo,
  densidade,
}: {
  conferencia: Conferencia;
  onAbrir: (id: string) => void;
  layoutModelo: ColunaDoModelo[];
  densidade: Densidade;
}) {
  const [verBatem, setVerBatem] = useState(false);
  const resumo = conf.resumo;
  if (!resumo) return null;
  const linhas = (
    Object.entries(resumo.totais) as [CalcId, NonNullable<(typeof resumo.totais)[CalcId]>][]
  ).map(([campo, total]) => ({ c: campo, ...total }));
  // A razão vai para o fim: somar razões de conexos diferentes não dá um
  // total que se compare; dela só se diz em quantos conexos difere.
  const diferem = linhas
    .filter((linha) => !zeroCentavos(linha.diferenca) || linha.conexos > 0)
    .sort(
      (linhaA, linhaB) =>
        Number(RAZAO.has(linhaA.c)) - Number(RAZAO.has(linhaB.c)) ||
        Math.abs(linhaB.diferenca) - Math.abs(linhaA.diferenca),
    );
  const batem = resumo.colunas.filter((campo) => !diferem.some((linha) => linha.c === campo));
  // A precisão (menos de um centavo) fica depois do que pede correção: é
  // informação, não problema.
  const precisao = conf.motivosLista.filter((motivo) => motivo.onde === "precisao");
  const motivos = conf.motivosLista.filter(
    (motivo) => !motivo.chave.startsWith("so_") && motivo.onde !== "precisao",
  );
  const conexosPrecisao = precisao.reduce((total, motivo) => total + motivo.linhas, 0);
  const lados = conf.motivosLista.filter((motivo) => motivo.chave.startsWith("so_"));
  const semMotivo = motivos.find((motivo) => motivo.chave === "nao_explicado");
  const comMotivo = motivos.filter((motivo) => motivo.chave !== "nao_explicado").length;
  const deUmLado = lados.reduce((total, motivo) => total + motivo.linhas, 0);
  const { tudoBate } = analisar(conf);
  const cartoes = motivos.length + precisao.length + lados.length;

  return (
    <section
      data-densidade={densidade}
      className="relatorio-conferencia grid gap-[var(--d-gap)] text-[length:var(--d-texto)]"
    >
      <p className="hidden text-lg font-semibold print:block">Conferência com o SharePoint</p>

      {/*
        1.2.3, opção C: os números à esquerda (a coluna mais diferente é a
        primeira linha, em destaque) e a resposta à direita. Os motivos vêm
        embaixo, em cartões de três por linha.
      */}
      <div
        className={cn(
          "grid items-start gap-[var(--d-gap)] print:grid-cols-1",
          diferem.length > 0 && "lg:grid-cols-[minmax(0,1fr)_22rem]",
        )}
      >
        {diferem.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)]">
            <table className="w-full tabular-nums" data-colunas-conferencia>
              <thead className="bg-muted/50 text-left text-[length:var(--d-rotulo)] text-muted-foreground">
                <tr className="h-[var(--d-cab)]">
                  <th className="px-[var(--d-pad)] font-semibold">
                    {diferem.length} {diferem.length === 1 ? "coluna difere" : "colunas diferem"}
                    {batem.length > 0 && (
                      <>
                        {" · "}
                        <button
                          type="button"
                          onClick={() => setVerBatem((anterior) => !anterior)}
                          aria-expanded={verBatem}
                          className="inline-flex items-center font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          {batem.length} {batem.length === 1 ? "bate" : "batem"}
                          <ChevronRight
                            className={cn(
                              "h-3.5 w-3.5 transition-transform print:hidden",
                              verBatem && "rotate-90",
                            )}
                          />
                        </button>
                      </>
                    )}
                  </th>
                  <th className="w-36 px-[var(--d-pad)] text-right font-semibold">No sistema</th>
                  <th className="w-36 px-[var(--d-pad)] text-right font-semibold">No SharePoint</th>
                  <th className="w-44 px-[var(--d-pad)] text-right font-semibold">Diferença</th>
                </tr>
              </thead>
              <tbody>
                {diferem.map((linha, i) => {
                  const razao = RAZAO.has(linha.c);
                  const zero = !razao && zeroCentavos(linha.diferenca);
                  return (
                    <tr
                      key={linha.c}
                      className={cn(
                        "h-[var(--d-linha)] border-t",
                        i === 0 && !razao && "bg-destructive/[0.05] font-semibold",
                      )}
                    >
                      <td className="px-[var(--d-pad)]">{rotulo(linha.c)}</td>
                      <td className="px-[var(--d-pad)] text-right">
                        {razao ? "—" : valor(linha.c, linha.sistema)}
                      </td>
                      <td className="px-[var(--d-pad)] text-right">
                        {razao ? "—" : valor(linha.c, linha.sharepoint)}
                      </td>
                      <td
                        className={cn(
                          "px-[var(--d-pad)] text-right",
                          zero ? "text-muted-foreground" : "text-destructive",
                        )}
                        title={
                          zero
                            ? `${qtd(linha.conexos)} ${linha.conexos === 1 ? "conexo difere" : "conexos diferem"}, mas no total a diferença fica abaixo de um centavo.`
                            : undefined
                        }
                      >
                        {razao
                          ? `difere em ${qtd(linha.conexos)} ${linha.conexos === 1 ? "conexo" : "conexos"}`
                          : zero
                            ? "menos de R$ 0,01"
                            : diferenca(linha.c, linha.diferenca)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {batem.length > 0 && (
                <tfoot className={cn(!verBatem && "hidden print:table-footer-group")}>
                  <tr className="border-t">
                    <td colSpan={4} className="px-[var(--d-pad)] py-1 text-muted-foreground">
                      Batem: {batem.map(rotulo).join(" · ")}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        <aside className="grid gap-[var(--d-gap)]">
          <div
            className={cn(
              "flex items-start gap-2 rounded-xl border p-[var(--d-pad)]",
              tudoBate
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-destructive/40 bg-destructive/[0.06]",
            )}
          >
            <span
              className={cn(
                "mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white",
                tudoBate ? "bg-emerald-600" : "bg-destructive",
              )}
            >
              {tudoBate ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <AlertTriangle className="h-3 w-3" />
              )}
            </span>
            <div className="grid gap-0.5">
              <h3
                className={cn(
                  "text-[length:var(--d-destaque)] leading-snug font-semibold",
                  !tudoBate && "text-destructive",
                )}
              >
                {tudoBate
                  ? "Os números batem com o SharePoint"
                  : diferem.length
                    ? `Os números não batem em ${diferem.length} de ${resumo.colunas.length} colunas`
                    : "Há conexos diferentes entre o sistema e o SharePoint"}
              </h3>
              <p className="leading-snug text-muted-foreground">
                {tudoBate
                  ? `As ${resumo.colunas.length} colunas conferidas batem nos ${qtd(resumo.casadas)} conexos.`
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

          {resumo.anterior && (
            <div className="grid gap-0.5 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-[var(--d-pad)] leading-snug print:hidden">
              <p className="flex items-start gap-1.5">
                <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  Na conferência de {new Date(resumo.anterior.criadoEm).toLocaleDateString("pt-BR")}{" "}
                  eram{" "}
                  <b>
                    {resumo.anterior.motivos} {resumo.anterior.motivos === 1 ? "motivo" : "motivos"}
                  </b>
                  .{" "}
                  {resumo.anterior.resolvidos.length
                    ? `${resumo.anterior.resolvidos.length} ${resumo.anterior.resolvidos.length === 1 ? "foi resolvido" : "foram resolvidos"}`
                    : "Nenhum foi resolvido"}
                  {resumo.anterior.novos.length
                    ? ` e ${resumo.anterior.novos.length} ${resumo.anterior.novos.length === 1 ? "é novo" : "são novos"}.`
                    : "."}
                </span>
              </p>
              <button
                type="button"
                onClick={() => onAbrir(resumo.anterior!.id)}
                className="flex items-center gap-0.5 justify-self-start pl-5 font-semibold text-primary hover:underline"
              >
                Ver a anterior <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <p className="px-1 text-[length:var(--d-rotulo)] leading-snug text-muted-foreground">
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
              : ""} · {qtd(resumo.casadas)} conexos comparados
            {resumo.origens.length ? ` (${resumo.origens.join(", ")})` : ""}
          </p>
        </aside>
      </div>

      {/* 1.4.0: a carga corrigida, na conferência de uma importação com diferença. */}
      {conf.alcance === "CARGA" && !tudoBate && <CargaCorrigida conferencia={conf} />}

      {cartoes > 0 && (
        <h3 className="px-1 pt-0.5 font-semibold">
          Motivos <span className="font-normal text-muted-foreground">· {cartoes}</span>
        </h3>
      )}
      {/* 3. Os motivos: três por linha em tela larga (1.2.3). */}
      <div className="grid gap-[var(--d-gap)] md:grid-cols-2 xl:grid-cols-3 print:grid-cols-1">
        {motivos.map((motivo, i) => (
          <CartaoMotivo
            key={motivo.chave}
            m={motivo}
            n={i + 1}
            conf={conf}
            layoutModelo={layoutModelo}
          />
        ))}
        {precisao.map((motivo) => (
          <CartaoMotivo
            key={motivo.chave}
            m={motivo}
            n={0}
            conf={conf}
            layoutModelo={layoutModelo}
          />
        ))}
        {lados.map((motivo) => (
          <CartaoMotivo
            key={motivo.chave}
            m={motivo}
            n={0}
            conf={conf}
            layoutModelo={layoutModelo}
          />
        ))}
      </div>
    </section>
  );
}
