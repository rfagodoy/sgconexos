/**
 * "Planilha de carga corrigida" (1.4.0), no resultado da conferência de uma
 * carga — o mockup aprovado em 25/10/2026.
 *
 * Lista as correções que a conferência sabe aplicar na planilha da carga (cada
 * uma com a cor que terá na planilha), deixa escolher a função ou digitar o
 * instrumento, e mostra o que fica de fora e por quê. "Gerar" roda em segundo
 * plano: a tela acompanha o andamento e, no fim, o resultado do teste de
 * importação e o botão de baixar.
 */
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileCheck2,
  Info,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { Conferencia } from "@/lib/conexos/conferencia/acoes";
import { CORES } from "@/lib/conexos/conferencia/carga-corrigida-xml";
import {
  FASES_CARGA,
  type GeracaoCarga,
  type ItemCarga,
  type PlanoCarga,
} from "@/lib/conexos/conferencia/carga-corrigida-tipos";
import { CAMINHO_PLANILHA_CONFERENCIA } from "@/lib/conexos/conferencia/protocolo";

const qtd = (numero: number) => numero.toLocaleString("pt-BR");
const FASES = Object.values(FASES_CARGA);
const mb = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

function Cor({ cor }: { cor: keyof typeof CORES }) {
  return (
    <span
      className="inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-[4px] border border-black/15 text-[10px] font-bold text-black/70"
      style={{ backgroundColor: `#${CORES[cor].argb.slice(2)}` }}
      title={`${CORES[cor].nome}: ${CORES[cor].titulo}`}
    >
      {CORES[cor].letra}
    </span>
  );
}

