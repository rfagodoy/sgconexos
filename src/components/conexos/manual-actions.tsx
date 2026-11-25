import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { PessoaSelect } from "@/components/ui/entity-select";
import { IncluirPessoaDialog } from "@/components/pessoas/incluir-pessoa-dialog";
import { gerarRateioHerdeiros } from "@/lib/conexos/store";
import { CASAS_PCT, somaPercentuais, validarRateio } from "@/lib/conexos/rateio";
import { pessoasByIds } from "@/lib/pessoas/actions";
import { situacoesPagamentoStore } from "@/lib/lookups/stores";
import { toast } from "@/lib/toast";
import { TIPOS_PESSOA_FISICA } from "@/lib/pessoas/types";
import type { Conexo } from "@/lib/conexos/types";

/**
 * Ações manuais sobre conexos disparadas pela grade.
 *
 * Havia aqui também um `NovoConexoDialog` — criação manual de conexo, inclusive
 * com participante não cadastrado, por nome avulso. Ele estava COMPLETO e nunca
 * era renderizado: a tela importava só o rateio deste arquivo, e não existia
 * caminho na interface para criar um conexo à mão. Conexo nasce da geração a
 * partir do produto ou da importação, e o Rafael confirmou que é assim que deve
 * ser (F3.2 da auditoria).
 */

interface HerdeiroDraft {
  pessoaId?: string;
  percentual: number;
  /** O que está escrito no campo ("33,3333333333"); `percentual` sai dele. */
  texto: string;
}

const LINHAS_INICIAIS: HerdeiroDraft[] = [
  { percentual: 50, texto: "50" },
  { percentual: 50, texto: "50" },
];

/**
 * Texto do campo → percentual. Vírgula decimal, como no resto do sistema; o
 * ponto também vale como decimal aqui (um percentual nunca tem milhar).
 * Inválido vira `NaN`, e `validarRateio` recusa.
 */
function lerPercentual(texto: string): number {
  const limpo = texto.trim().replace(/%/g, "").replace(",", ".");
  if (!/^-?\d*(\.\d*)?$/.test(limpo) || limpo === "" || limpo === ".") return NaN;
  return Number(limpo);
}

/**
 * Rateio para herdeiros (1.4.11). Cada herdeiro é uma PESSOA FÍSICA do cadastro
 * (ou cadastrada aqui mesmo) e vira o favorecido da linha nova, que mantém o
 * Participante (1.4.13); os valores do conexo são divididos pelo percentual
 * dele. As regras ficam em `rateio.ts` e o servidor confere de novo.
 */
