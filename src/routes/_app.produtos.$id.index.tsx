import { useCallback, useMemo } from "react";
import { createFileRoute, useParams, useNavigate, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Trash2, Power, PowerOff } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { usePermissions } from "@/lib/auth/permissions";
import { PermissionGuard } from "@/components/ui/permission-guard";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, type ColumnDef } from "@/components/conexos/data-table";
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
import {
  useProduto,
  useProdutoCarregando,
  deleteProduto,
  toggleStatusProduto,
} from "@/lib/produtos/store";
import { fmtCapitulos } from "@/lib/produtos/types";
import {
  tiposObraStore,
  funcoesStore,
  orcamentoStore,
  origemDespesaStore,
} from "@/lib/lookups/stores";
import { pessoasByIds } from "@/lib/pessoas/actions";
import { contratosByIds } from "@/lib/contratos/actions";
import { useRegistrosPorIds } from "@/hooks/use-registros-por-ids";
import { gerarConexosVenda } from "@/lib/conexos/store";
import { Sparkles } from "lucide-react";

const SHOW_ALL = Number.MAX_SAFE_INTEGER;

export const Route = createFileRoute("/_app/produtos/$id/")({
  head: () => ({ meta: [{ title: "Produto — Gestão de Conexos" }] }),
  component: ProdutoDetalhePage,
});

function fmtDate(data?: string) {
  if (!data) return "—";
  const [ano, mes, day] = data.split("-");
  return `${day}/${mes}/${ano}`;
}

