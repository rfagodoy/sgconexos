import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  Save,
  FileText,
  Users,
  Globe2,
  Repeat2,
  Plus,
  Trash2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  tiposObraStore,
  funcoesStore,
  orcamentoStore,
  origemDespesaStore,
} from "@/lib/lookups/stores";
import { usePessoas } from "@/lib/pessoas/store";
import { useContratos } from "@/lib/contratos/store";
import {
  type Produto,
  type ElencoItem,
  type LicenciamentoItem,
  type ReexibicaoItem,
  fmtBRL,
} from "@/lib/produtos/types";
import { produtoSchema } from "@/lib/produtos/schema";
import { createProduto, updateProduto } from "@/lib/produtos/store";
import { upsertProduto } from "@/lib/produtos/actions";
import { gerarConexosVenda, gerarConexosReexibicao } from "@/lib/conexos/store";
import { useAuth } from "@/lib/auth";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface Props {
  initial?: Produto;
  mode: "create" | "edit";
}

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const toNum = (s: string): number => {
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

const optNum = (s: string): number | undefined => {
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

export function ProdutoForm({ initial, mode }: Props) {
  const navigate = useNavigate();
  const { user } = useAuth();
  // Carrega "Origem da despesa" para preencher a coluna Origem ao gerar conexos.
  origemDespesaStore.use();

  const [aba, setAba] = useState("produto");

  // Produto
  const [tipoObraId, setTipoObraId] = useState(initial?.tipoObraId ?? "");
  const [titulo, setTitulo] = useState(initial?.titulo ?? "");
  const [numeroCapitulos, setNumeroCapitulos] = useState<string>(
    initial?.numeroCapitulos?.toString() ?? "",
  );
  const [dataInicioGravacao, setDataInicioGravacao] = useState(
    initial?.dataInicioGravacao ?? "",
  );
  const [dataFimGravacao, setDataFimGravacao] = useState(
    initial?.dataFimGravacao ?? "",
  );
  const [dataInicioExibicao, setDataInicioExibicao] = useState(
    initial?.dataInicioExibicao ?? "",
  );
  const [dataFimExibicao, setDataFimExibicao] = useState(
    initial?.dataFimExibicao ?? "",
  );
  const [totalPagoElenco, setTotalPagoElenco] = useState<string>(
    initial?.totalPagoElenco?.toString() ?? "",
  );

  // Relacionamentos
  const [elenco, setElenco] = useState<ElencoItem[]>(initial?.elenco ?? []);
  const [licenciamentos, setLicenciamentos] = useState<LicenciamentoItem[]>(
    initial?.licenciamentos ?? [],
  );
  const [reexibicoes, setReexibicoes] = useState<ReexibicaoItem[]>(
    initial?.reexibicoes ?? [],
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function buildPayload(status: Produto["status"]) {
    return {
      tipoObraId,
      titulo,
      numeroCapitulos: toNum(numeroCapitulos),
      dataInicioGravacao,
      dataFimGravacao,
      dataInicioExibicao,
      dataFimExibicao,
      totalPagoElenco: optNum(totalPagoElenco),
      elenco,
      licenciamentos,
      reexibicoes,
      status,
    };
  }

  function persist(payload: ReturnType<typeof buildPayload>, msg: string) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const input = payload as any;
    if (mode === "create") {
      const p = createProduto(input);
      toast.success(msg);
      navigate({ to: "/produtos/$id", params: { id: p.id } });
    } else if (initial) {
      updateProduto(initial.id, input);
      toast.success(msg);
      navigate({ to: "/produtos/$id", params: { id: initial.id } });
    }
  }

  function handleSalvarFinal(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const payload = buildPayload(
      initial?.status === "INATIVO" ? "INATIVO" : "ATIVO",
    );
    const result = produtoSchema.safeParse(payload);
    if (!result.success) {
      const fe: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join(".") || "_";
        if (!fe[key]) fe[key] = issue.message;
        const root = issue.path[0]?.toString();
        if (root && !fe[root]) fe[root] = issue.message;
      }
      setErrors(fe);
      setSubmitting(false);
      toast.error("Verifique os campos destacados.");
      setAba("produto");
      return;
    }
    setErrors({});
    persist(result.data as ReturnType<typeof buildPayload>, "Produto salvo.");
    setSubmitting(false);
  }

  function handleSalvarRascunho() {
    if (!titulo.trim()) {
      toast.error("Informe ao menos o título para salvar o rascunho.");
      setAba("produto");
      return;
    }
    const payload = buildPayload("RASCUNHO");
    persist(payload, "Rascunho salvo.");
  }

  return (
    <form onSubmit={handleSalvarFinal} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {mode === "create" ? "Novo produto" : "Editar produto"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Estrutura em 4 seções: Produto, Elenco, Licenciamento e Reexibições.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              navigate(
                initial
                  ? { to: "/produtos/$id", params: { id: initial.id } }
                  : { to: "/produtos" },
              )
            }
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={handleSalvarRascunho}
          >
            <FileText /> Salvar rascunho
          </Button>
          <Button type="submit" disabled={submitting}>
            <Save /> Salvar
          </Button>
        </div>
      </div>

      <Tabs value={aba} onValueChange={setAba} className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4">
          <TabsTrigger value="produto">
            <FileText className="mr-1 h-4 w-4" /> Produto
          </TabsTrigger>
          <TabsTrigger value="elenco">
            <Users className="mr-1 h-4 w-4" /> Elenco ({elenco.length})
          </TabsTrigger>
          <TabsTrigger value="licenciamento">
            <Globe2 className="mr-1 h-4 w-4" /> Licenciamento (
            {licenciamentos.length})
          </TabsTrigger>
          <TabsTrigger value="reexibicoes">
            <Repeat2 className="mr-1 h-4 w-4" /> Reexibições ({reexibicoes.length})
          </TabsTrigger>
        </TabsList>

        {/* ===== Produto ===== */}
        <TabsContent value="produto" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dados da obra</CardTitle>
              <CardDescription>
                Informações principais da obra e janelas de gravação/exibição.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo de obra" required error={errors.tipoObraId}>
                <TipoObraSelect value={tipoObraId} onChange={setTipoObraId} />
              </Field>
              <Field label="Título da obra" required error={errors.titulo}>
                <Input
                  value={titulo}
                  maxLength={100}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ex.: Sonhos do Amanhecer"
                />
              </Field>
              <Field
                label="Número de capítulos"
                required
                error={errors.numeroCapitulos}
                hint="Numérico, até 3 dígitos"
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={999}
                  value={numeroCapitulos}
                  onChange={(e) =>
                    setNumeroCapitulos(e.target.value.slice(0, 3))
                  }
                />
              </Field>
              <Field
                label="Total pago ao elenco"
                error={errors.totalPagoElenco}
              >
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  value={totalPagoElenco}
                  onChange={(e) => setTotalPagoElenco(e.target.value)}
                  placeholder="0,00"
                />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Período de gravação</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Início da gravação"
                required
                error={errors.dataInicioGravacao}
              >
                <Input
                  type="date"
                  value={dataInicioGravacao}
                  onChange={(e) => setDataInicioGravacao(e.target.value)}
                />
              </Field>
              <Field
                label="Final da gravação"
                required
                error={errors.dataFimGravacao}
              >
                <Input
                  type="date"
                  value={dataFimGravacao}
                  min={dataInicioGravacao || undefined}
                  onChange={(e) => setDataFimGravacao(e.target.value)}
                />
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Período de exibição</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Início da exibição"
                required
                error={errors.dataInicioExibicao}
              >
                <Input
                  type="date"
                  value={dataInicioExibicao}
                  onChange={(e) => setDataInicioExibicao(e.target.value)}
                />
              </Field>
              <Field
                label="Término da exibição"
                required
                error={errors.dataFimExibicao}
              >
                <Input
                  type="date"
                  value={dataFimExibicao}
                  min={dataInicioExibicao || undefined}
                  onChange={(e) => setDataFimExibicao(e.target.value)}
                />
              </Field>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== Elenco ===== */}
        <TabsContent value="elenco" className="space-y-3">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-base">Elenco</CardTitle>
                <CardDescription>
                  Selecione o contrato de Serviços Artísticos e, a partir dele,
                  a pessoa física vinculada. Um mesmo contrato pode ser usado
                  mais de uma vez.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setElenco((arr) => [
                    {
                      id: uid("el"),
                      contratoId: "",
                      pessoaId: "",
                      funcaoId: "",
                      papel: "",
                      fotos: [],
                    },
                    ...arr,
                  ])
                }
              >
                <Plus /> Adicionar
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {elenco.length === 0 && (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum integrante de elenco adicionado.
                </p>
              )}
              {elenco.map((item, idx) => (
                <ElencoRow
                  key={item.id}
                  index={idx}
                  item={item}
                  errorsBase={`elenco.${idx}`}
                  errors={errors}
                  onChange={(patch) =>
                    setElenco((arr) =>
                      arr.map((x, i) => (i === idx ? { ...x, ...patch } : x)),
                    )
                  }
                  onRemove={() =>
                    setElenco((arr) => arr.filter((_, i) => i !== idx))
                  }
                />
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== Licenciamento ===== */}
        <TabsContent value="licenciamento" className="space-y-3">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-base">Licenciamento</CardTitle>
                <CardDescription>
                  Vincule um ou mais contratos do tipo <strong>Venda</strong>{" "}
                  ao produto e complemente orçamento, ordem, data base e
                  observações.
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <GerarConexosButton
                  disabled={mode === "create" || elenco.length === 0}
                  reason={
                    mode === "create"
                      ? "Salve o produto antes de gerar conexos."
                      : elenco.length === 0
                        ? "Adicione integrantes ao elenco primeiro."
                        : undefined
                  }
                  onConfirm={() => {
                    if (!initial) return;
                    const produto = {
                      ...initial,
                      titulo,
                      elenco,
                      licenciamentos,
                    };
                    // Persiste estado atual antes de gerar para evitar perda de dados não salvos
                    updateProduto(initial.id, { titulo, elenco, licenciamentos });
                    const res = gerarConexosVenda(produto, {
                      usuario: user?.username,
                      usuarioNome: user?.displayName,
                    });
                    toast.success(
                      `${res.criados} conexo(s) de venda gerado(s) para o elenco.`,
                    );
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setLicenciamentos((arr) => [
                      ...arr,
                      { id: uid("lc") },
                    ])
                  }
                >
                  <Plus /> Adicionar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {licenciamentos.length === 0 && (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhum licenciamento adicionado.
                </p>
              )}
              {licenciamentos.map((item, idx) => (
                <LicenciamentoRow
                  key={item.id}
                  index={idx}
                  item={item}
                  errors={errors}
                  errorsBase={`licenciamentos.${idx}`}
                  onChange={(patch) =>
                    setLicenciamentos((arr) =>
                      arr.map((x, i) =>
                        i === idx ? { ...x, ...patch } : x,
                      ),
                    )
                  }
                  onRemove={() =>
                    setLicenciamentos((arr) =>
                      arr.filter((_, i) => i !== idx),
                    )
                  }
                />
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ===== Reexibições ===== */}
        <TabsContent value="reexibicoes" className="space-y-3">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-base">Reexibições</CardTitle>
                <CardDescription>
                  Registro das reprises da obra. Cada reexibição pode gerar
                  conexos para todo o elenco.
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <GerarConexosReexibicaoButton
                  disabled={
                    mode === "create" ||
                    elenco.length === 0 ||
                    reexibicoes.length === 0
                  }
                  reason={
                    mode === "create"
                      ? "Salve o produto antes de gerar conexos."
                      : elenco.length === 0
                        ? "Adicione integrantes ao elenco primeiro."
                        : reexibicoes.length === 0
                          ? "Adicione ao menos uma reexibição."
                          : undefined
                  }
                  onConfirm={async () => {
                    if (!initial) return;
                    const now = new Date().toISOString();
                    const produto = {
                      ...initial,
                      titulo,
                      elenco,
                      reexibicoes,
                      atualizadoEm: now,
                    };
                    // Atualiza em memória imediatamente
                    updateProduto(initial.id, { titulo, elenco, reexibicoes });
                    // Aguarda o produto + reexibições chegarem ao banco antes de
                    // gerar os conexos (FK: conexos.reexibicao_id → reexibicoes.id)
                    await upsertProduto({ data: produto }).catch(() => {});
                    const res = gerarConexosReexibicao(produto, undefined, {
                      usuario: user?.username,
                      usuarioNome: user?.displayName,
                    });
                    toast.success(
                      `${res.criados} conexo(s) de reexibição gerado(s).`,
                    );
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setReexibicoes((arr) => [
                      ...arr,
                      {
                        id: uid("rx"),
                        data: "",
                        dataBase: "",        // ✅ sempre vazio ao adicionar
                      },
                    ])
                  }
                >
                  <Plus /> Adicionar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {reexibicoes.length === 0 && (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  Nenhuma reexibição registrada.
                </p>
              )}
              {reexibicoes.map((item, idx) => (
                <ReexibicaoRow
                  key={item.id}
                  index={idx}
                  item={item}
                  errors={errors}
                  errorsBase={`reexibicoes.${idx}`}
                  onChange={(patch) =>
                    setReexibicoes((arr) =>
                      arr.map((x, i) =>
                        i === idx ? { ...x, ...patch } : x,
                      ),
                    )
                  }
                  onRemove={() =>
                    setReexibicoes((arr) =>
                      arr.filter((_, i) => i !== idx),
                    )
                  }
                />
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </form>
  );
}

// ---------------------------------------------------------------------------
// TipoObraSelect
// ---------------------------------------------------------------------------
function TipoObraSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const tiposObra = tiposObraStore.use();

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger>
        <SelectValue placeholder="Selecione" />
      </SelectTrigger>
      <SelectContent>
        {tiposObra
          .filter((t) => t.status === "ATIVO")
          .map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.codigo} — {t.nome}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------------
// Field
// ---------------------------------------------------------------------------
function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm">
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      {children}
      {hint && !error && (
        <p className="text-xs text-muted-foreground">{hint}</p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ElencoRow
// ---------------------------------------------------------------------------
function ElencoRow({
  index,
  item,
  errors,
  errorsBase,
  onChange,
  onRemove,
}: {
  index: number;
  item: ElencoItem;
  errors: Record<string, string>;
  errorsBase: string;
  onChange: (patch: Partial<ElencoItem>) => void;
  onRemove: () => void;
}) {
  const funcoes = funcoesStore.use();
  const pessoas = usePessoas();
  const contratos = useContratos();

  const contratosArt = useMemo(
    () =>
      contratos.filter(
        (c) =>
          c.tipoContrato === "SERVICOS_ARTISTICOS" && c.status === "ATIVO",
      ),
    [contratos],
  );

  const contratoSel = contratos.find((c) => c.id === item.contratoId);

  const pessoasElegiveis = useMemo(() => {
    if (!contratoSel) return [];
    const ids = new Set(contratoSel.partes.map((p) => p.pessoaId));
    return pessoas.filter(
      (p) =>
        ids.has(p.id) &&
        (p.tipoCadastro === "PF_BRASILEIRA" ||
          p.tipoCadastro === "PF_ESTRANGEIRA"),
    );
  }, [contratoSel, pessoas]);

  function handleFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const readers = Array.from(files).map(
      (f) =>
        new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(f);
        }),
    );
    Promise.all(readers).then((urls) => {
      onChange({ fotos: [...(item.fotos ?? []), ...urls] });
    });
  }

  function removeFoto(i: number) {
    onChange({ fotos: (item.fotos ?? []).filter((_, k) => k !== i) });
  }

  const err = (k: string) => errors[`${errorsBase}.${k}`];

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <Badge variant="outline">#{index + 1}</Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remover"
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label className="text-xs">
            Contrato (Serviços artísticos){" "}
            <span className="text-destructive">*</span>
          </Label>
          <Select
            value={item.contratoId}
            onValueChange={(v) => onChange({ contratoId: v, pessoaId: "" })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Selecione um contrato" />
            </SelectTrigger>
            <SelectContent>
              {contratosArt.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  Nenhum contrato de Serviços Artísticos ativo.
                </div>
              )}
              {contratosArt.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.numeroContrato}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {err("contratoId") && (
            <p className="mt-1 text-xs text-destructive">
              {err("contratoId")}
            </p>
          )}
        </div>
        <div>
          <Label className="text-xs">
            Pessoa (PF do contrato){" "}
            <span className="text-destructive">*</span>
          </Label>
          <Select
            value={item.pessoaId}
            onValueChange={(v) => onChange({ pessoaId: v })}
            disabled={!contratoSel}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={
                  contratoSel
                    ? "Selecione a pessoa"
                    : "Escolha o contrato primeiro"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {pessoasElegiveis.length === 0 && contratoSel && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  Sem PF vinculada a este contrato.
                </div>
              )}
              {pessoasElegiveis.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {err("pessoaId") && (
            <p className="mt-1 text-xs text-destructive">{err("pessoaId")}</p>
          )}
        </div>
        <div>
          <Label className="text-xs">
            Função <span className="text-destructive">*</span>
          </Label>
          <Select
            value={item.funcaoId}
            onValueChange={(v) => onChange({ funcaoId: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Selecione" />
            </SelectTrigger>
            <SelectContent>
              {funcoes.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.codigo} — {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {err("funcaoId") && (
            <p className="mt-1 text-xs text-destructive">{err("funcaoId")}</p>
          )}
        </div>
        <div>
          <Label className="text-xs">
            Papel <span className="text-destructive">*</span>
          </Label>
          <Input
            value={item.papel}
            maxLength={50}
            placeholder="Ex.: Jesus"
            onChange={(e) => onChange({ papel: e.target.value })}
          />
          {err("papel") && (
            <p className="mt-1 text-xs text-destructive">{err("papel")}</p>
          )}
        </div>
      </div>
      <div>
        <Label className="text-xs">Fotos do personagem</Label>
        <Input
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            handleFiles(e.target.files);
            e.currentTarget.value = "";
          }}
        />
        {item.fotos && item.fotos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {item.fotos.map((src, i) => (
              <div
                key={i}
                className="relative h-20 w-20 overflow-hidden rounded-md border"
              >
                <img
                  src={src}
                  alt={`Foto ${i + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeFoto(i)}
                  className="absolute right-0 top-0 rounded-bl-md bg-destructive/90 px-1 text-[10px] text-destructive-foreground"
                  aria-label="Remover foto"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// GerarConexosButton
// ---------------------------------------------------------------------------
function GerarConexosButton({
  disabled,
  reason,
  onConfirm,
}: {
  disabled?: boolean;
  reason?: string;
  onConfirm: () => void;
}) {
  if (disabled) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled
        title={reason}
      >
        <Sparkles /> Gerar conexos de venda
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          <Sparkles /> Gerar conexos de venda
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Gerar conexos de venda?</AlertDialogTitle>
          <AlertDialogDescription>
            Será gravado um registro de conexo (origem ={" "}
            <strong>Venda</strong>) para cada integrante do elenco do produto.
            Conexos de venda anteriores deste produto serão substituídos.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Confirmar geração
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------------------
// LicenciamentoRow
// ---------------------------------------------------------------------------
function LicenciamentoRow({
  index,
  item,
  errors,
  errorsBase,
  onChange,
  onRemove,
}: {
  index: number;
  item: LicenciamentoItem;
  errors: Record<string, string>;
  errorsBase: string;
  onChange: (patch: Partial<LicenciamentoItem>) => void;
  onRemove: () => void;
}) {
  const orcamentos = orcamentoStore.use();
  const contratos = useContratos();
  const contratosVenda = useMemo(
    () =>
      contratos.filter(
        (c) => c.tipoContrato === "VENDA" && c.status === "ATIVO",
      ),
    [contratos],
  );
  const err = (k: string) => errors[`${errorsBase}.${k}`];

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <Badge variant="outline">#{index + 1}</Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remover"
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label className="text-xs">
            Contrato (Venda) <span className="text-destructive">*</span>
          </Label>
          <Select
            value={item.contratoId ?? ""}
            onValueChange={(v) => onChange({ contratoId: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Selecione um contrato de venda" />
            </SelectTrigger>
            <SelectContent>
              {contratosVenda.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  Nenhum contrato de Venda ativo.
                </div>
              )}
              {contratosVenda.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.numeroContrato}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Orçamento (opcional)</Label>
          <Select
            value={item.orcamentoId ?? ""}
            onValueChange={(v) => onChange({ orcamentoId: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              {orcamentos.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  Sem itens de orçamento cadastrados.
                </div>
              )}
              {orcamentos.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.codigo} — {o.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Ordem</Label>
          <Input
            inputMode="numeric"
            maxLength={10}
            value={item.ordem ?? ""}
            onChange={(e) =>
              onChange({
                ordem: e.target.value.replace(/\D/g, "").slice(0, 10),
              })
            }
          />
        </div>
        <div>
          <Label className="text-xs">
            Data base{" "}
            {item.contratoId && <span className="text-destructive">*</span>}
          </Label>
          <Input
            type="date"
            value={item.dataBase ?? ""}
            onChange={(e) => onChange({ dataBase: e.target.value })}
          />
          {err("dataBase") && (
            <p className="mt-1 text-xs text-destructive">{err("dataBase")}</p>
          )}
        </div>
        <div className="md:col-span-2">
          <Label className="text-xs">Observações</Label>
          <Textarea
            value={item.observacoes ?? ""}
            maxLength={500}
            rows={2}
            onChange={(e) => onChange({ observacoes: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// GerarConexosReexibicaoButton
// ---------------------------------------------------------------------------
function GerarConexosReexibicaoButton({
  disabled,
  reason,
  onConfirm,
}: {
  disabled?: boolean;
  reason?: string;
  onConfirm: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(false);

  if (disabled) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled
        title={reason}
      >
        <Sparkles /> Gerar conexos de reexibição
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          <Sparkles /> Gerar conexos de reexibição
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Gerar conexos de reexibição?</AlertDialogTitle>
          <AlertDialogDescription>
            Para cada reexibição cadastrada será gravado um registro de conexo
            (origem = <strong>Reexibição</strong>) para cada integrante do
            elenco. Conexos de reexibição anteriores deste produto serão
            substituídos.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            onClick={async (e) => {
              e.preventDefault();
              setLoading(true);
              try { await onConfirm(); } finally { setLoading(false); }
            }}
          >
            {loading ? "Salvando…" : "Confirmar geração"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------------------
// ReexibicaoRow
// ---------------------------------------------------------------------------
function ReexibicaoRow({
  index,
  item,
  errors,
  errorsBase,
  onChange,
  onRemove,
}: {
  index: number;
  item: ReexibicaoItem;
  errors: Record<string, string>;
  errorsBase: string;
  onChange: (patch: Partial<ReexibicaoItem>) => void;
  onRemove: () => void;
}) {
  const orcamentos = orcamentoStore.use();
  const err = (k: string) => errors[`${errorsBase}.${k}`];

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <Badge variant="outline">#{index + 1}</Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="Remover"
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <Label className="text-xs">
            Data da reexibição <span className="text-destructive">*</span>
          </Label>
          <Input
            type="date"
            value={item.data}
            onChange={(e) => onChange({ data: e.target.value })}
          />
          {err("data") && (
            <p className="mt-1 text-xs text-destructive">{err("data")}</p>
          )}
        </div>
        <div>
          <Label className="text-xs">
            Data base <span className="text-destructive">*</span>
          </Label>
          <Input
            type="date"
            value={item.dataBase ?? ""}
            onChange={(e) => onChange({ dataBase: e.target.value })}
          />
          {err("dataBase") && (
            <p className="mt-1 text-xs text-destructive">{err("dataBase")}</p>
          )}
        </div>
        <div>
          <Label className="text-xs">Orçamento (opcional)</Label>
          <Select
            value={item.orcamentoId ?? ""}
            onValueChange={(v) => onChange({ orcamentoId: v })}
          >
            <SelectTrigger>
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              {orcamentos.length === 0 && (
                <div className="px-2 py-1.5 text-xs text-muted-foreground">
                  Sem itens de orçamento cadastrados.
                </div>
              )}
              {orcamentos.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.codigo} — {o.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Ordem</Label>
          <Input
            inputMode="numeric"
            maxLength={10}
            value={item.ordem ?? ""}
            onChange={(e) =>
              onChange({
                ordem: e.target.value.replace(/\D/g, "").slice(0, 10),
              })
            }
          />
        </div>
        <div>
          <Label className="text-xs">
            Capítulos reexibidos <span className="text-destructive">*</span>
          </Label>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={99999}
            value={item.capitulosReexibidos ?? ""}
            onChange={(e) => {
              const v = e.target.value.slice(0, 5);
              onChange({
                capitulosReexibidos: v ? Number(v) : undefined,
              });
            }}
          />
          {err("capitulosReexibidos") && (
            <p className="mt-1 text-xs text-destructive">
              {err("capitulosReexibidos")}
            </p>
          )}
        </div>
        {/* ✅ Campo "Canal / Programa" removido */}
        <div className="md:col-span-2">
          <Label className="text-xs">Observações</Label>
          <Textarea
            value={item.observacoes ?? ""}
            maxLength={500}
            rows={2}
            onChange={(e) => onChange({ observacoes: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}