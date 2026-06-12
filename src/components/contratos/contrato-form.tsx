import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Save, X, Calculator, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { LookupSelect } from "@/components/contratos/lookup-select";
import { PartesContratoField } from "@/components/contratos/partes-field";
import {
  moedasStore,
  paisesStore,
  indicesReajusteStore,
} from "@/lib/lookups/stores";
import {
  type Contrato,
  type ParteContrato,
  type ParteContratoPapel,
  type TipoContrato,
  calcValorBruto,
  calcValorLiquido,
  fmtMoney,
} from "@/lib/contratos/types";
import { contratoSchema } from "@/lib/contratos/schema";
import { createContrato, updateContrato } from "@/lib/contratos/store";

interface Props {
  initial?: Contrato;
  mode: "create" | "edit";
}

const PAPEIS_VENDA: ParteContratoPapel[] = ["CONTRATADA", "CONTRATANTE"];
const PAPEIS_SERVICOS: ParteContratoPapel[] = [
  "CONTRATADA",
  "INTERVENIENTE",
  "CONTRATANTE",
];

type NumStr = string;

const toNum = (s: NumStr): number => {
  if (s === "" || s == null) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

const optNum = (s: NumStr): number | undefined => {
  if (s === "" || s == null) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

export function ContratoForm({ initial, mode }: Props) {
  const navigate = useNavigate();
  const moedas = moedasStore.use();

  const [tipoContrato, setTipoContrato] = useState<TipoContrato>(
    initial?.tipoContrato ?? "VENDA",
  );
  const [numeroContrato, setNumeroContrato] = useState(
    initial?.tipoContrato === "VENDA" ? "" : (initial?.numeroContrato ?? ""),
  );
  const [instrumentoLicenciamento, setInstrumentoLicenciamento] = useState(
    initial?.instrumentoLicenciamento ?? "",
  );
  const [numeroSUse, setNumeroSUse] = useState(
    initial?.numeroContratoSUse ?? "",
  );
  const [numeroSUseLicenciamento, setNumeroSUseLicenciamento] = useState(
    initial?.numeroContratoSUseLicenciamento ?? "",
  );
  const [partes, setPartes] = useState<ParteContrato[]>(
    initial?.partes ?? [],
  );
  const [inicio, setInicio] = useState(initial?.inicioVigencia ?? "");
  const [termino, setTermino] = useState(initial?.terminoVigencia ?? "");
  const [indiceId, setIndiceId] = useState(initial?.indiceReajusteId ?? "");
  const [moedaId, setMoedaId] = useState(initial?.moedaId ?? "");
  const [paisId, setPaisId] = useState(initial?.paisOrigemId ?? "");
  const [dataAssinatura, setDataAssinatura] = useState(
    initial?.dataAssinatura ?? "",
  );
  const [observacoes, setObservacoes] = useState(initial?.observacoes ?? "");

  // ----- Financeiro (Venda) -----
  const [vendaBruta, setVendaBruta] = useState<NumStr>(
    initial?.financeiroVenda?.vendaBruta?.toString() ?? "",
  );
  const [taxaConversao, setTaxaConversao] = useState<NumStr>(
    initial?.financeiroVenda?.taxaConversao?.toString() ?? "",
  );
  const [deducoes, setDeducoes] = useState<NumStr>(
    initial?.financeiroVenda?.deducoes?.toString() ?? "",
  );
  const [pctVenda, setPctVenda] = useState<NumStr>(
    initial?.financeiroVenda?.percentualSobreVenda?.toString() ?? "",
  );
  const [pctVendaParcial, setPctVendaParcial] = useState<NumStr>(
    initial?.financeiroVenda?.percentualSobreVendaParcial?.toString() ?? "",
  );

  // ----- Financeiro (Serviços) -----
  const [pctReex, setPctReex] = useState<NumStr>(
    initial?.financeiroServicos?.percentualSobreReexibicao?.toString() ?? "",
  );
  const [pctReexParcial, setPctReexParcial] = useState<NumStr>(
    initial?.financeiroServicos?.percentualSobreReexibicaoParcial?.toString() ?? "",
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const saveAndNewRef = useRef(false);

  function resetForm() {
    setTipoContrato("VENDA");
    setNumeroContrato("");
    setInstrumentoLicenciamento("");
    setNumeroSUse("");
    setNumeroSUseLicenciamento("");
    setPartes([]);
    setInicio("");
    setTermino("");
    setIndiceId("");
    setMoedaId("");
    setPaisId("");
    setDataAssinatura("");
    setObservacoes("");
    setVendaBruta("");
    setTaxaConversao("");
    setDeducoes("");
    setPctVenda("");
    setPctVendaParcial("");
    setPctReex("");
    setPctReexParcial("");
    setErrors({});
  }

  const isServicos = tipoContrato === "SERVICOS_ARTISTICOS";
  const isVenda = tipoContrato === "VENDA";
  const papeis = useMemo(
    () => (isServicos ? PAPEIS_SERVICOS : PAPEIS_VENDA),
    [isServicos],
  );

  const moedaSelecionada = moedas.find((m) => m.id === moedaId);
  const isBRL = moedaSelecionada?.codigo === "BRL";

  // Cálculos em tempo real
  const vb = toNum(vendaBruta);
  const tc = toNum(taxaConversao);
  const dd = toNum(deducoes);
  const valorBruto = calcValorBruto(
    Number.isFinite(vb) ? vb : 0,
    Number.isFinite(tc) ? tc : 0,
    isBRL,
  );
  const valorLiquido = calcValorLiquido(
    valorBruto,
    Number.isFinite(dd) ? dd : 0,
  );

  // Se moeda passar a ser BRL, preenche taxa 1 visualmente
  useEffect(() => {
    if (isBRL && taxaConversao === "") setTaxaConversao("1");
  }, [isBRL]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tema visual: venda = âmbar, serviços = índigo
  const accent = isServicos
    ? "border-l-4 border-l-indigo-500"
    : "border-l-4 border-l-amber-500";
  const accentBadge = isServicos
    ? "bg-indigo-100 text-indigo-700"
    : "bg-amber-100 text-amber-800";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);

    const financeiroVenda =
      tipoContrato === "VENDA"
        ? {
            vendaBruta: toNum(vendaBruta),
            taxaConversao: isBRL ? 1 : toNum(taxaConversao),
            deducoes: toNum(deducoes),
            valorBrutoContrato: valorBruto,
            valorLiquidoRepasse: valorLiquido,
            percentualSobreVenda: toNum(pctVenda),
            percentualSobreVendaParcial: optNum(pctVendaParcial),
          }
        : undefined;

    const financeiroServicos =
      tipoContrato === "SERVICOS_ARTISTICOS"
        ? {
            percentualSobreReexibicao: toNum(pctReex),
            percentualSobreReexibicaoParcial: optNum(pctReexParcial),
          }
        : undefined;

    const payload = {
      tipoContrato,
      numeroContrato: isVenda
        ? (instrumentoLicenciamento || "")
        : numeroContrato,
      instrumentoLicenciamento: isVenda
        ? instrumentoLicenciamento || undefined
        : undefined,
      numeroContratoSUse: isServicos ? (numeroSUse || undefined) : undefined,
      numeroContratoSUseLicenciamento: isVenda
        ? numeroSUseLicenciamento || undefined
        : undefined,
      partes,
      inicioVigencia: inicio,
      terminoVigencia: termino,
      indiceReajusteId: indiceId || undefined,
      moedaId,
      paisOrigemId: paisId || undefined,
      dataAssinatura,
      observacoes: observacoes || undefined,
      status: initial?.status ?? "ATIVO",
      financeiroVenda,
      financeiroServicos,
    };

    const result = contratoSchema.safeParse(payload);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join(".") || "_";
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
        if (issue.path.length === 1) {
          const root = issue.path[0].toString();
          if (!fieldErrors[root]) fieldErrors[root] = issue.message;
        }
      }
      setErrors(fieldErrors);
      setSubmitting(false);
      toast.error("Verifique os campos destacados.");
      return;
    }

    setErrors({});
    const data = result.data as Omit<Contrato, "id" | "criadoEm" | "atualizadoEm">;

    if (mode === "create") {
      createContrato(data);
      if (saveAndNewRef.current) {
        saveAndNewRef.current = false;
        resetForm();
        toast.success("Contrato cadastrado. Formulário pronto para novo cadastro.");
      } else {
        toast.success("Contrato cadastrado.");
        navigate({ to: "/contratos" });
      }
    } else if (initial) {
      updateContrato(initial.id, data);
      toast.success("Contrato atualizado.");
      navigate({ to: "/contratos/$id", params: { id: initial.id } });
    }

    setSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* ===== Tipo de contrato ===== */}
      <Card className={accent}>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Tipo de contrato</CardTitle>
              <CardDescription>
                A escolha define os papéis de envolvidos e regras aplicáveis.
              </CardDescription>
            </div>
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${accentBadge}`}
            >
              {isServicos ? "Serviços artísticos" : "Venda"}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <RadioGroup
            value={tipoContrato}
            onValueChange={(v) => {
              const next = v as TipoContrato;
              setTipoContrato(next);
              if (next === "VENDA") {
                setPartes((arr) =>
                  arr.filter((p) => p.papel !== "INTERVENIENTE"),
                );
                setNumeroSUse("");
              } else {
                setNumeroSUseLicenciamento("");
                setInstrumentoLicenciamento("");
              }
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            {(["VENDA", "SERVICOS_ARTISTICOS"] as TipoContrato[]).map((t) => (
              <label
                key={t}
                htmlFor={`tipo-${t}`}
                className="flex cursor-pointer items-center gap-3 rounded-md border border-input bg-background p-3 text-sm hover:bg-accent has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem value={t} id={`tipo-${t}`} />
                <span>
                  {t === "VENDA" ? "Venda" : "Serviços artísticos"}
                </span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      {/* ===== Identificação ===== */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Identificação</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {/* Serviços Artísticos: campo de número do contrato */}
          {isServicos && (
            <Field
              label="Instrumento de prestação de serviços artísticos"
              required
              error={errors.numeroContrato}
            >
              <Input
                value={numeroContrato}
                maxLength={25}
                onChange={(e) => setNumeroContrato(e.target.value)}
                placeholder="Ex.: SA-2025-0001"
              />
            </Field>
          )}

          {/* Serviços Artísticos: sUse / SAP */}
          {isServicos && (
            <Field
              label="Cadastro sUse - Contrato de prestação de serviços e/ou Cadastro SAP"
              error={errors.numeroContratoSUse}
            >
              <Input
                value={numeroSUse}
                maxLength={25}
                onChange={(e) => setNumeroSUse(e.target.value)}
                placeholder="Opcional"
              />
            </Field>
          )}

          {/* Venda: instrumento de licenciamento (campo principal) */}
          {isVenda && (
            <Field
              label="Instrumento de licenciamento"
              required
              error={errors.instrumentoLicenciamento}
            >
              <Input
                value={instrumentoLicenciamento}
                maxLength={25}
                onChange={(e) => setInstrumentoLicenciamento(e.target.value)}
                placeholder="Ex.: LIC-2025-0001"
              />
            </Field>
          )}

          {/* Venda: cadastro sUse licenciamento */}
          {isVenda && (
            <Field
              label="Cadastro sUse — Contrato licenciamento"
              error={errors.numeroContratoSUseLicenciamento}
            >
              <Input
                value={numeroSUseLicenciamento}
                maxLength={25}
                onChange={(e) => setNumeroSUseLicenciamento(e.target.value)}
                placeholder="Opcional"
              />
            </Field>
          )}
        </CardContent>
      </Card>

      {/* ===== Envolvidos ===== */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Envolvidos{" "}
            {isServicos && <span className="text-destructive">*</span>}
          </CardTitle>
          <CardDescription>
            {isServicos
              ? "Para serviços artísticos é obrigatório informar pelo menos um Interveniente."
              : "Inclua a Contratada e/ou o Contratante. É possível adicionar múltiplos registros."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PartesContratoField
            value={partes}
            onChange={setPartes}
            papeisDisponiveis={papeis}
            error={errors.partes}
          />
        </CardContent>
      </Card>

      {/* ===== Vigência e assinatura ===== */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Vigência e assinatura</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Início da vigência"
            required
            error={errors.inicioVigencia}
          >
            <Input
              type="date"
              value={inicio}
              onChange={(e) => setInicio(e.target.value)}
            />
          </Field>
          <Field
            label="Término da vigência"
            required
            error={errors.terminoVigencia}
          >
            <Input
              type="date"
              value={termino}
              min={inicio || undefined}
              onChange={(e) => setTermino(e.target.value)}
            />
          </Field>
          <Field
            label="Data de assinatura"
            required
            error={errors.dataAssinatura}
          >
            <Input
              type="date"
              value={dataAssinatura}
              onChange={(e) => setDataAssinatura(e.target.value)}
            />
          </Field>
        </CardContent>
      </Card>

      {/* ===== Financeiro e origem ===== */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Financeiro e origem</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <LookupSelect
            label="Moeda"
            required
            value={moedaId}
            onChange={setMoedaId}
            store={moedasStore}
            error={errors.moedaId}
            novoLabel="Nova moeda"
          />
          <LookupSelect
            label="Índice de reajuste"
            value={indiceId}
            onChange={setIndiceId}
            store={indicesReajusteStore}
            error={errors.indiceReajusteId}
            novoLabel="Novo índice"
          />
          <LookupSelect
            label="País de origem"
            value={paisId}
            onChange={setPaisId}
            store={paisesStore}
            error={errors.paisOrigemId}
            novoLabel="Novo país"
          />
        </CardContent>
      </Card>

      {/* ===== Regras específicas por tipo ===== */}
      {tipoContrato === "VENDA" ? (
        <Card className="border-l-4 border-l-amber-500">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-amber-600" />
              <CardTitle className="text-base">
                Valores e percentuais (Venda)
              </CardTitle>
            </div>
            <CardDescription>
              {isBRL
                ? "Moeda BRL: taxa de conversão fixada em 1."
                : moedaSelecionada
                  ? `Moeda ${moedaSelecionada.codigo}: informe a taxa de conversão.`
                  : "Selecione a moeda para habilitar o cálculo."}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Venda bruta"
              required
              error={
                errors["financeiroVenda.vendaBruta"] ?? errors.financeiroVenda
              }
              hint="10 dígitos · 2 decimais"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={9999999999.99}
                value={vendaBruta}
                onChange={(e) => setVendaBruta(e.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field
              label="Taxa de conversão"
              required={!isBRL}
              error={errors["financeiroVenda.taxaConversao"]}
              hint="10 dígitos · 4 decimais"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.0001"
                min={0}
                value={taxaConversao}
                onChange={(e) => setTaxaConversao(e.target.value)}
                disabled={isBRL}
                placeholder={isBRL ? "1 (BRL)" : "0,0000"}
              />
            </Field>
            <Field
              label="Deduções"
              required
              error={errors["financeiroVenda.deducoes"]}
              hint="10 dígitos · 2 decimais"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                value={deducoes}
                onChange={(e) => setDeducoes(e.target.value)}
                placeholder="0,00"
              />
            </Field>

            <Field
              label="Valor bruto do contrato"
              hint="Calculado: Venda bruta × Taxa"
            >
              <Input
                readOnly
                tabIndex={-1}
                value={fmtMoney(valorBruto, moedaSelecionada?.codigo)}
                className="bg-muted font-mono"
              />
            </Field>
            <Field
              label="Valor líquido (Repasse)"
              hint="Calculado: Valor bruto − Deduções"
            >
              <Input
                readOnly
                tabIndex={-1}
                value={fmtMoney(valorLiquido, moedaSelecionada?.codigo)}
                className="bg-muted font-mono"
              />
            </Field>
            <div />

            <Field
              label="% sobre venda"
              required
              error={errors["financeiroVenda.percentualSobreVenda"]}
              hint="0 a 100 · 2 decimais"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={100}
                value={pctVenda}
                onChange={(e) => setPctVenda(e.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field
              label="% sobre venda parcial"
              error={errors["financeiroVenda.percentualSobreVendaParcial"]}
              hint="Opcional · 0 a 100"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={100}
                value={pctVendaParcial}
                onChange={(e) => setPctVendaParcial(e.target.value)}
                placeholder="0,00"
              />
            </Field>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-l-4 border-l-indigo-500">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-indigo-600" />
              <CardTitle className="text-base">
                Percentuais (Serviços artísticos)
              </CardTitle>
            </div>
            <CardDescription>
              Defina os percentuais aplicáveis à reexibição.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="% sobre reexibição"
              required
              error={
                errors["financeiroServicos.percentualSobreReexibicao"] ??
                errors.financeiroServicos
              }
              hint="0 a 100 · 2 decimais"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={100}
                value={pctReex}
                onChange={(e) => setPctReex(e.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field
              label="% sobre reexibição parcial"
              error={
                errors["financeiroServicos.percentualSobreReexibicaoParcial"]
              }
              hint="Opcional · 0 a 100"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={100}
                value={pctReexParcial}
                onChange={(e) => setPctReexParcial(e.target.value)}
                placeholder="0,00"
              />
            </Field>
          </CardContent>
        </Card>
      )}

      {/* ===== Observações ===== */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Observações</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Anotações livres sobre o contrato (opcional)"
          />
        </CardContent>
      </Card>

      <Separator />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate({ to: "/contratos" })}
        >
          <X /> Cancelar
        </Button>
        {mode === "create" && (
          <Button
            type="submit"
            variant="outline"
            disabled={submitting}
            onClick={() => { saveAndNewRef.current = true; }}
          >
            <Plus /> Salvar e cadastrar outro
          </Button>
        )}
        <Button type="submit" disabled={submitting}>
          <Save />
          {mode === "create" ? "Cadastrar" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}

// ===== Componente auxiliar Field =====
function Field({
  label,
  required,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <Label className="mb-1.5 block">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {children}
      {hint && !error && (
        <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>
      )}
      {error && (
        <p className="mt-1 text-xs font-medium text-destructive">{error}</p>
      )}
    </div>
  );
}