export function RateioHerdeirosDialog({
  conexo,
  onClose,
  onConcluido,
}: {
  conexo: Conexo | null;
  onClose: () => void;
  /** IDs criados, na ordem dos herdeiros. */
  onConcluido: (original: Conexo, novosIds: string[]) => void | Promise<void>;
}) {
  const [linhas, setLinhas] = useState<HerdeiroDraft[]>(LINHAS_INICIAIS);
  const [nomeOriginal, setNomeOriginal] = useState("");
  const [incluirNa, setIncluirNa] = useState<number | null>(null);
  const [gerando, setGerando] = useState(false);
  const situacoes = situacoesPagamentoStore.use();

  // Diálogo novo a cada conexo: nada do rateio anterior (ou cancelado) fica.
  useEffect(() => {
    setLinhas(LINHAS_INICIAIS);
    setIncluirNa(null);
    setNomeOriginal("");
    const pid = conexo?.pessoaId;
    if (!pid) return;
    let vivo = true;
    void pessoasByIds({ data: { ids: [pid] } }).then((pessoas) => {
      if (vivo) setNomeOriginal(pessoas[0]?.label ?? "");
    });
    return () => {
      vivo = false;
    };
  }, [conexo]);

  const pago = useMemo(() => {
    const nome =
      situacoes.find((situacao) => situacao.id === conexo?.situacaoPagamentoId)?.nome ?? "";
    return nome.trim().toUpperCase() === "PAGO";
  }, [situacoes, conexo]);

  const erros = validarRateio(linhas, {
    pessoaOriginalId: conexo?.pessoaId,
    originalPago: pago,
  });
  const soma = somaPercentuais(
    linhas.map((linha) => ({
      percentual: Number.isFinite(linha.percentual) ? linha.percentual : 0,
    })),
  );

  const mudar = (i: number, patch: Partial<HerdeiroDraft>) =>
    setLinhas((ls) => ls.map((linha, j) => (j === i ? { ...linha, ...patch } : linha)));

  const submit = async () => {
    if (!conexo || erros.length || gerando) return;
    setGerando(true);
    try {
      const ids = await gerarRateioHerdeiros(
        conexo.id,
        linhas.map((linha) => ({ pessoaId: linha.pessoaId!, percentual: linha.percentual })),
      );
      await onConcluido(conexo, ids);
    } catch (erro) {
      toast.error(
        erro instanceof Error && erro.message ? erro.message : "Não foi possível gerar o rateio.",
      );
    } finally {
      setGerando(false);
    }
  };

  return (
    <>
      <Dialog open={!!conexo} onOpenChange={(aberto) => !aberto && !gerando && onClose()}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Rateio para herdeiros</DialogTitle>
            <DialogDescription>
              Conexo {conexo?.id}
              {nomeOriginal ? ` — ${nomeOriginal}` : ""}. Cada herdeiro gera um conexo novo, como
              Contratado e/ou favorecido, com os valores divididos pelo percentual. O Participante
              continua o mesmo. O conexo original não muda: exclua-o depois de gerar o rateio.
            </DialogDescription>
          </DialogHeader>

          {pago ? (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              Este conexo está com a Situação <strong>Pago</strong>. O rateio criaria um valor a
              pagar novo sobre algo que já foi pago.
            </p>
          ) : (
            <div className="space-y-2">
              {linhas.map((linha, i) => (
                <div key={i} className="grid grid-cols-12 items-end gap-2">
                  <div className="col-span-8">
                    {i === 0 && <Label className="text-xs">Herdeiro</Label>}
                    <div className="flex gap-1">
                      <div className="min-w-0 flex-1">
                        <PessoaSelect
                          value={linha.pessoaId ?? ""}
                          onChange={(escolhida) =>
                            mudar(i, { pessoaId: escolhida === "" ? undefined : escolhida })
                          }
                          placeholder="Buscar no cadastro"
                          tipos={TIPOS_PESSOA_FISICA}
                        />
                      </div>
                      <Button
                        variant="outline"
                        size="icon"
                        title="Cadastrar herdeiro"
                        onClick={() => setIncluirNa(i)}
                      >
                        <UserPlus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="col-span-3">
                    {i === 0 && <Label className="text-xs">%</Label>}
                    {/* Texto, não `type="number"`: o `step` do campo numérico
                        limitava a 2 casas e não aceita vírgula. Até
                        CASAS_PCT (10) casas, como os demais valores (1.4.19). */}
                    <Input
                      type="text"
                      inputMode="decimal"
                      aria-label={`Percentual do herdeiro ${i + 1}`}
                      title={`Até ${CASAS_PCT} casas decimais`}
                      className="text-right tabular-nums"
                      value={linha.texto}
                      onChange={(evento) =>
                        mudar(i, {
                          texto: evento.target.value,
                          percentual: lerPercentual(evento.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="col-span-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={linhas.length <= 1}
                      onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLinhas((ls) => [...ls, { percentual: 0, texto: "" }])}
                >
                  <Plus className="mr-1 h-4 w-4" /> Adicionar herdeiro
                </Button>
                <span
                  className={`text-xs tabular-nums ${
                    soma.cem ? "text-muted-foreground" : "text-destructive"
                  }`}
                >
                  Soma: {soma.texto}%
                </span>
              </div>
              {erros.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-destructive">
                  {erros.map((mensagem) => (
                    <li key={mensagem}>{mensagem}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={onClose} disabled={gerando}>
              Cancelar
            </Button>
            <Button onClick={submit} disabled={erros.length > 0 || gerando}>
              {gerando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Gerar rateio
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <IncluirPessoaDialog
        pedido={
          incluirNa === null
            ? null
            : {
                nome: "",
                tipoInicial: "PF_BRASILEIRA",
                tiposPermitidos: TIPOS_PESSOA_FISICA,
                sapEmailOpcionais: true,
                depois: "Depois, a pessoa entra como herdeira no rateio.",
              }
        }
        onClose={() => setIncluirNa(null)}
        onIncluida={(pessoa) => {
          if (incluirNa !== null) mudar(incluirNa, { pessoaId: pessoa.id });
          setIncluirNa(null);
        }}
      />
    </>
  );
}
