import { useEffect, useState } from "react";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { ArrowRight, Check, Lock, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PessoaSelect } from "@/components/ui/entity-select";
import type { Densidade } from "@/lib/densidade";
import { TIPOS_PESSOA_FISICA } from "@/lib/pessoas/types";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  encerrarRegraTroca,
  historicoTrocaParticipante,
  previaTrocaParticipante,
  trocarParticipanteDosConexos,
} from "@/lib/conexos/troca-participante-actions";
import {
  CANAIS_TROCA,
  MOTIVOS_DA_TELA,
  MOTIVOS_TROCA,
  NOME_DO_ALVO,
  type AlvoTroca,
  type CanalTroca,
} from "@/lib/conexos/troca-participante-entradas";
import type { HistoricoTroca, LinhaPrevia } from "@/lib/conexos/troca-participante";

/**
 * Troca do participante (1.3.0) ou do contratado e/ou favorecido (1.4.13) de um
 * ou mais conexos: cessão de direitos, herança, correção. Muda só os conexos — o
 * cadastro das pessoas e os contratos não são tocados. Ver
 * `troca-participante.ts`.
 */

/** "2024-03-02" → "02/03/2024"; o resto, como veio. */
const dataBR = (iso: string | null) =>
  iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : "";

const quandoBR = (iso: string) => {
  const data = new Date(iso);
  return Number.isNaN(data.getTime())
    ? iso
    : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
};

const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : String(erro));

/**
 * "Vitor Hugo Azevedo Cardoso" → "VC": primeira e última inicial. Só das
 * palavras com letra: "12460 - REDE RECORD … SA" → "RS", e não "1S".
 */
const iniciais = (nome: string | null | undefined) => {
  const palavras = (nome ?? "")
    .split(/\s+/)
    .map((palavra) => palavra.replace(/[^\p{L}]/gu, ""))
    .filter(Boolean);
  if (!palavras.length) return "?";
  return (
    palavras[0][0] + (palavras.length > 1 ? palavras[palavras.length - 1][0] : "")
  ).toUpperCase();
};

const plural = (quantidade: number, um: string, varios: string) =>
  `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? um : varios}`;

/** Selo verde/âmbar/neutro da situação de cada conexo e do resumo. */
const SELO = {
  troca:
    "border-transparent bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  pago: "border-transparent bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  neutro: "border-transparent bg-muted text-muted-foreground",
} as const;

/** "SAI" / "ENTRA" sobre o nome. */
const ROTULO_PESSOA = "text-[10.5px] font-bold uppercase tracking-[0.05em]";

/** Avatar com as iniciais; acompanha a altura da linha da densidade. */
function Avatar({ nome, destaque }: { nome: string | null | undefined; destaque?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-[calc(var(--d-linha)+6px)] shrink-0 items-center justify-center rounded-full text-[length:var(--d-rotulo)] font-semibold",
        destaque ? "bg-primary text-primary-foreground" : "bg-muted text-foreground/70",
      )}
    >
      {iniciais(nome)}
    </span>
  );
}

export interface PedidoTroca {
  conexoIds: string[];
  /** Sem isto, é o Participante. */
  alvo?: AlvoTroca;
  /** Pessoa já escolhida (pela célula); ausente no lote, que escolhe aqui. */
  pessoaId?: string;
  pessoaNome?: string;
}

