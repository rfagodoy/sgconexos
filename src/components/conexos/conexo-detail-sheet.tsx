import { useEffect, useMemo, useState } from "react";
import { Info } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { updateConexo } from "@/lib/conexos/store";
import type { Conexo } from "@/lib/conexos/types";
import {
  situacoesPagamentoStore,
  tiposSolicitacaoStore,
  origemDespesaStore,
  indicesReajusteStore,
  orcamentoStore,
  funcoesStore,
  moedasStore,
  paisesStore,
} from "@/lib/lookups/stores";
import { usePessoas } from "@/lib/pessoas/store";
import { useProdutos } from "@/lib/produtos/store";
import { useContratos } from "@/lib/contratos/store";
import { buildRow } from "@/lib/conexos/derive";
import { CONEXO_FIELD_SOURCES } from "@/lib/conexos/field-sources";

interface Props {
  conexo: Conexo | null;
  onClose: () => void;
}

const NONE = "__none__";

export function ConexoDetailSheet({ conexo, onClose }: Props) {
  const situacoes = situacoesPagamentoStore.use();
  const tiposSol = tiposSolicitacaoStore.use();
  const origens = origemDespesaStore.use();
  const indices = indicesReajusteStore.use();
  const orcamentos = orcamentoStore.use();
  const funcoes = funcoesStore.use();
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const pessoas = usePessoas();
  const produtos = useProdutos();
  const contratos = useContratos();

  const [form, setForm] = useState<Partial<Conexo>>({});

  useEffect(() => {
    setForm(conexo ?? {});
  }, [conexo]);

  const row = useMemo(() => {
    if (!conexo) return null;
    return buildRow(conexo, {
      produtos, contratos, pessoas, funcoes, moedas, paises,
      orcamentos, indices,
      origemDespesa: origens, tiposSolicitacao: tiposSol, situacoes,
    });
  }, [conexo, produtos, contratos, pessoas, funcoes, moedas, paises, orcamentos, indices, origens, tiposSol, situacoes]);

  if (!conexo || !row) return null;

  const set = <K extends keyof Conexo>(k: K, v: Conexo[K] | undefined) =>
    setForm((p) => ({ ...p, [k]: v }));

  const num = (v: string) => (v === "" ? undefined : Number(v));

  const save = () => {
    updateConexo(conexo.id, form);
    onClose();
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Manutenção do Conexo</SheetTitle>
          <SheetDescription>
            Complemente os dados financeiros e operacionais do registro.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
              Operacional
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Situação">
                <Select
                  value={form.situacaoPagamentoId ?? NONE}
                  onValueChange={(v) => set("situacaoPagamentoId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {situacoes.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Tipo de solicitação">
                <Select
                  value={form.tipoSolicitacaoId ?? NONE}
                  onValueChange={(v) => set("tipoSolicitacaoId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {tiposSol.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Origem da despesa">
                <Select
                  value={form.origemDespesaId ?? NONE}
                  onValueChange={(v) => set("origemDespesaId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {origens.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Orçamento">
                <Select
                  value={form.orcamentoId ?? NONE}
                  onValueChange={(v) => set("orcamentoId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {orcamentos.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Índice de reajuste">
                <Select
                  value={form.indiceReajusteId ?? NONE}
                  onValueChange={(v) => set("indiceReajusteId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {indices.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Número AP">
                <Input value={form.numeroAP ?? ""} onChange={(e) => set("numeroAP", e.target.value)} />
              </Field>
              <Field label="Data solicitação">
                <Input type="date" value={form.dataSolicitacao ?? ""} onChange={(e) => set("dataSolicitacao", e.target.value)} />
              </Field>
              <Field label="Data base (atualização)">
                <Input type="date" value={form.dataBaseAtualizacao ?? ""} onChange={(e) => set("dataBaseAtualizacao", e.target.value)} />
              </Field>
              <Field label="Empresa contratada">
                <Select
                  value={form.empresaContratadaId ?? NONE}
                  onValueChange={(v) => set("empresaContratadaId", v === NONE ? undefined : v)}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {pessoas.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="CNPJ / CPF">
                <Input value={form.cnpjCpf ?? ""} onChange={(e) => set("cnpjCpf", e.target.value)} />
              </Field>
              <Field label="Forma de participação" className="col-span-2">
                <Input value={form.formaParticipacao ?? ""} onChange={(e) => set("formaParticipacao", e.target.value)} />
              </Field>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
              Financeiro
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <NumField label="Base de cálculo" value={form.baseCalculo} on={(v) => set("baseCalculo", v)} />
              <NumField label="Média Criação/Direção" value={form.mediaCriacaoDirecao} on={(v) => set("mediaCriacaoDirecao", v)} />
              <NumField label="% sobre Venda" value={form.percSobreVenda} on={(v) => set("percSobreVenda", v)} />
              <NumField label="% sobre Reexibição" value={form.percSobreReexibicao} on={(v) => set("percSobreReexibicao", v)} />
              <NumField label="% sobre Reexibição (parcial)" value={form.percSobreReexibicaoParcial} on={(v) => set("percSobreReexibicaoParcial", v)} />
              <NumField label="% Calculado" value={form.percCalculado} on={(v) => set("percCalculado", v)} />
              <NumField label="Média últimas 12" value={form.mediaUltimas12} on={(v) => set("mediaUltimas12", v)} />
              <NumField label="Valor retribuição mensal" value={form.valorRetribuicaoMensal} on={(v) => set("valorRetribuicaoMensal", v)} />
              <NumField label="Total a pagar Reexibição" value={form.totalPagarReexibicao} on={(v) => set("totalPagarReexibicao", v)} />
              <NumField label="Total a pagar Venda" value={form.totalPagarVenda} on={(v) => set("totalPagarVenda", v)} />
              <NumField label="Valor pago" value={form.valorPago} on={(v) => set("valorPago", v)} />
              <NumField label="Valor atualizado – Reexibição" value={form.valorAtualizadoReexibicao} on={(v) => set("valorAtualizadoReexibicao", v)} />
              <NumField label="Valor atualizado – Venda" value={form.valorAtualizadoVenda} on={(v) => set("valorAtualizadoVenda", v)} />
              <NumField label="DC Bruto" value={form.dcBruto} on={(v) => set("dcBruto", v)} />
              <NumField label="DC Pagos" value={form.dcPagos} on={(v) => set("dcPagos", v)} />
              <Field label="DC em aberto até">
                <Input type="date" value={form.dcAbertoAte ?? ""} onChange={(e) => set("dcAbertoAte", e.target.value)} />
              </Field>
            </div>
          </section>

          <section className="space-y-2">
            <Label className="text-xs">Observações</Label>
            <Textarea
              rows={3}
              value={form.observacoes ?? ""}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </section>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );

  function NumField({
    label,
    value,
    on,
  }: {
    label: string;
    value: number | undefined;
    on: (v: number | undefined) => void;
  }) {
    return (
      <Field label={label}>
        <Input
          type="number"
          step="0.01"
          value={value ?? ""}
          onChange={(e) => on(num(e.target.value))}
        />
      </Field>
    );
  }
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <Label className="text-xs">{label}</Label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
