import { useEffect, useMemo, useState } from "react";
import { Info, Calculator, Lock, GitBranch, AlertTriangle } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { updateConexo, gerarComplemento } from "@/lib/conexos/store";
import type { Conexo } from "@/lib/conexos/types";
import { BASE_CALCULO_LABEL, type BaseCalculoTipo, type CalcResult } from "@/lib/conexos/calc";


import {
  situacoesPagamentoStore,
  tiposSolicitacaoStore,
  origemDespesaStore,
  indicesReajusteStore,
  orcamentoStore,
  funcoesStore,
  moedasStore,
  paisesStore,
  tiposObraStore,
} from "@/lib/lookups/stores";
import { usePessoas } from "@/lib/pessoas/store";
import { useProdutos } from "@/lib/produtos/store";
import { useContratos } from "@/lib/contratos/store";
import { buildRow } from "@/lib/conexos/derive";
import { CONEXO_FIELD_SOURCES } from "@/lib/conexos/field-sources";
import { useColumnsConfig, type CustomColumn } from "@/lib/conexos/custom-columns";
import { Checkbox } from "@/components/ui/checkbox";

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
  const tiposObra = tiposObraStore.use();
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
      produtos, contratos, pessoas, funcoes, tiposObra, moedas, paises,
      orcamentos, indices,
      origemDespesa: origens, tiposSolicitacao: tiposSol, situacoes,
    });
  }, [conexo, produtos, contratos, pessoas, funcoes, tiposObra, moedas, paises, orcamentos, indices, origens, tiposSol, situacoes]);

  if (!conexo || !row) return null;

  const bloqueado = row.bloqueado;

  // Detecta impacto financeiro: compara totais persistidos com os recém-calculados.
  const totaisRecalc = {
    totalPagarReexibicao: row._calc.totalReexibicao.value,
    totalPagarVenda: row._calc.totalVenda.value,
  };
  const totaisAtuais = {
    totalPagarReexibicao: conexo.totalPagarReexibicao ?? null,
    totalPagarVenda: conexo.totalPagarVenda ?? null,
  };
  const diffReex =
    (totaisRecalc.totalPagarReexibicao ?? 0) -
    (totaisAtuais.totalPagarReexibicao ?? 0);
  const diffVenda =
    (totaisRecalc.totalPagarVenda ?? 0) -
    (totaisAtuais.totalPagarVenda ?? 0);
  const temImpacto =
    bloqueado && (Math.abs(diffReex) > 0.005 || Math.abs(diffVenda) > 0.005);

  const set = <K extends keyof Conexo>(k: K, v: Conexo[K] | undefined) =>
    setForm((p) => ({ ...p, [k]: v }));

  const num = (v: string) => (v === "" ? undefined : Number(v));

  const save = () => {
    updateConexo(conexo.id, form);
    onClose();
  };

  const handleGerarComplemento = () => {
    const motivo =
      window.prompt(
        "Descreva o motivo da geração do complemento (ex.: ajuste de % sobre venda, recálculo de base):",
        "Recálculo após alteração contratual/financeira.",
      ) ?? "Recálculo após alteração contratual/financeira.";
    gerarComplemento(
      conexo,
      {
        totalPagarReexibicao: diffReex,
        totalPagarVenda: diffVenda,
        observacoes: `Complemento de ${conexo.id}. ${motivo}`,
      },
      motivo,
    );
    onClose();
  };


  const fmtBR = (s: string | null | undefined) => {
    if (!s) return "—";
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleDateString("pt-BR");
  };

  const viewItems: Array<{ id: string; label: string; value: string }> = [
    { id: "id", label: "ID", value: row.id },
    { id: "origemLabel", label: "Origem", value: row.origemLabel },
    { id: "origemUnificada", label: "Origem unificada", value: row.origemUnificada },
    { id: "produto", label: "Produto", value: row.produto || "—" },
    { id: "participante", label: "Participante", value: row.participante || "—" },
    { id: "formaParticipacao", label: "Forma de participação", value: row.formaParticipacao || "—" },
    { id: "cliente", label: "Contratante", value: row.cliente || "—" },
    { id: "numeroContrato", label: "Nº contrato", value: row.numeroContrato || "—" },
    { id: "numeroContratoSUse", label: "Nº contrato (sUse)", value: row.numeroContratoSUse || "—" },
    { id: "dataAssinatura", label: "Data de assinatura", value: fmtBR(row.dataAssinatura) },
    { id: "moeda", label: "Moeda", value: row.moeda || "—" },
    { id: "paisOrigem", label: "País de origem", value: row.paisOrigem || "—" },
    { id: "descritivoOrcamento", label: "Descritivo orçamento", value: row.descritivoOrcamento || "—" },
    { id: "dataReexibicao", label: "Data da reexibição", value: fmtBR(row.dataReexibicao) },
    { id: "capitulosReexibidos", label: "Capítulos reexibidos", value: row.capitulosReexibidos != null ? String(row.capitulosReexibidos) : "—" },
    { id: "dataFimGravacao", label: "Data final da gravação", value: fmtBR(row.dataFimGravacao) },
    { id: "numeroCapitulos", label: "Número de capítulos", value: row.numeroCapitulos != null ? String(row.numeroCapitulos) : "—" },
  ];

  return (
    <TooltipProvider delayDuration={150}>
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Conexo · {row.origemUnificada}</SheetTitle>
          <SheetDescription>
            Visualização detalhada dos dados preenchidos automaticamente e manutenção dos campos operacionais/financeiros.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-5">
          {bloqueado && (
            <Alert className="border-amber-500/60 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <Lock className="h-4 w-4" />
              <AlertTitle className="text-sm">Registro bloqueado para recálculo</AlertTitle>
              <AlertDescription className="text-xs">
                Este conexo está como <strong>Pago</strong> (ou marcado como bloqueado).
                Alterações em contrato, produto, elenco ou bases financeiras{" "}
                <strong>não</strong> modificam este registro. Diferenças devem ser
                lançadas como <strong>complemento</strong>.
              </AlertDescription>
            </Alert>
          )}

          {conexo.complementoDeId && (
            <Alert className="border-sky-500/60 bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
              <GitBranch className="h-4 w-4" />
              <AlertTitle className="text-sm">Conexo complementar</AlertTitle>
              <AlertDescription className="text-xs">
                Complemento do conexo <code>{conexo.complementoDeId}</code>.
                {conexo.motivoComplemento && (
                  <> Motivo: <em>{conexo.motivoComplemento}</em></>
                )}
              </AlertDescription>
            </Alert>
          )}

          {temImpacto && (
            <Alert className="border-destructive/60 bg-destructive/10">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              <AlertTitle className="text-sm text-destructive">Impacto financeiro detectado</AlertTitle>
              <AlertDescription className="text-xs">
                As fontes de dados foram alteradas após o pagamento. Diferenças:
                <ul className="mt-1 list-disc pl-4 tabular-nums">
                  {Math.abs(diffReex) > 0.005 && (
                    <li>Reexibição: {diffReex.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</li>
                  )}
                  {Math.abs(diffVenda) > 0.005 && (
                    <li>Venda: {diffVenda.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</li>
                  )}
                </ul>
                <div className="mt-2">
                  <Button size="sm" variant="destructive" onClick={handleGerarComplemento}>
                    Gerar conexo complementar
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}


          <section className="space-y-2 rounded-md border bg-muted/30 p-3">
            <h3 className="flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground">
              View detalhada (preenchimento automático)
              <Info className="h-3 w-3" />
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              {viewItems.map((it) => (
                <div key={it.id} className="flex items-baseline gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <dt className="cursor-help text-muted-foreground underline decoration-dotted underline-offset-2">
                        {it.label}:
                      </dt>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs text-xs">
                      Fonte: {CONEXO_FIELD_SOURCES[it.id] ?? "—"}
                    </TooltipContent>
                  </Tooltip>
                  <dd className="font-medium">{it.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3">
            <h3 className="flex items-center gap-1 text-xs font-semibold uppercase text-primary">
              <Calculator className="h-3 w-3" /> Cálculos automáticos
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Valores derivados em tempo real das fontes de dados. Edite os campos
              abaixo (% sobre venda, retribuições, etc.) e os resultados são recalculados.
            </p>
            <dl className="grid grid-cols-1 gap-2 text-xs">
              <CalcRow label="% Calculado" r={row._calc.percCalculado} fmt="ratio" />
              <CalcRow label="Valor a pagar – Venda (Elenco)" r={row._calc.vendaElenco} fmt="money" />
              <CalcRow label="Valor a pagar – Venda (Dir/Criação)" r={row._calc.vendaDirCriacao} fmt="money" />
              <CalcRow label="Total a pagar – Venda" r={row._calc.totalVenda} fmt="money" highlight />
              <CalcRow label="Valor a pagar – Reexibição (Elenco)" r={row._calc.reexibicaoElenco} fmt="money" />
              <CalcRow label="Valor a pagar – Reexibição (Dir/Criação)" r={row._calc.reexibicaoDirCriacao} fmt="money" />
              <CalcRow label="Total a pagar – Reexibição" r={row._calc.totalReexibicao} fmt="money" highlight />
            </dl>
          </section>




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
              <Field label="Base de cálculo (Reexibição)" className="col-span-2">
                <Select
                  value={form.baseCalculoTipo ?? NONE}
                  onValueChange={(v) => set("baseCalculoTipo", v === NONE ? undefined : (v as BaseCalculoTipo))}
                >
                  <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {(Object.keys(BASE_CALCULO_LABEL) as BaseCalculoTipo[]).map((k) => (
                      <SelectItem key={k} value={k}>{BASE_CALCULO_LABEL[k]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <NumField label="Base de cálculo (valor)" value={form.baseCalculo} on={(v) => set("baseCalculo", v)} />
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

          <CustomFieldsSection
            form={form}
            onChange={(tech, value) => {
              setForm((p) => ({
                ...p,
                customFields: { ...(p.customFields ?? {}), [tech]: value ?? null },
              }));
            }}
          />

          <section className="space-y-2">
            <Label className="text-xs">Observações</Label>
            <Textarea
              rows={3}
              value={form.observacoes ?? ""}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </section>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            {bloqueado && (
              <span className="mr-auto text-xs text-amber-700 dark:text-amber-300">
                <Lock className="mr-1 inline h-3 w-3" />
                Edição em registro pago será confirmada com aviso. Para alterar
                valores, prefira gerar um complemento.
              </span>
            )}
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button
              onClick={() => {
                if (
                  bloqueado &&
                  !window.confirm(
                    "Este conexo está marcado como PAGO. Salvar pode contaminar o histórico financeiro. Recomenda-se gerar um complemento. Deseja salvar mesmo assim?",
                  )
                )
                  return;
                save();
              }}
            >
              Salvar
            </Button>
          </div>

        </div>
      </SheetContent>
    </Sheet>
    </TooltipProvider>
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

function CalcRow({
  label,
  r,
  fmt,
  highlight,
}: {
  label: string;
  r: CalcResult;
  fmt: "money" | "ratio";
  highlight?: boolean;
}) {
  const value =
    r.value == null
      ? "—"
      : fmt === "money"
        ? r.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
        : r.value.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return (
    <div className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${highlight ? "bg-primary/10 font-semibold" : "bg-background/60"}`}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="cursor-help text-muted-foreground underline decoration-dotted underline-offset-2">
            {label}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">
          <strong>Memória de cálculo:</strong> {r.memoria}
        </TooltipContent>
      </Tooltip>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function CustomFieldsSection({
  form,
  onChange,
}: {
  form: Partial<Conexo>;
  onChange: (technicalName: string, value: string | number | boolean | null | undefined) => void;
}) {
  const cfg = useColumnsConfig();
  // Renderiza campos cuja entidade é "MANUTENCAO_CONEXOS" (campos sem cadastro
  // vinculado). Campos vinculados a outras entidades aparecem nas respectivas
  // telas de cadastro — aqui ficam apenas os que pertencem à manutenção.
  const fields = cfg.custom.filter((c) => c.visible && c.entidade === "MANUTENCAO_CONEXOS");
  if (fields.length === 0) return null;

  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold uppercase text-muted-foreground">
        Campos customizados
      </h3>
      <div className="grid grid-cols-2 gap-3">
        {fields.map((f) => (
          <CustomFieldInput
            key={f.id}
            column={f}
            value={form.customFields?.[f.technicalName]}
            onChange={(v) => onChange(f.technicalName, v)}
          />
        ))}
      </div>
    </section>
  );
}

function CustomFieldInput({
  column,
  value,
  onChange,
}: {
  column: CustomColumn;
  value: string | number | boolean | null | undefined;
  onChange: (v: string | number | boolean | null | undefined) => void;
}) {
  const label = column.label;
  const maxLength = column.maxLength;
  switch (column.type) {
    case "checkbox":
      return (
        <div className="col-span-2 flex items-center gap-2 rounded-md border p-2">
          <Checkbox
            checked={!!value}
            onCheckedChange={(v) => onChange(!!v)}
          />
          <Label className="text-xs">{label}</Label>
        </div>
      );
    case "lista":
      return (
        <Field label={label}>
          <Select
            value={(value as string) ?? "__none__"}
            onValueChange={(v) => onChange(v === "__none__" ? undefined : v)}
          >
            <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">—</SelectItem>
              {(column.opcoes ?? []).map((o) => (
                <SelectItem key={o} value={o}>{o}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );
    case "data":
      return (
        <Field label={label}>
          <Input type="date" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />
        </Field>
      );
    case "hora":
      return (
        <Field label={label}>
          <Input type="time" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />
        </Field>
      );
    case "datahora":
      return (
        <Field label={label}>
          <Input type="datetime-local" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />
        </Field>
      );
    case "numero":
    case "valor":
      return (
        <Field label={label}>
          <Input
            type="number"
            step="0.01"
            value={value == null ? "" : String(value)}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
          />
        </Field>
      );
    case "texto":
    default:
      return (
        <Field label={label}>
          <Input
            value={(value as string) ?? ""}
            maxLength={maxLength}
            onChange={(e) => onChange(e.target.value)}
          />
        </Field>
      );
  }
}

