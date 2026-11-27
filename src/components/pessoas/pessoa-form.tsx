import { useState, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "@/lib/toast";
import { Plus, Trash2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { criarPessoaSchema, type CamposOpcionais } from "@/lib/pessoas/schema";
import { validarPessoaAlterada, type DadosPessoa } from "@/lib/pessoas/regras";
import { maskCNPJ, maskCPF, maskCelular, maskFixo } from "@/lib/pessoas/validators";
import { TIPO_CADASTRO_LABEL, type Pessoa, type TipoCadastro } from "@/lib/pessoas/types";
import { atualizarPessoaConfirmada, criarPessoaConfirmada } from "@/lib/pessoas/store";
import { lerRecusaSomenteConsulta } from "@/lib/auth/somente-consulta-regra";
import { focarPrimeiroErro } from "@/lib/focar-erro";

interface PessoaFormProps {
  initial?: Pessoa;
  mode: "create" | "edit";
  /**
   * Em JANELA (1.4.0, inclusão pela grade de Conexos): grava esperando o
   * servidor e devolve a pessoa, em vez de navegar para a lista.
   */
  janela?: {
    nomeInicial?: string;
    tipoInicial?: TipoCadastro;
    /** Só estes cards de tipo de cadastro (1.4.13). Sem isto, os quatro. */
    tiposPermitidos?: readonly TipoCadastro[];
    /** Código SAP e E-mail podem ficar vazios (herdeiro, 1.4.13; contratado e/ou favorecido, 1.4.19). */
    sapEmailOpcionais?: boolean;
    onSalvo: (p: Pessoa) => void;
    onCancelar: () => void;
  };
}

const tipos: TipoCadastro[] = [
  "PF_BRASILEIRA",
  "PF_ESTRANGEIRA",
  "PJ_BRASILEIRA",
  "PJ_ESTRANGEIRA",
];

/** A pessoa gravada nos termos da validação (opcionais vazios como `null`). */
function dadosDaPessoa(pessoa: Pessoa): DadosPessoa {
  return {
    tipoCadastro: pessoa.tipoCadastro,
    nome: pessoa.nome,
    numeroIdentificacao: pessoa.numeroIdentificacao ?? null,
    cnpj: pessoa.cnpj ?? null,
    cpf: pessoa.cpf ?? null,
    dataNascimento: pessoa.dataNascimento ?? null,
    participanteFalecido: pessoa.participanteFalecido ?? null,
    codigoSap: pessoa.codigoSap ?? "",
    email: pessoa.email ?? "",
    telefonesCelular: pessoa.telefonesCelular ?? [],
    telefonesFixo: pessoa.telefonesFixo ?? [],
    status: pessoa.status,
  };
}

/** O resultado da validação como alteração de `Pessoa` (`null` vira ausente). */
function paraPessoa(dados: DadosPessoa): Partial<Pessoa> {
  return {
    ...dados,
    numeroIdentificacao: dados.numeroIdentificacao ?? undefined,
    cnpj: dados.cnpj ?? undefined,
    cpf: dados.cpf ?? undefined,
    dataNascimento: dados.dataNascimento ?? undefined,
    participanteFalecido: dados.participanteFalecido ?? undefined,
  };
}

export function PessoaForm({ initial, mode, janela }: PessoaFormProps) {
  const navigate = useNavigate();
  const [tipoCadastro, setTipoCadastro] = useState<TipoCadastro>(
    initial?.tipoCadastro ?? janela?.tipoInicial ?? "PJ_BRASILEIRA",
  );
  const [nome, setNome] = useState(initial?.nome ?? janela?.nomeInicial ?? "");
  const [cpf, setCpf] = useState(initial?.cpf ?? "");
  const [cnpj, setCnpj] = useState(initial?.cnpj ?? "");
  const [numeroIdentificacao, setNumeroIdentificacao] = useState(
    initial?.numeroIdentificacao ?? "",
  );
  const [codigoSap, setCodigoSap] = useState(initial?.codigoSap ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");

  // ── novos campos ──────────────────────────────────────────────────────────
  const [dataNascimento, setDataNascimento] = useState(initial?.dataNascimento ?? "");
  const [participanteFalecido, setParticipanteFalecido] = useState(
    initial?.participanteFalecido ?? "",
  );
  // ─────────────────────────────────────────────────────────────────────────

  const [celulares, setCelulares] = useState<string[]>(
    initial?.telefonesCelular?.length ? initial.telefonesCelular : [""],
  );
  const [fixos, setFixos] = useState<string[]>(
    initial?.telefonesFixo?.length ? initial.telefonesFixo : [""],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const saveAndNewRef = useRef(false);

  const isPFBR = tipoCadastro === "PF_BRASILEIRA";
  const isPJBR = tipoCadastro === "PJ_BRASILEIRA";
  const isEstrangeiro = tipoCadastro === "PF_ESTRANGEIRA" || tipoCadastro === "PJ_ESTRANGEIRA";

  // true quando o tipo é qualquer Pessoa Física
  const isPF = isPFBR || tipoCadastro === "PF_ESTRANGEIRA";

  // Código SAP e E-mail (1.4.13): opcionais na inclusão de herdeiro. Na edição,
  // o campo que já está vazio pode continuar vazio, para um herdeiro sem SAP não
  // ficar impedido de salvar outra alteração, como um telefone.
  const opcionais: CamposOpcionais =
    mode === "edit"
      ? { codigoSap: !initial?.codigoSap, email: !initial?.email }
      : { codigoSap: !!janela?.sapEmailOpcionais, email: !!janela?.sapEmailOpcionais };
  const tiposOferecidos = janela?.tiposPermitidos ?? tipos;

  function resetForm() {
    setTipoCadastro("PJ_BRASILEIRA");
    setNome("");
    setCpf("");
    setCnpj("");
    setNumeroIdentificacao("");
    setCodigoSap("");
    setEmail("");
    setDataNascimento("");
    setParticipanteFalecido("");
    setCelulares([""]);
    setFixos([""]);
    setErrors({});
  }

  function updateList(list: string[], setList: (l: string[]) => void, idx: number, value: string) {
    const next = [...list];
    next[idx] = value;
    setList(next);
  }

  function handleSubmit(evento: React.FormEvent) {
    evento.preventDefault();
    setSubmitting(true);

    const payload = {
      tipoCadastro,
      nome,
      codigoSap,
      email,
      telefonesCelular: celulares.filter(Boolean),
      telefonesFixo: fixos.filter(Boolean),
      status: initial?.status ?? "ATIVO",
      ...(isPFBR ? { cpf } : {}),
      ...(isPJBR ? { cnpj } : {}),
      ...(isEstrangeiro ? { numeroIdentificacao } : {}),
      // só inclui os campos de PF quando aplicável; valores vazios viram undefined
      ...(isPF && dataNascimento ? { dataNascimento } : {}),
      ...(isPF && participanteFalecido.trim()
        ? { participanteFalecido: participanteFalecido.trim() }
        : {}),
    };

    function mostrarErros(fieldErrors: Record<string, string>) {
      setErrors(fieldErrors);
      setSubmitting(false);
      toast.error("Verifique os campos destacados.");
      focarPrimeiroErro(Object.keys(fieldErrors));
    }

    // Edição (1.4.31): só o que mudou é conferido — a mesma regra do servidor
    // (`lib/pessoas/regras.ts`). Um cadastro da carga com SAP "F01001441" ou
    // CPF inválido salva a troca de um telefone; mudar o SAP para um valor fora
    // da regra continua recusado.
    if (mode === "edit" && initial) {
      const antes = dadosDaPessoa(initial);
      const { valores, falhas } = validarPessoaAlterada(antes, {
        ...antes,
        ...payload,
        // Os campos de PF vão sempre (vazios inclusive): apagar a data de
        // nascimento tem de chegar ao servidor como apagar.
        dataNascimento: isPF ? dataNascimento || null : antes.dataNascimento,
        participanteFalecido: isPF
          ? participanteFalecido.trim() || null
          : antes.participanteFalecido,
      });
      if (falhas.length) {
        const fieldErrors: Record<string, string> = {};
        for (const falha of falhas)
          if (!fieldErrors[falha.campo]) fieldErrors[falha.campo] = falha.mensagem;
        mostrarErros(fieldErrors);
        return;
      }
      setErrors({});
      // Espera o servidor (1.4.31): o aviso de sucesso e a saída da tela só
      // depois do aceite; na recusa o formulário fica aberto com o motivo.
      atualizarPessoaConfirmada(initial.id, paraPessoa(valores))
        .then(() => {
          toast.success("Pessoa atualizada com sucesso.");
          navigate({ to: "/cadastros/pessoas/$id", params: { id: initial.id } });
        })
        .catch((erro) => {
          toast.error(
            lerRecusaSomenteConsulta(erro) ??
              (erro instanceof Error && erro.message
                ? `Não foi possível salvar a pessoa: ${erro.message}`
                : "Não foi possível salvar a pessoa."),
          );
        })
        .finally(() => setSubmitting(false));
      return;
    }

    const result = criarPessoaSchema(opcionais).safeParse(payload);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const campo = issue.path[0]?.toString() ?? "_";
        if (!fieldErrors[campo]) fieldErrors[campo] = issue.message;
      }
      mostrarErros(fieldErrors);
      return;
    }

    setErrors({});
    if (mode === "create") {
      criarPessoaConfirmada(result.data as Omit<Pessoa, "id" | "criadoEm" | "atualizadoEm">)
        .then((pessoa) => {
          if (janela) {
            toast.success("Pessoa cadastrada.");
            janela.onSalvo(pessoa);
          } else if (saveAndNewRef.current) {
            resetForm();
            toast.success("Pessoa cadastrada. Formulário pronto para novo cadastro.");
          } else {
            toast.success("Pessoa cadastrada com sucesso.");
            navigate({ to: "/cadastros/pessoas" });
          }
        })
        .catch((erro) => {
          const mensagem = (erro as Error).message;
          // Código SAP, CPF ou CNPJ repetido (1.4.13, 1.4.19): fica escrito no
          // campo, e o toast é só o aviso.
          const campo = mensagem.startsWith("Já existe um cadastro com o Código SAP")
            ? "codigoSap"
            : mensagem.startsWith("Já existe um cadastro com o CPF")
              ? "cpf"
              : mensagem.startsWith("Já existe um cadastro com o CNPJ")
                ? "cnpj"
                : null;
          if (campo) {
            setErrors({ [campo]: mensagem });
            toast.error(mensagem);
            focarPrimeiroErro([campo]);
          } else {
            toast.error(`Não foi possível cadastrar: ${mensagem}`);
          }
        })
        .finally(() => {
          saveAndNewRef.current = false;
          setSubmitting(false);
        });
      return;
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-1.5">
      <Card>
        <CardHeader>
          <CardTitle>Tipo de cadastro</CardTitle>
          <CardDescription>A escolha define quais documentos serão exigidos.</CardDescription>
        </CardHeader>
        <CardContent>
          <RadioGroup
            value={tipoCadastro}
            onValueChange={(valor) => setTipoCadastro(valor as TipoCadastro)}
            className="grid gap-3 sm:grid-cols-2"
          >
            {tiposOferecidos.map((tipo) => (
              <label
                key={tipo}
                htmlFor={`tipo-${tipo}`}
                className="flex cursor-pointer items-center gap-3 rounded-md border border-input bg-background p-3 text-sm hover:bg-accent has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-accent"
              >
                <RadioGroupItem value={tipo} id={`tipo-${tipo}`} />
                <span>{TIPO_CADASTRO_LABEL[tipo]}</span>
              </label>
            ))}
          </RadioGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Identificação</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Nome / Razão Social" required error={errors.nome} className="sm:col-span-2">
            <Input
              value={nome}
              maxLength={100}
              onChange={(evento) => setNome(evento.target.value)}
              placeholder={isPF ? "Ex.: José da Silva" : "Ex.: Rádio e Televisão Record S.A."}
            />
          </Field>

          {isPFBR && (
            <Field label="CPF" required error={errors.cpf}>
              <Input
                value={cpf}
                onChange={(evento) => setCpf(maskCPF(evento.target.value))}
                placeholder="000.000.000-00"
                inputMode="numeric"
              />
            </Field>
          )}

          {isPJBR && (
            <Field
              label="CNPJ"
              required
              error={errors.cnpj}
              hint="Aceita o novo formato alfanumérico (jul/2026)"
            >
              <Input
                value={cnpj}
                onChange={(evento) => setCnpj(maskCNPJ(evento.target.value))}
                placeholder="AB.CDE.FGH/IJKL-00"
                maxLength={18}
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
                autoCorrect="off"
                className="uppercase tracking-widest"
              />
            </Field>
          )}

          {isEstrangeiro && (
            <Field label="Número de identificação" required error={errors.numeroIdentificacao}>
              <Input
                value={numeroIdentificacao}
                maxLength={15}
                onChange={(evento) => setNumeroIdentificacao(evento.target.value.toUpperCase())}
                placeholder="Ex.: GB123456789"
              />
            </Field>
          )}

          {/* ── campos exclusivos de Pessoa Física ────────────────────────── */}
          {isPF && (
            <Field label="Data de nascimento" error={errors.dataNascimento}>
              <Input
                type="date"
                value={dataNascimento}
                onChange={(evento) => setDataNascimento(evento.target.value)}
                // impede datas futuras
                max={new Date().toISOString().split("T")[0]}
              />
            </Field>
          )}

          {isPF && (
            <Field
              label="Participante falecido"
              error={errors.participanteFalecido}
              hint={`${participanteFalecido.length}/50 caracteres`}
            >
              <Input
                value={participanteFalecido}
                maxLength={50}
                onChange={(evento) => setParticipanteFalecido(evento.target.value)}
                placeholder="Ex.: Falecido em 12/03/2020"
              />
            </Field>
          )}
          {/* ─────────────────────────────────────────────────────────────── */}

          <Field label="Código SAP" required={!opcionais.codigoSap} error={errors.codigoSap}>
            <Input
              value={codigoSap}
              maxLength={10}
              inputMode="numeric"
              onChange={(evento) => setCodigoSap(evento.target.value.replace(/\D/g, ""))}
              placeholder="Somente números"
            />
          </Field>

          <Field
            label="E-mail"
            required={!opcionais.email}
            error={errors.email}
            className="sm:col-span-2"
          >
            <Input
              type="email"
              value={email}
              maxLength={75}
              onChange={(evento) => setEmail(evento.target.value)}
              placeholder="contato@empresa.com"
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contatos</CardTitle>
          <CardDescription>
            Telefones são opcionais. Você pode adicionar quantos forem necessários.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2.5 lg:grid-cols-2">
          <PhoneList
            label="Telefone celular"
            placeholder="(XX) XXXXX-XXXX"
            values={celulares}
            error={errors.telefonesCelular}
            onChange={(idx, valor) => updateList(celulares, setCelulares, idx, maskCelular(valor))}
            onAdd={() => setCelulares([...celulares, ""])}
            onRemove={(idx) => setCelulares(celulares.filter((_, i) => i !== idx) || [""])}
          />
          <PhoneList
            label="Telefone fixo"
            placeholder="(XX) XXXX-XXXX"
            values={fixos}
            error={errors.telefonesFixo}
            onChange={(idx, valor) => updateList(fixos, setFixos, idx, maskFixo(valor))}
            onAdd={() => setFixos([...fixos, ""])}
            onRemove={(idx) => setFixos(fixos.filter((_, i) => i !== idx) || [""])}
          />
        </CardContent>
      </Card>

      <Separator />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => (janela ? janela.onCancelar() : navigate({ to: "/cadastros/pessoas" }))}
        >
          <X /> Cancelar
        </Button>
        {mode === "create" && !janela && (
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
          <Save /> {mode === "create" ? "Cadastrar" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}

// ─── componentes internos ────────────────────────────────────────────────────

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
      {hint && !error && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}

function PhoneList({
  label,
  placeholder,
  values,
  error,
  onChange,
  onAdd,
  onRemove,
}: {
  label: string;
  placeholder: string;
  values: string[];
  error?: string;
  onChange: (idx: number, v: string) => void;
  onAdd: () => void;
  onRemove: (idx: number) => void;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Label>{label}</Label>
        <Button type="button" size="sm" variant="ghost" onClick={onAdd}>
          <Plus /> Adicionar
        </Button>
      </div>
      <div className="space-y-2">
        {values.map((valor, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <Input
              value={valor}
              placeholder={placeholder}
              onChange={(evento) => onChange(idx, evento.target.value)}
              inputMode="numeric"
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={() => onRemove(idx)}
              aria-label="Remover"
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
