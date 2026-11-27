import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Pencil,
  Trash2,
  Power,
  PowerOff,
  Mail,
  Phone,
  Smartphone,
  Hash,
  IdCard,
  Cake,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/lib/toast";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { usePessoa, usePessoaCarregando, deletePessoa, toggleStatus } from "@/lib/pessoas/store";
import { TIPO_CADASTRO_LABEL, getDocumento } from "@/lib/pessoas/types";

export const Route = createFileRoute("/_app/cadastros/pessoas/$id/")({
  head: () => ({ meta: [{ title: "Cadastro — Gestão de Conexos" }] }),
  component: PessoaDetailPage,
});

function PessoaDetailPage() {
  const { id } = Route.useParams();
  const { has } = usePermissions();
  const canAlterar = has("cadastros.pessoas.alterar");
  const canExcluir = has("cadastros.pessoas.excluir");
  const pessoa = usePessoa(id);
  const carregando = usePessoaCarregando(id);
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!has("cadastros.pessoas.visualizar"))
    return <PermissionGuard permission="cadastros.pessoas.visualizar">{null}</PermissionGuard>;

  if (!pessoa && carregando) {
    return <p className="text-xs text-muted-foreground">Carregando…</p>;
  }

  if (!pessoa) {
    return (
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Cadastro não encontrado.</p>
        <Button asChild variant="outline">
          <Link to="/cadastros/pessoas">Voltar à lista</Link>
        </Button>
      </div>
    );
  }

  // true para qualquer Pessoa Física
  const isPF = pessoa.tipoCadastro === "PF_BRASILEIRA" || pessoa.tipoCadastro === "PF_ESTRANGEIRA";

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button asChild size="icon" variant="ghost">
            <Link to="/cadastros/pessoas">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[15px] font-semibold leading-tight">{pessoa.nome}</h1>
              {pessoa.status === "ATIVO" ? (
                <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">
                  Ativo
                </Badge>
              ) : (
                <Badge variant="secondary">Inativo</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {TIPO_CADASTRO_LABEL[pessoa.tipoCadastro]} · {getDocumento(pessoa)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canAlterar && (
            <Button
              variant="outline"
              onClick={() => {
                toggleStatus(pessoa.id, pessoa.status);
                toast.success(pessoa.status === "ATIVO" ? "Pessoa inativada." : "Pessoa ativada.");
              }}
            >
              {pessoa.status === "ATIVO" ? (
                <>
                  <PowerOff /> Inativar
                </>
              ) : (
                <>
                  <Power /> Ativar
                </>
              )}
            </Button>
          )}
          {canAlterar && (
            <Button
              variant="outline"
              onClick={() =>
                navigate({
                  to: "/cadastros/pessoas/$id/editar",
                  params: { id: pessoa.id },
                })
              }
            >
              <Pencil /> Editar
            </Button>
          )}
          {canExcluir && (
            <Button
              variant="outline"
              className="border-destructive/40 text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 /> Excluir
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-1.5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Informações cadastrais</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
            <Info
              icon={IdCard}
              label="Tipo de cadastro"
              value={TIPO_CADASTRO_LABEL[pessoa.tipoCadastro]}
            />
            <Info icon={Hash} label="Código SAP" value={pessoa.codigoSap} mono />
            {pessoa.cpf && <Info icon={IdCard} label="CPF" value={pessoa.cpf} mono />}
            {pessoa.cnpj && <Info icon={IdCard} label="CNPJ" value={pessoa.cnpj} mono />}
            {pessoa.numeroIdentificacao && (
              <Info
                icon={IdCard}
                label="Número de identificação"
                value={pessoa.numeroIdentificacao}
                mono
              />
            )}

            {/* ── campos exclusivos de Pessoa Física ────────────────────── */}
            {isPF && pessoa.dataNascimento && (
              <Info
                icon={Cake}
                label="Data de nascimento"
                value={new Date(pessoa.dataNascimento + "T00:00:00").toLocaleDateString("pt-BR")}
              />
            )}
            {isPF && pessoa.participanteFalecido && (
              <Info
                icon={UserX}
                label="Participante falecido"
                value={pessoa.participanteFalecido}
              />
            )}
            {/* ─────────────────────────────────────────────────────────── */}

            <Info icon={Mail} label="E-mail" value={pessoa.email} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contatos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <ContactList icon={Smartphone} label="Celulares" values={pessoa.telefonesCelular} />
            <Separator />
            <ContactList icon={Phone} label="Telefones fixos" values={pessoa.telefonesFixo} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Auditoria</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">Criado em</p>
              <p className="font-medium">{new Date(pessoa.criadoEm).toLocaleString("pt-BR")}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Última atualização</p>
              <p className="font-medium">{new Date(pessoa.atualizadoEm).toLocaleString("pt-BR")}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir cadastro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente. Para preservar histórico, considere inativar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                // Só sai da tela se o servidor aceitou (1.4.31); o aviso vem do store.
                void deletePessoa(pessoa.id).then((excluiu) => {
                  if (excluiu) navigate({ to: "/cadastros/pessoas" });
                });
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Info({
  icon: Icon,
  label,
  value,
  mono,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`text-sm font-medium ${mono ? "tabular-nums" : ""}`}>{value}</p>
      </div>
    </div>
  );
}

function ContactList({
  icon: Icon,
  label,
  values,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  values: string[];
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      {values.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum cadastrado.</p>
      ) : (
        <ul className="space-y-1">
          {values.map((valor, i) => (
            <li key={i} className="font-medium tabular-nums">
              {valor}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