export function CargaCorrigida({ conferencia: conf }: { conferencia: Conferencia }) {
  const [plano, setPlano] = useState<PlanoCarga | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({});
  const [valores, setValores] = useState<Record<string, string>>({});
  const [geracao, setGeracao] = useState<GeracaoCarga | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let parar = false;
    setPlano(null);
    setErro(null);
    void (async () => {
      try {
        const { planoCargaCorrigida } = await import("@/lib/conexos/conferencia/acoes");
        const resposta = await planoCargaCorrigida({ data: { id: conf.id } });
        if (parar) return;
        setPlano(resposta);
        setMarcadas(Object.fromEntries(resposta.itens.map((i) => [i.chave, true])));
        setValores(
          Object.fromEntries(
            resposta.itens.flatMap((i) => (i.editavel ? [[i.chave, i.editavel.padrao]] : [])),
          ),
        );
        setGeracao(resposta.ultima);
      } catch (falha) {
        if (!parar) setErro((falha as Error).message);
      }
    })();
    return () => {
      parar = true;
    };
  }, [conf.id]);

  // Enquanto gera, pergunta o andamento a cada 2 s.
  const idGeracao = geracao?.id;
  const gerando = geracao?.status === "GERANDO";
  useEffect(() => {
    if (!idGeracao || !gerando) return;
    let parar = false;
    let espera: ReturnType<typeof setTimeout>;
    const ler = async () => {
      try {
        const { andamentoCargaCorrigida } = await import("@/lib/conexos/conferencia/acoes");
        const atual = await andamentoCargaCorrigida({ data: { id: idGeracao } });
        if (parar) return;
        if (atual) setGeracao(atual);
        if (atual?.status === "GERANDO") espera = setTimeout(() => void ler(), 2000);
      } catch {
        if (!parar) espera = setTimeout(() => void ler(), 4000);
      }
    };
    espera = setTimeout(() => void ler(), 2000);
    return () => {
      parar = true;
      clearTimeout(espera);
    };
  }, [idGeracao, gerando]);

  if (erro)
    return (
      <p className="rounded-xl border border-dashed p-[var(--d-pad)] text-muted-foreground print:hidden">
        Não foi possível montar a planilha de carga corrigida: {erro}
      </p>
    );
  if (!plano) return null;
  if (!plano.disponivel && !plano.itens.length) {
    return (
      <p className="flex items-start gap-1.5 rounded-xl border border-dashed p-[var(--d-pad)] leading-snug text-muted-foreground print:hidden">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          <b className="text-foreground">Planilha de carga corrigida:</b> {plano.porqueNao}
        </span>
      </p>
    );
  }
  if (!plano.itens.length && !plano.pendentes.length) return null;

  const escolhidas = plano.itens.filter((i) => marcadas[i.chave]);
  const conexos = escolhidas.reduce((total, i) => total + i.linhas, 0);
  const deFora = plano.pendentes.reduce((total, pendente) => total + pendente.linhas, 0);

  async function gerar() {
    setEnviando(true);
    try {
      const { gerarCargaCorrigida, andamentoCargaCorrigida } =
        await import("@/lib/conexos/conferencia/acoes");
      const { id } = await gerarCargaCorrigida({
        data: {
          id: conf.id,
          escolhas: escolhidas.map((i) => ({ chave: i.chave, valor: valores[i.chave] })),
        },
      });
      const nova = await andamentoCargaCorrigida({ data: { id } });
      setGeracao(nova);
    } catch (falha) {
      toast.error((falha as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section
      data-carga-corrigida
      className="grid gap-[var(--d-gap)] rounded-xl border-2 border-primary/40 bg-[var(--vidro-cartao)] p-[var(--d-pad)] print:hidden"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="grid max-w-3xl gap-0.5">
          <h3 className="flex items-center gap-1.5 text-[length:var(--d-destaque)] font-semibold text-primary">
            <FileCheck2 className="h-4 w-4" /> Planilha de carga corrigida
          </h3>
          <p className="leading-snug text-muted-foreground">
            O sistema aplica as correções marcadas numa{" "}
            <b className="text-foreground">cópia da planilha desta carga</b>, pinta cada célula
            alterada com a cor da correção, deixa um comentário com o valor antigo e testa a
            importação antes de liberar o arquivo. A planilha original continua na Auditoria.
          </p>
        </div>
        {plano.arquivoNome && (
          <p className="text-right text-[length:var(--d-rotulo)] leading-snug text-muted-foreground">
            Base: <b className="text-foreground">{plano.arquivoNome}</b>
            {plano.cargaEm && (
              <>
                <br />
                guardada na Auditoria em {new Date(plano.cargaEm).toLocaleDateString("pt-BR")}
              </>
            )}
          </p>
        )}
      </header>

      {plano.itens.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[46rem] tabular-nums">
            <thead className="bg-muted/50 text-left text-[length:var(--d-rotulo)] text-muted-foreground">
              <tr className="h-[var(--d-cab)]">
                <th className="w-10 px-[var(--d-pad)] font-semibold">Usar</th>
                <th className="w-10 font-semibold">Cor</th>
                <th className="px-2 font-semibold">Correção sugerida</th>
                <th className="px-2 font-semibold">Coluna da planilha</th>
                <th className="px-2 font-semibold">Antes → depois</th>
                <th className="w-20 px-[var(--d-pad)] text-right font-semibold">Conexos</th>
              </tr>
            </thead>
            <tbody>
              {plano.itens.map((i) => (
                <LinhaItem
                  key={i.chave}
                  item={i}
                  marcada={!!marcadas[i.chave]}
                  onMarcar={(marcada) =>
                    setMarcadas((anteriores) => ({ ...anteriores, [i.chave]: marcada }))
                  }
                  valor={valores[i.chave]}
                  onValor={(valor) =>
                    setValores((anteriores) => ({ ...anteriores, [i.chave]: valor }))
                  }
                  bloqueada={gerando}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {plano.pendentes.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-dashed bg-muted/30 p-[var(--d-pad)] leading-snug">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
          <div className="grid gap-0.5">
            <b>
              Fica de fora: sem correção segura ({qtd(deFora)} {deFora === 1 ? "conexo" : "conexos"}
              )
            </b>
            <ul className="grid gap-0.5 text-muted-foreground">
              {plano.pendentes.map((pendente) => (
                <li key={pendente.chave}>
                  <b className="text-foreground">
                    {pendente.numero}. {pendente.titulo}
                  </b>{" "}
                  ({qtd(pendente.linhas)}): {pendente.porque}
                </li>
              ))}
            </ul>
            <span className="text-muted-foreground">
              Eles vão listados na aba “Correções” da planilha, como pendentes, sem mexer na carga.
            </span>
          </div>
        </div>
      )}

      {plano.itens.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-muted-foreground">
            <b className="text-foreground">
              {escolhidas.length} de {plano.itens.length}
            </b>{" "}
            {plano.itens.length === 1 ? "correção marcada" : "correções marcadas"} ·{" "}
            <b className="text-foreground">{qtd(conexos)}</b> {conexos === 1 ? "conexo" : "conexos"}{" "}
            · o resto da planilha fica idêntico
          </p>
          <Button
            size="sm"
            data-acao="gerar-carga-corrigida"
            disabled={!escolhidas.length || gerando || enviando}
            onClick={() => void gerar()}
          >
            {gerando || enviando ? <Loader2 className="animate-spin" /> : <FileCheck2 />}
            {geracao?.status === "PRONTA" ? "Gerar de novo" : "Gerar planilha corrigida"}
          </Button>
        </div>
      )}

      {geracao && <ResultadoGeracao g={geracao} />}
    </section>
  );
}

function LinhaItem({
  item: i,
  marcada,
  onMarcar,
  valor,
  onValor,
  bloqueada,
}: {
  item: ItemCarga;
  marcada: boolean;
  onMarcar: (v: boolean) => void;
  valor: string | undefined;
  onValor: (v: string) => void;
  bloqueada: boolean;
}) {
  const id = `cc-${i.chave}`;
  return (
    <tr className={cn("border-t align-middle", !marcada && "text-muted-foreground")}>
      <td className="px-[var(--d-pad)] py-1">
        <Checkbox
          id={id}
          checked={marcada}
          disabled={bloqueada}
          onCheckedChange={(marcado) => onMarcar(marcado === true)}
          aria-label={`Usar a correção ${i.numero}: ${i.titulo}`}
        />
      </td>
      <td className="py-1">
        <Cor cor={i.cor} />
      </td>
      <td className="px-2 py-1 leading-snug">
        <label htmlFor={id} className="cursor-pointer">
          <b>{i.numero}.</b> {i.titulo}
        </label>
        {i.detalhe && (
          <span className="block text-[length:var(--d-rotulo)] text-muted-foreground">
            {i.detalhe}
          </span>
        )}
      </td>
      <td className="px-2 py-1 leading-snug">{i.colunas.join(", ")}</td>
      <td className="px-2 py-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-amber-800 line-through decoration-amber-800/50 dark:text-amber-300">
            {i.antes}
          </span>
          <span aria-hidden>→</span>
          {i.editavel?.tipo === "funcao" ? (
            <Select value={valor} onValueChange={onValor} disabled={!marcada || bloqueada}>
              <SelectTrigger className="h-7 w-56" aria-label="Função que entra na planilha">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {i.editavel.opcoes.map((opcao) => (
                  <SelectItem key={opcao} value={opcao}>
                    {opcao}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : i.editavel?.tipo === "texto" ? (
            <>
              <Input
                className="h-7 w-32"
                value={valor ?? ""}
                maxLength={100}
                disabled={!marcada || bloqueada}
                onChange={(evento) => onValor(evento.target.value)}
                aria-label="Instrumento de Licenciamento que entra na planilha"
              />
              <span className="text-[length:var(--d-rotulo)] text-muted-foreground">
                ou o número real
              </span>
            </>
          ) : (
            <span>{i.depois}</span>
          )}
        </span>
      </td>
      <td className="px-[var(--d-pad)] py-1 text-right">{qtd(i.linhas)}</td>
    </tr>
  );
}

function ResultadoGeracao({ g }: { g: GeracaoCarga }) {
  if (g.status === "GERANDO") {
    const atual = Math.max(
      0,
      g.andamento ? FASES.indexOf(g.andamento.fase as (typeof FASES)[number]) : 0,
    );
    return (
      <div className="grid gap-1 rounded-lg bg-muted/40 p-[var(--d-pad)]" data-geracao="gerando">
        <p className="flex items-center gap-1.5 font-semibold">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Gerando a planilha
          corrigida…
          <span className="font-normal text-muted-foreground">
            pode continuar usando o sistema; leva alguns minutos numa carga grande.
          </span>
        </p>
        <ol className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
          {FASES.map((fase, indice) => {
            const estado = indice < atual ? "feita" : indice === atual ? "atual" : "falta";
            return (
              <li
                key={fase}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2 py-1",
                  estado === "atual" ? "bg-primary/10 ring-1 ring-primary/25" : "bg-background/60",
                  estado === "falta" && "text-muted-foreground",
                )}
              >
                {estado === "feita" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : estado === "atual" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                ) : (
                  <span className="h-3.5 w-3.5 rounded-full ring-1 ring-border" />
                )}
                <span>
                  {fase}
                  {estado === "atual" && g.andamento?.feitas
                    ? ` · ${qtd(g.andamento.feitas)} linhas`
                    : ""}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }
  const resultado = g.resultado;
  if (g.status === "ERRO")
    return (
      <div
        className="grid gap-1 rounded-lg border border-destructive/40 bg-destructive/[0.05] p-[var(--d-pad)]"
        data-geracao="erro"
      >
        <p className="flex items-center gap-1.5 font-semibold text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" /> A planilha corrigida não foi liberada
        </p>
        <p className="text-muted-foreground">{g.mensagem}</p>
        {resultado?.teste.bloqueios.map((bloqueio) => (
          <p key={bloqueio}>• {bloqueio}</p>
        ))}
        {resultado?.teste.divergentes.map((divergente) => (
          <p key={divergente}>• {divergente}</p>
        ))}
      </div>
    );
  if (!resultado) return null;
  return (
    <div
      className="grid gap-[var(--d-gap)] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]"
      data-geracao="pronta"
    >
      <div className="grid gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/[0.07] p-[var(--d-pad)]">
        <p className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> Pronta para importar sem nenhum ajuste
        </p>
        <p className="leading-snug text-muted-foreground">
          {qtd(resultado.celulas)}{" "}
          {resultado.celulas === 1 ? "célula corrigida" : "células corrigidas"} em{" "}
          {qtd(resultado.linhas)} {resultado.linhas === 1 ? "linha" : "linhas"}
          {resultado.pendentes
            ? ` · ${qtd(resultado.pendentes)} conexos pendentes na aba Correções`
            : ""}{" "}
          · gerada por {g.usuarioNome} em {new Date(g.criadoEm).toLocaleString("pt-BR")}
        </p>
        <dl className="grid grid-cols-3 gap-1.5 tabular-nums">
          {[
            ["Linhas lidas no teste", qtd(resultado.teste.linhasLidas)],
            ["Bloqueios", qtd(resultado.teste.bloqueios.length)],
            [
              "Células conferidas",
              `${qtd(resultado.teste.conferidas - resultado.teste.divergentes.length)} de ${qtd(resultado.teste.conferidas)}`,
            ],
          ].map(([rotulo, valor]) => (
            <div key={rotulo} className="rounded-md bg-background/70 px-2 py-1">
              <dt className="text-[length:var(--d-rotulo)] text-muted-foreground">{rotulo}</dt>
              <dd className="font-semibold">{valor}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span className="text-muted-foreground">
            {g.arquivoNome} · {mb(resultado.tamanho)}
          </span>
          <Button size="sm" asChild data-acao="baixar-carga-corrigida">
            <a
              href={`${CAMINHO_PLANILHA_CONFERENCIA}?geracao=${encodeURIComponent(g.id)}`}
              download
            >
              <Download /> Baixar planilha corrigida
            </a>
          </Button>
        </div>
      </div>
      <div className="grid content-start gap-1 rounded-lg border p-[var(--d-pad)] leading-snug">
        <b>Como usar</b>
        <ol className="list-decimal space-y-0.5 pl-4 text-muted-foreground">
          <li>Confira as células coloridas, ou a aba “Correções”, que lista cada mudança.</li>
          <li>Desfaça a carga atual na Auditoria, para não duplicar os conexos.</li>
          <li>Importe a planilha corrigida pela tela de Conexos, como qualquer carga.</li>
          <li>Faça uma conferência nova: os cartões corrigidos devem sumir.</li>
        </ol>
        <p className="text-muted-foreground">
          Leve as mesmas correções ao SharePoint: a próxima extração traz os mesmos erros se eles
          não forem corrigidos lá.
        </p>
      </div>
    </div>
  );
}