function ProdutoDetalhePage() {
  const { id } = useParams({ from: "/_app/produtos/$id/" });
  const { has } = usePermissions();
  const canAlterar = has("produtos.alterar");
  const canExcluir = has("produtos.excluir");
  // Gerar conexos GRAVA em conexos, não em produtos: quem manda é a permissão
  // que o servidor cobra em `substituirConexos`.
  const canGerarConexos = has("conexos.editar");
  const produto = useProduto(id);
  const carregandoProduto = useProdutoCarregando(id);
  const navigate = useNavigate();
  const tiposObra = tiposObraStore.use();
  const funcoes = funcoesStore.use();
  const orcamentos = orcamentoStore.use();
  // Carrega "Origem da despesa" para preencher a coluna Origem ao gerar conexos.
  origemDespesaStore.use();
  const { user } = useAuth();

  // (1.1.13) Só os contratos e as pessoas que ESTE produto cita. Antes a tela
  // baixava todos os contratos e todas as pessoas para escrever meia dúzia de
  // números e nomes.
  const buscarContratos = useCallback((ids: string[]) => contratosByIds({ data: { ids } }), []);
  const buscarPessoas = useCallback((ids: string[]) => pessoasByIds({ data: { ids } }), []);
  const contratos = useRegistrosPorIds(
    [
      ...(produto?.elenco.map((membro) => membro.contratoId) ?? []),
      ...(produto?.licenciamentos.map((lic) => lic.contratoId) ?? []),
    ],
    buscarContratos,
    (contrato) => contrato.value,
  );
  const pessoas = useRegistrosPorIds(
    produto?.elenco.map((membro) => membro.pessoaId) ?? [],
    buscarPessoas,
    (pessoa) => pessoa.value,
  );
  const numeroContrato = (id: string | undefined) =>
    id ? contratos.porId.get(id)?.label : undefined;
  const funcoesById = useMemo(
    () => new Map(funcoes.map((funcao) => [funcao.id, funcao] as const)),
    [funcoes],
  );
  const orcamentosById = useMemo(
    () => new Map(orcamentos.map((orcamento) => [orcamento.id, orcamento] as const)),
    [orcamentos],
  );

  if (!has("produtos.visualizar"))
    return <PermissionGuard permission="produtos.visualizar">{null}</PermissionGuard>;

  if (!produto && carregandoProduto) {
    return <p className="text-xs text-muted-foreground">Carregando…</p>;
  }

  if (!produto) {
    return (
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold">Produto não encontrado</h1>
        <Button asChild>
          <Link to="/produtos">Voltar à listagem</Link>
        </Button>
      </div>
    );
  }

  const tipoObra = tiposObra.find((tipo) => tipo.id === produto.tipoObraId);

  const elencoColumns: ColumnDef<(typeof produto.elenco)[number]>[] = [
    {
      id: "contrato",
      header: "Contrato",
      type: "text",
      accessor: (membro) => numeroContrato(membro.contratoId) ?? "",
      width: 140,
      render: (membro) => (
        <span className="font-mono text-xs">{numeroContrato(membro.contratoId) ?? "—"}</span>
      ),
    },
    {
      id: "pessoa",
      header: "Pessoa",
      type: "text",
      accessor: (membro) => pessoas.porId.get(membro.pessoaId)?.label ?? "",
      width: 220,
      grow: true,
    },
    {
      id: "funcao",
      header: "Função",
      type: "text",
      accessor: (membro) => funcoesById.get(membro.funcaoId)?.nome ?? "",
      width: 160,
    },
    {
      id: "papel",
      header: "Papel",
      type: "text",
      accessor: (membro) => membro.papel || "",
      width: 160,
    },
    {
      id: "fotos",
      header: "Fotos",
      type: "text",
      accessor: (membro) => membro.fotos?.length ?? 0,
      width: 160,
      render: (membro) =>
        membro.fotos && membro.fotos.length > 0 ? (
          <div className="flex gap-1">
            {membro.fotos.slice(0, 4).map((src, i) => (
              <img key={i} src={src} alt="" className="h-5 w-5 rounded object-cover" />
            ))}
            {membro.fotos.length > 4 && (
              <span className="self-center text-xs text-muted-foreground">
                +{membro.fotos.length - 4}
              </span>
            )}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
  ];

  const licenciamentoColumns: ColumnDef<(typeof produto.licenciamentos)[number]>[] = [
    {
      id: "contrato",
      header: "Contrato (Venda)",
      type: "text",
      accessor: (lic) => numeroContrato(lic.contratoId) ?? "",
      width: 150,
      render: (lic) => (
        <span className="font-mono text-xs">{numeroContrato(lic.contratoId) ?? "—"}</span>
      ),
    },
    {
      id: "orcamento",
      header: "Orçamento",
      type: "text",
      accessor: (lic) => {
        const orc = orcamentosById.get(lic.orcamentoId ?? "");
        return orc ? `${orc.codigo} — ${orc.nome}` : "";
      },
      width: 220,
    },
    {
      id: "ordem",
      header: "Ordem",
      type: "number",
      accessor: (lic) => lic.ordem ?? null,
      width: 90,
    },
    {
      id: "dataBase",
      header: "Data base",
      type: "date",
      accessor: (lic) => lic.dataBase ?? "",
      width: 120,
    },
    {
      id: "observacoes",
      header: "Observações",
      type: "text",
      accessor: (lic) => lic.observacoes ?? "",
      width: 240,
      grow: true,
    },
  ];

  const reexibicaoColumns: ColumnDef<(typeof produto.reexibicoes)[number]>[] = [
    {
      id: "data",
      header: "Data",
      type: "date",
      accessor: (reexibicao) => reexibicao.data ?? "",
      width: 120,
    },
    {
      id: "canal",
      header: "Canal / Programa",
      type: "text",
      accessor: (reexibicao) => reexibicao.canal ?? "",
      width: 220,
    },
    {
      id: "horario",
      header: "Horário",
      type: "text",
      accessor: (reexibicao) => reexibicao.horario ?? "",
      width: 120,
    },
    {
      id: "observacoes",
      header: "Observações",
      type: "text",
      accessor: (reexibicao) => reexibicao.observacoes ?? "",
      width: 240,
      grow: true,
    },
  ];

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link to="/produtos">
              <ArrowLeft /> Voltar
            </Link>
          </Button>
          <h1 className="text-[15px] font-semibold leading-tight">{produto.titulo}</h1>
          <div className="flex items-center gap-2">
            {tipoObra && (
              <Badge variant="outline">
                {tipoObra.codigo} — {tipoObra.nome}
              </Badge>
            )}
            {produto.status === "ATIVO" && (
              <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Ativo</Badge>
            )}
            {produto.status === "RASCUNHO" && (
              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Rascunho</Badge>
            )}
            {produto.status === "INATIVO" && <Badge variant="secondary">Inativo</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canGerarConexos && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" disabled={produto.elenco.length === 0}>
                  <Sparkles /> Gerar conexos de venda
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Gerar conexos de venda?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Será gravado um conexo com origem <strong>Venda</strong> para cada integrante do
                    elenco ({produto.elenco.length}). Conexos de venda anteriores deste produto
                    serão substituídos.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={async () => {
                      const resultado = await gerarConexosVenda(produto, {
                        usuario: user?.username,
                        usuarioNome: user?.displayName,
                      });
                      toast.success(`${resultado.criados} conexo(s) gerado(s).`);
                    }}
                  >
                    Confirmar geração
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {canAlterar && (
            <Button
              variant="outline"
              onClick={() => navigate({ to: "/produtos/$id/editar", params: { id: produto.id } })}
            >
              <Pencil /> Editar
            </Button>
          )}
          {canAlterar && produto.status !== "RASCUNHO" && (
            <Button
              variant="outline"
              onClick={() => {
                toggleStatusProduto(produto.id, produto.status);
                toast.success(
                  produto.status === "ATIVO" ? "Produto inativado." : "Produto ativado.",
                );
              }}
            >
              {produto.status === "ATIVO" ? <PowerOff /> : <Power />}
              {produto.status === "ATIVO" ? "Inativar" : "Ativar"}
            </Button>
          )}
          {canExcluir && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="border-destructive/40 text-destructive hover:text-destructive"
                >
                  <Trash2 /> Excluir
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
                  <AlertDialogDescription>Esta ação é permanente.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => {
                      deleteProduto(produto.id);
                      toast.success("Produto excluído.");
                      navigate({ to: "/produtos" });
                    }}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    Excluir
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <Tabs defaultValue="produto" className="space-y-1.5">
        <TabsList>
          <TabsTrigger value="produto">Produto</TabsTrigger>
          <TabsTrigger value="elenco">Elenco ({produto.elenco.length})</TabsTrigger>
          <TabsTrigger value="licenciamento">
            Licenciamento ({produto.licenciamentos.length})
          </TabsTrigger>
          <TabsTrigger value="reexibicoes">Reexibições ({produto.reexibicoes.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="produto">
          <Card>
            <CardHeader>
              <CardTitle>Dados da obra</CardTitle>
              <CardDescription>Informações principais e janelas.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-x-2.5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-4">
              <Info label="Tipo de obra" value={tipoObra?.nome ?? "—"} />
              <Info label="Número de capítulos" value={fmtCapitulos(produto.numeroCapitulos)} />
              <Info
                label="Gravação"
                value={`${fmtDate(produto.dataInicioGravacao)} → ${fmtDate(produto.dataFimGravacao)}`}
              />
              <Info
                label="Exibição"
                value={`${fmtDate(produto.dataInicioExibicao)} → ${fmtDate(produto.dataFimExibicao)}`}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="elenco">
          <Card>
            <CardContent className="p-3">
              <DataTable
                gridId="produto-elenco"
                rows={produto.elenco}
                columns={elencoColumns}
                search=""
                pageSize={SHOW_ALL}
                getRowId={(membro) => membro.id}
                containerHeight=""
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="licenciamento" className="space-y-1.5">
          <Card>
            <CardContent className="p-3">
              <DataTable
                gridId="produto-licenciamentos"
                rows={produto.licenciamentos}
                columns={licenciamentoColumns}
                search=""
                pageSize={SHOW_ALL}
                getRowId={(lic) => lic.id}
                containerHeight=""
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reexibicoes">
          <Card>
            <CardContent className="p-3">
              <DataTable
                gridId="produto-reexibicoes"
                rows={produto.reexibicoes}
                columns={reexibicaoColumns}
                search=""
                pageSize={SHOW_ALL}
                getRowId={(reexibicao) => reexibicao.id}
                containerHeight=""
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-[12.5px] font-medium">{value}</p>
    </div>
  );
}
