import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { useContrato, useContratoCarregando } from "@/lib/contratos/store";
import { TIPO_CONTRATO_LABEL, PAPEL_LABEL, fmtMoney, fmtPct } from "@/lib/contratos/types";
import { pessoaCardsByIds } from "@/lib/pessoas/actions";
import { useRegistrosPorIds } from "@/hooks/use-registros-por-ids";
import { TIPO_CADASTRO_BADGE } from "@/lib/pessoas/types";
import { moedasStore, paisesStore, indicesReajusteStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/contratos/$id/")({
  head: () => ({ meta: [{ title: "Contrato — Gestão de Conexos" }] }),
  component: ContratoDetailPage,
});

const buscarCartoesPessoa = (ids: string[]) => pessoaCardsByIds({ data: { ids } });

function fmtDate(d?: string) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function ContratoDetailPage() {
  const { id } = Route.useParams();
  const { has } = usePermissions();
  const canAlterar = has("contratos.alterar");
  const contrato = useContrato(id);
  const carregandoContrato = useContratoCarregando(id);
  // (1.1.13) Só as pessoas que são partes deste contrato — antes vinham todas.
  const pessoas = useRegistrosPorIds(
    contrato?.partes.map((p) => p.pessoaId) ?? [],
    buscarCartoesPessoa,
    (p) => p.id,
  );
  const moedas = moedasStore.use();
  const paises = paisesStore.use();
  const indices = indicesReajusteStore.use();

  if (!has("contratos.visualizar"))
    return <PermissionGuard permission="contratos.visualizar">{null}</PermissionGuard>;

  if (!contrato && carregandoContrato) {
    return <p className="text-sm text-muted-foreground">Carregando…</p>;
  }

  if (!contrato) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Contrato não encontrado.</p>
        <Button asChild variant="outline">
          <Link to="/contratos">Voltar à lista</Link>
        </Button>
      </div>
    );
  }

  const isServicos = contrato.tipoContrato === "SERVICOS_ARTISTICOS";
  const moeda = moedas.find((m) => m.id === contrato.moedaId);
  const pais = paises.find((p) => p.id === contrato.paisOrigemId);
  const indice = indices.find((i) => i.id === contrato.indiceReajusteId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild size="icon" variant="ghost">
            <Link to="/contratos">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight font-mono">
                {contrato.numeroContrato}
              </h1>
              <Badge
                className={
                  isServicos
                    ? "bg-indigo-100 text-indigo-700 hover:bg-indigo-100"
                    : "bg-amber-100 text-amber-800 hover:bg-amber-100"
                }
              >
                {TIPO_CONTRATO_LABEL[contrato.tipoContrato]}
              </Badge>
              {contrato.status === "INATIVO" && <Badge variant="secondary">Inativo</Badge>}
            </div>

            {/* sUse — Serviços artísticos */}
            {contrato.numeroContratoSUse && (
              <p className="text-sm text-muted-foreground">
                sUse / SAP: {contrato.numeroContratoSUse}
              </p>
            )}

            {/* sUse Licenciamento — Venda */}
            {contrato.numeroContratoSUseLicenciamento && (
              <p className="text-sm text-muted-foreground">
                sUse Licenciamento: {contrato.numeroContratoSUseLicenciamento}
              </p>
            )}
          </div>
        </div>
        {canAlterar && (
          <Button asChild>
            <Link to="/contratos/$id/editar" params={{ id: contrato.id }}>
              <Pencil /> Editar
            </Link>
          </Button>
        )}
      </div>

      <div className={`h-1 rounded-full ${isServicos ? "bg-indigo-500" : "bg-amber-500"}`} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Vigência e assinatura</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
            <Info label="Início" value={fmtDate(contrato.inicioVigencia)} />
            <Info label="Término" value={fmtDate(contrato.terminoVigencia)} />
            <Info label="Assinatura" value={fmtDate(contrato.dataAssinatura)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Financeiro e origem</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
            <Info label="Moeda" value={moeda ? `${moeda.codigo} — ${moeda.nome}` : "—"} />
            {/* Índice de reajuste só existe em Serviços Artísticos. */}
            {isServicos && (
              <Info
                label="Índice de reajuste"
                value={indice ? `${indice.codigo} — ${indice.nome}` : "—"}
              />
            )}
            <Info label="País de origem" value={pais ? `${pais.codigo} — ${pais.nome}` : "—"} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Envolvidos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {contrato.partes.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhum envolvido.</p>
          )}
          {contrato.partes.map((p, i) => {
            const pessoa = pessoas.porId.get(p.pessoaId);
            return (
              <div
                key={`${p.pessoaId}-${i}`}
                className="flex items-center justify-between gap-3 rounded-md border bg-background p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">
                    {pessoa?.nome ?? (pessoas.carregando ? "…" : "(pessoa removida)")}
                  </p>
                  {pessoa && (
                    <p className="text-xs text-muted-foreground">
                      <Badge variant="outline" className="mr-2">
                        {TIPO_CADASTRO_BADGE[pessoa.tipoCadastro]}
                      </Badge>
                      SAP {pessoa.codigoSap}
                    </p>
                  )}
                </div>
                <Badge variant="secondary">{PAPEL_LABEL[p.papel]}</Badge>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {contrato.financeiroVenda && (
        <Card className="border-l-4 border-l-amber-500">
          <CardHeader>
            <CardTitle className="text-base">Valores e percentuais (Venda)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-sm">
            {contrato.numeroContratoSUseLicenciamento && (
              <Info
                label="Cadastro sUse — Contrato licenciamento"
                value={contrato.numeroContratoSUseLicenciamento}
              />
            )}
            <Info
              label="Venda bruta"
              value={fmtMoney(contrato.financeiroVenda.vendaBruta, moeda?.codigo)}
            />
            <Info
              label="Taxa de conversão"
              value={contrato.financeiroVenda.taxaConversao.toLocaleString("pt-BR", {
                minimumFractionDigits: 4,
                maximumFractionDigits: 4,
              })}
            />
            <Info
              label="Deduções"
              value={fmtMoney(contrato.financeiroVenda.deducoes, moeda?.codigo)}
            />
            <Info
              label="Valor bruto do contrato"
              value={fmtMoney(contrato.financeiroVenda.valorBrutoContrato, moeda?.codigo)}
            />
            <Info
              label="Valor líquido (Repasse)"
              value={fmtMoney(contrato.financeiroVenda.valorLiquidoRepasse, moeda?.codigo)}
            />
            <div />
            <Info
              label="% sobre venda"
              value={fmtPct(contrato.financeiroVenda.percentualSobreVenda)}
            />
            <Info
              label="% sobre venda parcial"
              value={fmtPct(contrato.financeiroVenda.percentualSobreVendaParcial)}
            />
          </CardContent>
        </Card>
      )}

      {contrato.financeiroServicos && (
        <Card className="border-l-4 border-l-indigo-500">
          <CardHeader>
            <CardTitle className="text-base">Percentuais (Serviços artísticos)</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 text-sm">
            <Info
              label="% sobre reexibição"
              value={fmtPct(contrato.financeiroServicos.percentualSobreReexibicao)}
            />
            <Info
              label="% sobre reexibição parcial"
              value={fmtPct(contrato.financeiroServicos.percentualSobreReexibicaoParcial)}
            />
          </CardContent>
        </Card>
      )}

      {contrato.observacoes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Observações</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm">{contrato.observacoes}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Auditoria</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 text-xs text-muted-foreground">
          <Info label="Criado em" value={new Date(contrato.criadoEm).toLocaleString("pt-BR")} />
          <Info
            label="Atualizado em"
            value={new Date(contrato.atualizadoEm).toLocaleString("pt-BR")}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium text-foreground">{value}</p>
    </div>
  );
}