export function TrocarParticipanteDialog({
  pedido,
  onClose,
  onTrocado,
  onIncluirPessoa,
  densidade = "compacta",
}: {
  pedido: PedidoTroca | null;
  onClose: () => void;
  onTrocado: () => void;
  /**
   * "Incluir nova pessoa" (1.4.0): fecha esta janela, abre o cadastro e, ao
   * salvar, a troca volta já com a pessoa nova. Sem a permissão, não aparece.
   */
  onIncluirPessoa?: (conexoIds: string[], alvo: AlvoTroca) => void;
  /**
   * A densidade da grade de onde a troca foi aberta (1.4.1): o diálogo segue a
   * escala `--d-*` como as Conferências, em vez de um tamanho próprio.
   */
  densidade?: Densidade;
}) {
  const [linhas, setLinhas] = useState<LinhaPrevia[] | null>(null);
  const [pessoaId, setPessoaId] = useState("");
  const [pessoaNome, setPessoaNome] = useState<string | undefined>(undefined);
  const [motivo, setMotivo] = useState<(typeof MOTIVOS_DA_TELA)[number]>("CESSAO");
  const [descricao, setDescricao] = useState("");
  const [incluirPagos, setIncluirPagos] = useState(false);
  const [conexosFuturos, setConexosFuturos] = useState(false);
  const [gravando, setGravando] = useState(false);
  const alvo: AlvoTroca = pedido?.alvo ?? "PARTICIPANTE";
  const nomeDoAlvo = NOME_DO_ALVO[alvo];
  const nomeMinusculo = alvo === "PARTICIPANTE" ? "participante" : "contratado";

  useEffect(() => {
    if (!pedido) return;
    setLinhas(null);
    setPessoaId(pedido.pessoaId ?? "");
    setPessoaNome(pedido.pessoaNome);
    setMotivo("CESSAO");
    setDescricao("");
    setIncluirPagos(false);
    setConexosFuturos(false);
    let vivo = true;
    previaTrocaParticipante({ data: { conexoIds: pedido.conexoIds, alvo } })
      .then((recebidas) => vivo && setLinhas(recebidas))
      .catch((erro) => {
        toast.error(`Não foi possível ler os conexos: ${mensagemDe(erro)}`);
        onClose();
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedido]);

  const pagos = linhas?.filter((linha) => linha.pago).length ?? 0;
  const alcancados = (linhas ?? []).filter(
    (linha) => (incluirPagos || !linha.pago) && linha.pessoaId !== pessoaId,
  ).length;
  const atuais = [...new Set((linhas ?? []).map((linha) => linha.participante))];
  const obras = [...new Set((linhas ?? []).map((linha) => linha.obra))];
  const iguais = (linhas ?? []).filter((linha) => !!pessoaId && linha.pessoaId === pessoaId).length;
  const pagosFora = incluirPagos ? 0 : pagos;
  const faltaDescricao = motivo === "OUTRO" && !descricao.trim();
  const podeGravar = !!linhas && !!pessoaId && alcancados > 0 && !faltaDescricao && !gravando;

  const gravar = async () => {
    if (!pedido || !podeGravar) return;
    setGravando(true);
    try {
      const resultado = await trocarParticipanteDosConexos({
        data: {
          conexoIds: pedido.conexoIds,
          alvo,
          pessoaId,
          motivo,
          descricao: motivo === "OUTRO" ? descricao.trim() : undefined,
          incluirPagos,
          conexosFuturos,
        },
      });
      const extras = [
        resultado.pagosFora ? `${resultado.pagosFora} pago(s) ficaram fora` : "",
        resultado.regras ? "vale também para conexos futuros" : "",
      ].filter(Boolean);
      toast.success(
        `${nomeDoAlvo} trocado em ${resultado.trocados.toLocaleString("pt-BR")} conexo(s)` +
          (extras.length ? ` — ${extras.join("; ")}.` : "."),
      );
      onTrocado();
      onClose();
    } catch (erro) {
      toast.error(`A troca não foi gravada: ${mensagemDe(erro)}`);
    } finally {
      setGravando(false);
    }
  };

  const quantidade = pedido?.conexoIds.length ?? 0;
  const de = atuais.length === 1 ? atuais[0] || "—" : null;
  const contexto =
    quantidade === 1
      ? `Conexo ${pedido?.conexoIds[0] ?? ""}`
      : plural(quantidade, "conexo", "conexos");
  const daObra =
    obras.length === 1 ? ` · ${obras[0]}` : obras.length > 1 ? ` · ${obras.length} obras` : "";

  // A frase do rodapé diz o que vai acontecer — ou por que ainda não dá.
  const resumo =
    linhas === null ? (
      "Lendo os conexos…"
    ) : !pessoaId ? (
      "Escolha quem entra no lugar."
    ) : alcancados === 0 && pagosFora > 0 ? (
      <>
        Nenhum conexo será trocado:{" "}
        {pagos === linhas.length ? "são todos pagos" : "os que sobram são pagos"}. Ligue “Trocar
        também” para incluir.
      </>
    ) : alcancados === 0 ? (
      "Todos já estão com esta pessoa."
    ) : faltaDescricao ? (
      "Descreva o motivo da troca."
    ) : (
      <>
        <b className="text-foreground">{plural(alcancados, "conexo", "conexos")}</b>{" "}
        {alcancados === 1 ? "passa" : "passam"} {de ? `de ${de} ` : ""}para{" "}
        {pessoaNome ?? "a pessoa escolhida"}, por {MOTIVOS_TROCA[motivo].toLowerCase()}.
      </>
    );

  return (
    <Dialog open={!!pedido} onOpenChange={(aberto) => !aberto && !gravando && onClose()}>
      <DialogContent className="sm:max-w-2xl" data-densidade={densidade}>
        <DialogHeader>
          <DialogTitle>
            {alvo === "PARTICIPANTE" ? "Trocar participante" : "Trocar contratado e/ou favorecido"}
          </DialogTitle>
          <DialogDescription>
            {contexto}
            {daObra}.{" "}
            {alvo === "PARTICIPANTE"
              ? "O cadastro das pessoas não muda."
              : "O contrato e o cadastro das pessoas não mudam."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-[calc(var(--d-gap)*2)] text-[length:var(--d-texto)]">
          {/* Sai → Entra */}
          <div className="grid grid-cols-[minmax(0,1fr)_24px_minmax(0,1fr)] items-start gap-[var(--d-gap)]">
            <div className="flex items-center gap-[var(--d-gap)] rounded-lg border bg-muted/60 p-[var(--d-pad)]">
              <Avatar nome={de ?? String(atuais.length)} />
              <div className="flex min-w-0 flex-col">
                <span className={cn(ROTULO_PESSOA, "text-muted-foreground")}>Sai</span>
                <span className="truncate text-[length:var(--d-destaque)] font-semibold">
                  {linhas === null ? "…" : (de ?? `${atuais.length} ${nomeMinusculo}s diferentes`)}
                </span>
              </div>
            </div>
            <ArrowRight
              className="mt-[calc(var(--d-pad)+var(--d-linha)/2-6px)] size-[18px] justify-self-center text-primary"
              aria-hidden
            />
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-[var(--d-gap)] rounded-lg border-[1.5px] border-primary bg-background p-[var(--d-pad)] focus-within:ring-2 focus-within:ring-ring/60">
                <Avatar nome={pessoaId ? pessoaNome : undefined} destaque={!!pessoaId} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <Label htmlFor="troca-pessoa" className={cn(ROTULO_PESSOA, "text-primary")}>
                    Entra
                  </Label>
                  <PessoaSelect
                    id="troca-pessoa"
                    value={pessoaId}
                    initialLabel={pedido?.pessoaNome}
                    onChange={setPessoaId}
                    onLabelChange={setPessoaNome}
                    placeholder="Escolha a pessoa"
                    // Participante só pode ser pessoa física (1.4.15), por qualquer caminho que
                    // abra esta janela. O Contratado aceita todos os tipos de cadastro.
                    tipos={alvo === "PARTICIPANTE" ? TIPOS_PESSOA_FISICA : undefined}
                    className="h-auto border-0 bg-transparent px-0 py-0 text-[length:var(--d-destaque)] font-semibold focus:ring-0 focus:ring-offset-0"
                  />
                </div>
              </div>
              {onIncluirPessoa && pedido && (
                <button
                  type="button"
                  className="flex items-center gap-1 self-start text-[length:var(--d-rotulo)] font-medium text-primary hover:underline"
                  onClick={() => onIncluirPessoa(pedido.conexoIds, alvo)}
                >
                  <Plus className="size-3" aria-hidden /> Incluir nova pessoa
                </button>
              )}
            </div>
          </div>

          {/* Motivo: o mesmo controle em pílula do seletor de densidade */}
          <div className="flex flex-col gap-[var(--d-gap)]">
            <span id="troca-motivo" className="text-[length:var(--d-rotulo)] font-semibold">
              Motivo da troca <span className="text-destructive">*</span>
            </span>
            <RadioGroupPrimitive.Root
              aria-labelledby="troca-motivo"
              value={motivo}
              onValueChange={(valor) => setMotivo(valor as (typeof MOTIVOS_DA_TELA)[number])}
              className="flex h-[26px] items-center gap-0.5 self-start rounded-full bg-muted p-0.5"
            >
              {MOTIVOS_DA_TELA.map((opcao) => (
                <RadioGroupPrimitive.Item
                  key={opcao}
                  value={opcao}
                  className={cn(
                    "h-[22px] cursor-pointer whitespace-nowrap rounded-full px-2.5 text-[length:var(--d-texto)] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    motivo === opcao && "bg-background font-semibold text-primary shadow-sm",
                  )}
                >
                  {MOTIVOS_TROCA[opcao]}
                </RadioGroupPrimitive.Item>
              ))}
            </RadioGroupPrimitive.Root>
            {motivo === "OUTRO" && (
              <div className="flex flex-col gap-1">
                <Label htmlFor="troca-descricao" className="text-[length:var(--d-rotulo)]">
                  Descrição do motivo <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="troca-descricao"
                  value={descricao}
                  maxLength={500}
                  onChange={(evento) => setDescricao(evento.target.value)}
                  placeholder="Descreva o motivo"
                />
              </div>
            )}
          </div>

          {/* Conexos */}
          {linhas && (
            <div className="flex flex-col gap-[var(--d-gap)]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="flex-1 text-[length:var(--d-rotulo)] font-semibold">Conexos</span>
                {!!pessoaId && (
                  <Badge className={SELO.troca}>
                    {plural(alcancados, "será trocado", "serão trocados")}
                  </Badge>
                )}
                {pagosFora > 0 && (
                  <Badge className={SELO.pago}>
                    {plural(pagosFora, "pago fica", "pagos ficam")}
                  </Badge>
                )}
                {iguais > 0 && (
                  <Badge className={SELO.neutro}>
                    {plural(iguais, "já é desta pessoa", "já são desta pessoa")}
                  </Badge>
                )}
              </div>
              <div className="overflow-hidden rounded-lg border bg-background">
                <div className="max-h-[calc(var(--d-linha)*8+var(--d-cab))] overflow-auto">
                  <table className="w-full border-collapse">
                    <thead className="sticky top-0 bg-muted text-left text-[length:var(--d-rotulo)] text-muted-foreground">
                      <tr className="h-[var(--d-cab)]">
                        <th className="w-[70px] px-[var(--d-pad)] font-semibold">Conexo</th>
                        <th className="px-[var(--d-pad)] font-semibold">Obra · origem</th>
                        {!de && (
                          <th className="px-[var(--d-pad)] font-semibold">
                            {alvo === "PARTICIPANTE" ? "Participante hoje" : "Contratado hoje"}
                          </th>
                        )}
                        <th className="w-[170px] px-[var(--d-pad)] font-semibold">Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linhas.map((linha) => {
                        const fica = linha.pago && !incluirPagos;
                        const igual = !!pessoaId && linha.pessoaId === pessoaId;
                        return (
                          <tr
                            key={linha.id}
                            className={cn(
                              "h-[var(--d-linha)] border-t",
                              fica && "bg-amber-50/60 dark:bg-amber-950/20",
                            )}
                          >
                            <td className="px-[var(--d-pad)] py-0.5">{linha.id}</td>
                            <td className="px-[var(--d-pad)] py-0.5">
                              {linha.obra} · {linha.origem === "VENDA" ? "Venda" : "Reexibição"}
                              {linha.dataReexibicao ? ` ${dataBR(linha.dataReexibicao)}` : ""}
                            </td>
                            {!de && (
                              <td className="px-[var(--d-pad)] py-0.5">
                                {linha.participante || "—"}
                              </td>
                            )}
                            <td className="px-[var(--d-pad)] py-0.5">
                              {fica ? (
                                <Badge className={cn(SELO.pago, "gap-1")}>
                                  <Lock className="size-2.5" aria-hidden /> Pago · fica como está
                                </Badge>
                              ) : igual ? (
                                <Badge className={SELO.neutro}>Já é esta pessoa</Badge>
                              ) : pessoaId ? (
                                <Badge className={cn(SELO.troca, "gap-1")}>
                                  <Check className="size-2.5" aria-hidden /> Será trocado
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {pagos > 0 && (
                  <label className="flex cursor-pointer items-center gap-[var(--d-pad)] border-t bg-muted/60 p-[var(--d-pad)]">
                    <Switch checked={incluirPagos} onCheckedChange={setIncluirPagos} />
                    <span className="flex flex-col">
                      <span className="font-medium">
                        Trocar também{" "}
                        {pagos === 1 ? "o conexo já pago" : `os ${pagos} conexos já pagos`}
                      </span>
                      <span className="text-[length:var(--d-rotulo)] text-muted-foreground">
                        O conexo pago passa a mostrar a pessoa nova, com os dados do pagamento
                        antigo. Quem era antes fica no histórico. Use para corrigir um lançamento na
                        pessoa errada.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Conexos futuros: uma opção, não um alerta */}
          <label className="flex cursor-pointer items-center gap-[var(--d-pad)] rounded-lg border bg-background p-[var(--d-pad)]">
            <Switch checked={conexosFuturos} onCheckedChange={setConexosFuturos} />
            <span className="flex flex-col">
              <span className="font-medium">Valer também para os conexos futuros desta obra</span>
              <span className="text-[length:var(--d-rotulo)] text-muted-foreground">
                {de && de !== "—" && pessoaNome
                  ? `Uma reexibição nova com ${de} já nasce com ${pessoaNome}.`
                  : `Um conexo novo da obra com o ${nomeMinusculo} de hoje já nasce com a pessoa escolhida.`}
              </span>
            </span>
          </label>
        </div>

        <DialogFooter className="items-center gap-2 border-t pt-3 sm:justify-between sm:space-x-0">
          <p className="flex-1 text-[length:var(--d-texto)] text-foreground/80" aria-live="polite">
            {resumo}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={gravando}>
              Cancelar
            </Button>
            <Button onClick={gravar} disabled={!podeGravar}>
              {gravando
                ? "Trocando…"
                : alcancados > 0
                  ? `Trocar ${plural(alcancados, "conexo", "conexos")}`
                  : `Trocar ${nomeMinusculo}`}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** O histórico das trocas de um conexo e as regras de conexos futuros da obra. */
export function HistoricoParticipanteDialog({
  conexoId,
  alvo = "PARTICIPANTE",
  podeEditar,
  onClose,
}: {
  conexoId: string | null;
  alvo?: AlvoTroca;
  podeEditar: boolean;
  onClose: () => void;
}) {
  const [historico, setHistorico] = useState<HistoricoTroca | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!conexoId) return;
    setHistorico(null);
    let vivo = true;
    historicoTrocaParticipante({ data: { conexoId, alvo } })
      .then((resposta) => vivo && setHistorico(resposta))
      .catch((erro) => toast.error(`Não foi possível ler o histórico: ${mensagemDe(erro)}`));
    return () => {
      vivo = false;
    };
  }, [conexoId, alvo, versao]);

  const encerrar = async (regraId: string) => {
    try {
      await encerrarRegraTroca({ data: { regraId } });
      toast.success("Regra encerrada. As trocas já feitas continuam.");
      setVersao((anterior) => anterior + 1);
    } catch (erro) {
      toast.error(`Não foi possível encerrar: ${mensagemDe(erro)}`);
    }
  };

  return (
    <Dialog open={!!conexoId} onOpenChange={(aberto) => !aberto && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Histórico do {alvo === "PARTICIPANTE" ? "participante" : "contratado"} · conexo{" "}
            {conexoId}
          </DialogTitle>
          <DialogDescription>
            {historico
              ? `${historico.obra} · ${alvo === "PARTICIPANTE" ? "participante" : "contratado"} hoje: ${historico.participante || "—"}` +
                (historico.original && historico.original !== historico.participante
                  ? ` · original: ${historico.original}`
                  : "")
              : "Lendo…"}
          </DialogDescription>
        </DialogHeader>

        {historico && (
          <div className="space-y-4 text-sm">
            {historico.trocas.length === 0 ? (
              <p className="text-muted-foreground">
                Este conexo nunca teve o {alvo === "PARTICIPANTE" ? "participante" : "contratado"}{" "}
                trocado.
              </p>
            ) : (
              <ol className="space-y-3">
                {historico.trocas.map((troca) => (
                  <li key={troca.id} className="border-l-2 border-primary/40 pl-3">
                    <div className="text-xs text-muted-foreground">
                      {quandoBR(troca.quando)} · {troca.quem} · pela{" "}
                      {CANAIS_TROCA[troca.canal as CanalTroca] ?? troca.canal}
                    </div>
                    <div className="font-medium">
                      {troca.de} → {troca.para}
                    </div>
                    <div>
                      Motivo: {troca.motivo}
                      {troca.descricao ? ` — ${troca.descricao}` : ""}
                    </div>
                  </li>
                ))}
              </ol>
            )}

            {historico.regras.length > 0 && (
              <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
                <div className="font-medium">Regra da obra em vigor</div>
                {historico.regras.map((regra) => (
                  <div key={regra.id} className="flex items-start justify-between gap-3">
                    <span>
                      Conexos novos de {regra.de} nesta obra nascem com <b>{regra.para}</b> (
                      {regra.motivo}, desde {quandoBR(regra.quando)}, por {regra.quem}).
                    </span>
                    {podeEditar && (
                      <Button size="sm" variant="outline" onClick={() => void encerrar(regra.id)}>
                        Encerrar
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
