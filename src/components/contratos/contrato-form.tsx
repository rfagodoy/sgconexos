import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "@/lib/toast";
import { Save, X, Calculator, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { LookupSelect } from "@/components/contratos/lookup-select";
import { PartesContratoField } from "@/components/contratos/partes-field";
import { moedasStore, paisesStore, indicesReajusteStore } from "@/lib/lookups/stores";
import {
  type Contrato,
  type ParteContrato,
  type ParteContratoPapel,
  type TipoContrato,
} from "@/lib/contratos/types";
import { aninharContrato, planificarContrato, validarContrato } from "@/lib/contratos/schema";
import { createContrato, updateContrato } from "@/lib/contratos/store";
import { focarPrimeiroErro } from "@/lib/focar-erro";

interface Props {
  initial?: Contrato;
  mode: "create" | "edit";
}

const PAPEIS_VENDA: ParteContratoPapel[] = ["CONTRATADA", "CONTRATANTE"];
const PAPEIS_SERVICOS: ParteContratoPapel[] = ["CONTRATADA", "INTERVENIENTE", "CONTRATANTE"];

type NumStr = string;

// Vazio vira NaN; `planificarContrato` o trata como vazio (1.4.31), para o
// contrato da carga sem percentual não contar o campo como alterado.
const toNum = (texto: NumStr): number => {
  if (texto === "" || texto == null) return NaN;
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : NaN;
};

const optNum = (texto: NumStr): number | undefined => {
  if (texto === "" || texto == null) return undefined;
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : undefined;
};

export function ContratoForm({ initial, mode }: Props) {
  const navigate = useNavigate();
  const moedas = moedasStore.use();

  const [tipoContrato, setTipoContrato] = useState<TipoContrato>(initial?.tipoContrato ?? "VENDA");
  const [numeroContrato, setNumeroContrato] = useState(
    initial?.tipoContrato === "VENDA" ? "" : (initial?.numeroContrato ?? ""),
  );
  const [instrumentoLicenciamento, setInstrumentoLicenciamento] = useState(
    initial?.instrumentoLicenciamento ?? "",
  );
  const [numeroSUse, setNumeroSUse] = useState(initial?.numeroContratoSUse ?? "");
  const [numeroSUseLicenciamento, setNumeroSUseLicenciamento] = useState(
    initial?.numeroContratoSUseLicenciamento ?? "",
  );
  const [partes, setPartes] = useState<ParteContrato[]>(initial?.partes ?? []);
  const [inicio, setInicio] = useState(initial?.inicioVigencia ?? "");
  const [termino, setTermino] = useState(initial?.terminoVigencia ?? "");
  const [indiceId, setIndiceId] = useState(initial?.indiceReajusteId ?? "");
  const [moedaId, setMoedaId] = useState(initial?.moedaId ?? "");
  const [paisId, setPaisId] = useState(initial?.paisOrigemId ?? "");
  const [dataAssinatura, setDataAssinatura] = useState(initial?.dataAssinatura ?? "");
  const [observacoes, setObservacoes] = useState(initial?.observacoes ?? "");

  // ----- Financeiro (Venda) -----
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
    setPctVenda("");
    setPctVendaParcial("");
    setPctReex("");
    setPctReexParcial("");
    setErrors({});
  }

  const isServicos = tipoContrato === "SERVICOS_ARTISTICOS";
  const isVenda = tipoContrato === "VENDA";
  const papeis = useMemo(() => (isServicos ? PAPEIS_SERVICOS : PAPEIS_VENDA), [isServicos]);

  // Tema visual: venda = âmbar, serviços = índigo
  const accent = isServicos ? "border-l-4 border-l-indigo-500" : "border-l-4 border-l-amber-500";
  const accentBadge = isServicos ? "bg-indigo-100 text-indigo-700" : "bg-amber-100 text-amber-800";

  function handleSubmit(evento: React.FormEvent) {
    evento.preventDefault();
    setSubmitting(true);
    // Lido e zerado já aqui: a recusa da validação não deixa o próximo
    // "Salvar" virar "Salvar e novo".
    const salvarENovo = saveAndNewRef.current;
    saveAndNewRef.current = false;

    const financeiroVenda =
      tipoContrato === "VENDA"
        ? {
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
      numeroContrato: isVenda ? instrumentoLicenciamento || "" : numeroContrato,
      instrumentoLicenciamento: isVenda ? instrumentoLicenciamento || undefined : undefined,
      numeroContratoSUse: isServicos ? numeroSUse || undefined : undefined,
      numeroContratoSUseLicenciamento: isVenda ? numeroSUseLicenciamento || undefined : undefined,
      partes,
      inicioVigencia: inicio,
      terminoVigencia: termino,
      // Só Serviços Artísticos grava índice. Segue o mesmo padrão de
      // `numeroContratoSUse`/`numeroContratoSUseLicenciamento` logo acima: o
      // campo que não pertence ao tipo sai como undefined, então um contrato
      // convertido para Venda não carrega índice de reajuste esquecido.
      indiceReajusteId: isServicos ? indiceId || undefined : undefined,
      moedaId,
      paisOrigemId: paisId || undefined,
      dataAssinatura,
      observacoes: observacoes || undefined,
      status: initial?.status ?? "ATIVO",
      financeiroVenda,
      financeiroServicos,
    };

    // Mesma regra do servidor (1.4.31): na edição, só o que mudou. Um contrato
    // da carga sem vigência continua editável nas observações; quem mexe na
    // vigência precisa preenchê-la direito.
    const { contrato, falhas } = validarContrato(
      mode === "edit" && initial ? planificarContrato(initial) : null,
      payload,
    );
    if (falhas.length) {
      const fieldErrors: Record<string, string> = {};
      for (const falha of falhas) {
        if (!fieldErrors[falha.campo]) fieldErrors[falha.campo] = falha.mensagem;
        const root = falha.campo.split(".")[0];
        if (!fieldErrors[root]) fieldErrors[root] = falha.mensagem;
      }
      setErrors(fieldErrors);
      setSubmitting(false);
      toast.error("Verifique os campos destacados.");
      focarPrimeiroErro(Object.keys(fieldErrors));
      return;
    }

    setErrors({});
    const data = aninharContrato(contrato);

    // O aviso de sucesso e a navegação esperam o servidor (1.4.31): a recusa
    // dele (regra, vínculo inativo) já aparece pelo store, e o formulário fica
    // como estava para a pessoa corrigir.
    void (async () => {
      try {
        if (mode === "create") {
          if (!(await createContrato(data))) return;
          if (salvarENovo) {
            resetForm();
            toast.success("Contrato cadastrado. Formulário pronto para novo cadastro.");
          } else {
            toast.success("Contrato cadastrado.");
            navigate({ to: "/contratos" });
          }
        } else if (initial) {
          if (!(await updateContrato(initial.id, data))) return;
          toast.success("Contrato atualizado.");
          navigate({ to: "/contratos/$id", params: { id: initial.id } });
        }
      } finally {
        setSubmitting(false);
      }
    })();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-1.5">
      {/* ===== Tipo de contrato ===== */}
      <Card className={accent}>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle>Tipo de contrato</CardTitle>
              <CardDescription>
                A escolha define os papéis de envolvidos e regras aplicáveis.
              </CardDescription>
            </div>
            <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${accentBadge}`}>
              {isServicos ? "Serviços artísticos" : "Venda"}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <RadioGroup
            value={tipoContrato}
            onValueChange={(valor) => {
              const next = valor as TipoContrato;
              setTipoContrato(next);
              if (next === "VENDA") {
                setPartes((arr) => arr.filter((parte) => parte.papel !== "INTERVENIENTE"));
                setNumeroSUse("");
              } else {
                setNumeroSUseLicenciamento("");
                setInstrumentoLicenciamento("");
              }
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            {(["VENDA", "SERVICOS_ARTISTICOS"] as TipoContrato[]).map((tipo) => (
              <label
                key={tipo}
                htmlFor={`tipo-${tipo}`}
                className="flex cursor-pointer items-center gap-3 rounded-md border border-input bg-background p-3 text-sm hover:bg-accent has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem value={tipo} id={`tipo-${tipo}`} />
                <span>{tipo === "VENDA" ? "Venda" : "Serviços artísticos"}</span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      {/* ===== Identificação ===== */}
      <Card>
        <CardHeader>
          <CardTitle>Identificação</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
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
                onChange={(evento) => setNumeroContrato(evento.target.value)}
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
                onChange={(evento) => setNumeroSUse(evento.target.value)}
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
                onChange={(evento) => setInstrumentoLicenciamento(evento.target.value)}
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
                onChange={(evento) => setNumeroSUseLicenciamento(evento.target.value)}
                placeholder="Opcional"
              />
            </Field>
          )}
        </CardContent>
      </Card>

      {/* ===== Envolvidos ===== */}
      <Card>
        <CardHeader>
          <CardTitle>
            Envolvidos {isServicos && <span className="text-destructive">*</span>}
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
          <CardTitle>Vigência e assinatura</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-4">
          <Field label="Início da vigência" required error={errors.inicioVigencia}>
            <Input
              type="date"
              value={inicio}
              onChange={(evento) => setInicio(evento.target.value)}
            />
          </Field>
          <Field label="Término da vigência" required error={errors.terminoVigencia}>
            <Input
              type="date"
              value={termino}
              min={inicio || undefined}
              onChange={(evento) => setTermino(evento.target.value)}
            />
          </Field>
          <Field label="Data de assinatura" required error={errors.dataAssinatura}>
            <Input
              type="date"
              value={dataAssinatura}
              onChange={(evento) => setDataAssinatura(evento.target.value)}
            />
          </Field>
        </CardContent>
      </Card>

      {/* ===== Financeiro e origem ===== */}
      <Card>
        <CardHeader>
          <CardTitle>Financeiro e origem</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-4">
          <LookupSelect
            label="Moeda"
            required
            value={moedaId}
            onChange={setMoedaId}
            store={moedasStore}
            error={errors.moedaId}
            novoLabel="Nova moeda"
          />
          {/* Índice de reajuste é exclusivo de Serviços Artísticos: contrato de
              Venda não reajusta por índice. O valor não é limpo ao trocar o
              tipo — quem alterna VENDA↔SA sem querer não perde o que digitou;
              o descarte fica a cargo do `payload` abaixo. */}
          {isServicos && (
            <LookupSelect
              label="Índice de reajuste"
              value={indiceId}
              onChange={setIndiceId}
              store={indicesReajusteStore}
              error={errors.indiceReajusteId}
              novoLabel="Novo índice"
            />
          )}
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
              <CardTitle>Valores e percentuais (Venda)</CardTitle>
            </div>
            <CardDescription>
              Venda bruta, Taxa de conversão e Deduções são informadas em cada conexo, na tela de
              Conexos.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-4">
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
                onChange={(evento) => setPctVenda(evento.target.value)}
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
                onChange={(evento) => setPctVendaParcial(evento.target.value)}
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
              <CardTitle>Percentuais (Serviços artísticos)</CardTitle>
            </div>
            <CardDescription>Defina os percentuais aplicáveis à reexibição.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="% sobre reexibição"
              required
              error={
                errors["financeiroServicos.percentualSobreReexibicao"] ?? errors.financeiroServicos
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
                onChange={(evento) => setPctReex(evento.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field
              label="% sobre reexibição parcial"
              error={errors["financeiroServicos.percentualSobreReexibicaoParcial"]}
              hint="Opcional · 0 a 100"
            >
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={100}
                value={pctReexParcial}
                onChange={(evento) => setPctReexParcial(evento.target.value)}
                placeholder="0,00"
              />
            </Field>
          </CardContent>
        </Card>
      )}

      {/* ===== Observações ===== */}
      <Card>
        <CardHeader>
          <CardTitle>Observações</CardTitle>
        </CardHeader>
        <CardContent>
          <Textarea
            value={observacoes}
            onChange={(evento) => setObservacoes(evento.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Anotações livres sobre o contrato (opcional)"
          />
        </CardContent>
      </Card>

      <Separator />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate({ to: "/contratos" })}>
          <X /> Cancelar
        </Button>
        {mode === "create" && (
          <Button
            type="submit"
            variant="outline"
            disabled={submitting}
            onClick={() => {
              saveAndNewRef.current = true;
            }}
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
      <Label className="mb-0.5 block">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </Label>
      {children}
      {hint && !error && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
