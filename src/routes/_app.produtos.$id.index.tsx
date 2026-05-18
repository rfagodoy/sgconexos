import { createFileRoute, useParams, useNavigate, Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Trash2, Power, PowerOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  deleteProduto,
  toggleStatusProduto,
} from "@/lib/produtos/store";
import { fmtBRL, somaElenco } from "@/lib/produtos/types";
import { tiposObraStore, paisesStore, funcoesStore, orcamentoStore } from "@/lib/lookups/stores";
import { usePessoas } from "@/lib/pessoas/store";
import { useContratos } from "@/lib/contratos/store";
import { gerarConexosVenda, getConexosByProduto } from "@/lib/conexos/store";
import { Sparkles } from "lucide-react";

export const Route = createFileRoute("/_app/produtos/$id/")({
  component: ProdutoDetalhePage,
});

function fmtDate(d?: string) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function ProdutoDetalhePage() {
  const { id } = useParams({ from: "/_app/produtos/$id/" });
  const produto = useProduto(id);
  const navigate = useNavigate();
  const tiposObra = tiposObraStore.use();
  const paises = paisesStore.use();
  const funcoes = funcoesStore.use();
  const orcamentos = orcamentoStore.use();
  const pessoas = usePessoas();
  const contratos = useContratos();

  if (!produto) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Produto não encontrado</h1>
        <Button asChild>
          <Link to="/produtos">Voltar à listagem</Link>
        </Button>
      </div>
    );
  }

  const tipoObra = tiposObra.find((t) => t.id === produto.tipoObraId);
  const totalCalc = somaElenco(produto.elenco);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link to="/produtos"><ArrowLeft /> Voltar</Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">{produto.titulo}</h1>
          <div className="flex items-center gap-2">
            {tipoObra && (
              <Badge variant="outline">
                {tipoObra.codigo} — {tipoObra.nome}
              </Badge>
            )}
            {produto.status === "ATIVO" && (
              <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100">
                Ativo
              </Badge>
            )}
            {produto.status === "RASCUNHO" && (
              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                Rascunho
              </Badge>
            )}
            {produto.status === "INATIVO" && <Badge variant="secondary">Inativo</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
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
                  Será gravado um conexo com origem <strong>Venda</strong> para cada
                  integrante do elenco ({produto.elenco.length}). Conexos de venda
                  anteriores deste produto serão substituídos.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    const r = gerarConexosVenda(produto);
                    toast.success(`${r.criados} conexo(s) gerado(s).`);
                  }}
                >
                  Confirmar geração
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            variant="outline"
            onClick={() =>
              navigate({ to: "/produtos/$id/editar", params: { id: produto.id } })
            }
          >
            <Pencil /> Editar
          </Button>
          {produto.status !== "RASCUNHO" && (
            <Button
              variant="outline"
              onClick={() => {
                toggleStatusProduto(produto.id);
                toast.success(
                  produto.status === "ATIVO" ? "Produto inativado." : "Produto ativado.",
                );
              }}
            >
              {produto.status === "ATIVO" ? <PowerOff /> : <Power />}
              {produto.status === "ATIVO" ? "Inativar" : "Ativar"}
            </Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive"><Trash2 /> Excluir</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
                <AlertDialogDescription>
                  Esta ação é permanente.
                </AlertDialogDescription>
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
        </div>
      </div>

      <Tabs defaultValue="produto" className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4">
          <TabsTrigger value="produto">Produto</TabsTrigger>
          <TabsTrigger value="elenco">Elenco ({produto.elenco.length})</TabsTrigger>
          <TabsTrigger value="licenciamento">
            Licenciamento ({produto.licenciamentos.length})
          </TabsTrigger>
          <TabsTrigger value="reexibicoes">
            Reexibições ({produto.reexibicoes.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="produto">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dados da obra</CardTitle>
              <CardDescription>Informações principais e janelas.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Info label="Tipo de obra" value={tipoObra?.nome ?? "—"} />
              <Info label="Número de capítulos" value={produto.numeroCapitulos.toString()} />
              <Info
                label="Gravação"
                value={`${fmtDate(produto.dataInicioGravacao)} → ${fmtDate(produto.dataFimGravacao)}`}
              />
              <Info
                label="Exibição"
                value={`${fmtDate(produto.dataInicioExibicao)} → ${fmtDate(produto.dataFimExibicao)}`}
              />
              <Info
                label="Total pago ao elenco"
                value={fmtBRL(produto.totalPagoElenco)}
              />
              <Info label="Soma do elenco" value={fmtBRL(totalCalc)} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="elenco">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contrato</TableHead>
                    <TableHead>Pessoa</TableHead>
                    <TableHead>Função</TableHead>
                    <TableHead>Papel</TableHead>
                    <TableHead>Personagem</TableHead>
                    <TableHead>Fotos</TableHead>
                    <TableHead className="text-right">Valor pago</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {produto.elenco.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="h-20 text-center text-sm text-muted-foreground">
                        Sem registros de elenco.
                      </TableCell>
                    </TableRow>
                  )}
                  {produto.elenco.map((e) => {
                    const p = pessoas.find((x) => x.id === e.pessoaId);
                    const f = funcoes.find((x) => x.id === e.funcaoId);
                    const c = contratos.find((x) => x.id === e.contratoId);
                    return (
                      <TableRow key={e.id}>
                        <TableCell className="font-mono text-xs">
                          {c?.numeroContrato ?? "—"}
                        </TableCell>
                        <TableCell>{p?.nome ?? "—"}</TableCell>
                        <TableCell>{f?.nome ?? "—"}</TableCell>
                        <TableCell>{e.papel || "—"}</TableCell>
                        <TableCell>{e.personagem ?? "—"}</TableCell>
                        <TableCell>
                          {e.fotos && e.fotos.length > 0 ? (
                            <div className="flex gap-1">
                              {e.fotos.slice(0, 4).map((src, i) => (
                                <img
                                  key={i}
                                  src={src}
                                  alt=""
                                  className="h-8 w-8 rounded object-cover"
                                />
                              ))}
                              {e.fotos.length > 4 && (
                                <span className="self-center text-xs text-muted-foreground">
                                  +{e.fotos.length - 4}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtBRL(e.valorPago)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="licenciamento" className="space-y-4">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contrato (Venda)</TableHead>
                    <TableHead>Orçamento</TableHead>
                    <TableHead>Ordem</TableHead>
                    <TableHead>Data base</TableHead>
                    <TableHead>País</TableHead>
                    <TableHead>Janela</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Observações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {produto.licenciamentos.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="h-20 text-center text-sm text-muted-foreground">
                        Sem licenciamentos cadastrados.
                      </TableCell>
                    </TableRow>
                  )}
                  {produto.licenciamentos.map((l) => {
                    const c = contratos.find((x) => x.id === l.contratoId);
                    const pais = paises.find((x) => x.id === l.paisId);
                    const orc = orcamentos.find((x) => x.id === l.orcamentoId);
                    return (
                      <TableRow key={l.id}>
                        <TableCell className="font-mono text-xs">
                          {c?.numeroContrato ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {orc ? `${orc.codigo} — ${orc.nome}` : "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{l.ordem ?? "—"}</TableCell>
                        <TableCell className="text-xs tabular-nums">{fmtDate(l.dataBase)}</TableCell>
                        <TableCell>{pais ? `${pais.codigo} — ${pais.nome}` : "—"}</TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {fmtDate(l.janelaInicio)} → {fmtDate(l.janelaFim)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {fmtBRL(l.valor)}
                        </TableCell>
                        <TableCell className="max-w-[240px] text-xs text-muted-foreground">
                          {l.observacoes ?? "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <ConexosDoProduto produtoId={produto.id} />
        </TabsContent>

        <TabsContent value="reexibicoes">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Canal / Programa</TableHead>
                    <TableHead>Horário</TableHead>
                    <TableHead>Observações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {produto.reexibicoes.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} className="h-20 text-center text-sm text-muted-foreground">
                        Sem reexibições registradas.
                      </TableCell>
                    </TableRow>
                  )}
                  {produto.reexibicoes.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="tabular-nums">{fmtDate(r.data)}</TableCell>
                      <TableCell>{r.canal ?? "—"}</TableCell>
                      <TableCell className="tabular-nums">{r.horario ?? "—"}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {r.observacoes ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-medium">{value}</p>
    </div>
  );
}

function ConexosDoProduto({ produtoId }: { produtoId: string }) {
  const pessoas = usePessoas();
  const funcoes = funcoesStore.use();
  const list = getConexosByProduto(produtoId);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="h-4 w-4" /> Conexos gerados ({list.length})
        </CardTitle>
        <CardDescription>
          Conexos vinculados a este produto. Use o botão no topo para regerar.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pessoa</TableHead>
              <TableHead>Função</TableHead>
              <TableHead>Papel</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Gerado em</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                  Nenhum conexo gerado para este produto.
                </TableCell>
              </TableRow>
            )}
            {list.map((c) => {
              const pessoa = pessoas.find((p) => p.id === c.pessoaId);
              const funcao = funcoes.find((f) => f.id === c.funcaoId);
              return (
                <TableRow key={c.id}>
                  <TableCell>{pessoa?.nome ?? "—"}</TableCell>
                  <TableCell>{funcao?.nome ?? "—"}</TableCell>
                  <TableCell>{c.papel}</TableCell>
                  <TableCell>
                    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                      {c.origem === "VENDA" ? "Venda" : "Reexibição"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">
                    {new Date(c.criadoEm).toLocaleString("pt-BR")}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
