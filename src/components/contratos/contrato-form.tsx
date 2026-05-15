import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Save, X } from "lucide-react";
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
} from "@/lib/contratos/types";
import { contratoSchema } from "@/lib/contratos/schema";
import { createContrato, updateContrato } from "@/lib/contratos/store";

interface Props {
  initial?: Contrato;
  mode: "create" | "edit";
}

const PAPEIS_VENDA: ParteContratoPapel[] = ["CONTRATADA", "CLIENTE"];
const PAPEIS_SERVICOS: ParteContratoPapel[] = [
  "CONTRATADA",
  "INTERVENIENTE",
  "CLIENTE",
];

export function ContratoForm({ initial, mode }: Props) {
  const navigate = useNavigate();
  const [tipoContrato, setTipoContrato] = useState<TipoContrato>(
    initial?.tipoContrato ?? "VENDA",
  );
  const [numeroContrato, setNumeroContrato] = useState(initial?.numeroContrato ?? "");
  const [numeroSUse, setNumeroSUse] = useState(initial?.numeroContratoSUse ?? "");
  const [partes, setPartes] = useState<ParteContrato[]>(initial?.partes ?? []);
  const [inicio, setInicio] = useState(initial?.inicioVigencia ?? "");
  const [termino, setTermino] = useState(initial?.terminoVigencia ?? "");
  const [indiceId, setIndiceId] = useState(initial?.indiceReajusteId ?? "");
  const [moedaId, setMoedaId] = useState(initial?.moedaId ?? "");
  const [paisId, setPaisId] = useState(initial?.paisOrigemId ?? "");
  const [dataAssinatura, setDataAssinatura] = useState(initial?.dataAssinatura ?? "");
  const [observacoes, setObservacoes] = useState(initial?.observacoes ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const isServicos = tipoContrato === "SERVICOS_ARTISTICOS";
  const papeis = useMemo(
    () => (isServicos ? PAPEIS_SERVICOS : PAPEIS_VENDA),
    [isServicos],
  );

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

    const payload = {
      tipoContrato,
      numeroContrato,
      numeroContratoSUse: numeroSUse || undefined,
      partes,
      inicioVigencia: inicio,
      terminoVigencia: termino,
      indiceReajusteId: indiceId || undefined,
      moedaId,
      paisOrigemId: paisId || undefined,
      dataAssinatura,
      observacoes: observacoes || undefined,
      status: initial?.status ?? "ATIVO",
    };

    const result = contratoSchema.safeParse(payload);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const k = issue.path[0]?.toString() ?? "_";
        if (!fieldErrors[k]) fieldErrors[k] = issue.message;
      }
      setErrors(fieldErrors);
      setSubmitting(false);
      toast.error("Verifique os campos destacados.");
      return;
    }

    setErrors({});
    const data = result.data as Omit<Contrato, "id" | "criadoEm" | "atualizadoEm">;
    if (mode === "create") {
      const c = createContrato(data);
      toast.success("Contrato cadastrado.");
      navigate({ to: "/contratos/$id", params: { id: c.id } });
    } else if (initial) {
      updateContrato(initial.id, data);
      toast.success("Contrato atualizado.");
      navigate({ to: "/contratos/$id", params: { id: initial.id } });
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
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
              // Limpa papéis incompatíveis ao trocar para Venda
              if (next === "VENDA") {
                setPartes((arr) =>
                  arr.filter((p) => p.papel !== "INTERVENIENTE"),
                );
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
                <span>{t === "VENDA" ? "Venda" : "Serviços artísticos"}</span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Identificação</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Número do contrato" required error={errors.numeroContrato}>
            <Input
              value={numeroContrato}
              maxLength={25}
              onChange={(e) => setNumeroContrato(e.target.value)}
              placeholder="Ex.: VND-2025-0001"
            />
          </Field>
          <Field label="Número do contrato (sUse)" error={errors.numeroContratoSUse}>
            <Input
              value={numeroSUse}
              maxLength={25}
              onChange={(e) => setNumeroSUse(e.target.value)}
              placeholder="Opcional"
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Envolvidos {isServicos && <span className="text-destructive">*</span>}
          </CardTitle>
          <CardDescription>
            {isServicos
              ? "Para serviços artísticos é obrigatório informar pelo menos um Interveniente."
              : "Inclua a Contratada e/ou o Cliente. É possível adicionar múltiplos registros."}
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

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Vigência e assinatura</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field label="Início da vigência" required error={errors.inicioVigencia}>
            <Input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </Field>
          <Field label="Término da vigência" required error={errors.terminoVigencia}>
            <Input
              type="date"
              value={termino}
              min={inicio || undefined}
              onChange={(e) => setTermino(e.target.value)}
            />
          </Field>
          <Field label="Data de assinatura" required error={errors.dataAssinatura}>
            <Input
              type="date"
              value={dataAssinatura}
              onChange={(e) => setDataAssinatura(e.target.value)}
            />
          </Field>
        </CardContent>
      </Card>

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
        <Button type="button" variant="outline" onClick={() => navigate({ to: "/contratos" })}>
          <X /> Cancelar
        </Button>
        <Button type="submit" disabled={submitting}>
          <Save /> {mode === "create" ? "Cadastrar" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  required,
  error,
  children,
  className,
}: {
  label: string;
  required?: boolean;
  error?: string;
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
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
