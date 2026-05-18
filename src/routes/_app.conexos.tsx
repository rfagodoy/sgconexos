import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Sparkles, ScrollText } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useConexos, useConexosAudit } from "@/lib/conexos/store";
import { ORIGEM_CONEXO_LABEL, type OrigemConexo } from "@/lib/conexos/types";
import { useProdutos } from "@/lib/produtos/store";
import { usePessoas } from "@/lib/pessoas/store";
import { useContratos } from "@/lib/contratos/store";
import { funcoesStore } from "@/lib/lookups/stores";

export const Route = createFileRoute("/_app/conexos")({
  component: ConexosPage,
});

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR");
}

function ConexosPage() {
  const conexos = useConexos();
  const audit = useConexosAudit();
  const produtos = useProdutos();
  const pessoas = usePessoas();
  const contratos = useContratos();
  const funcoes = funcoesStore.use();
  const [busca, setBusca] = useState("");
  const [origem, setOrigem] = useState<"TODAS" | OrigemConexo>("TODAS");
  const [produtoId, setProdutoId] = useState<string>("TODOS");

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return conexos.filter((c) => {
      if (origem !== "TODAS" && c.origem !== origem) return false;
      if (produtoId !== "TODOS" && c.produtoId !== produtoId) return false;
      if (!q) return true;
      const pessoa = pessoas.find((p) => p.id === c.pessoaId)?.nome ?? "";
      const produto = produtos.find((p) => p.id === c.produtoId)?.titulo ?? "";
      return (
        pessoa.toLowerCase().includes(q) ||
        produto.toLowerCase().includes(q) ||
        c.papel.toLowerCase().includes(q)
      );
    });
  }, [conexos, busca, origem, produtoId, pessoas, produtos]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Conexos</h1>
        <p className="text-sm text-muted-foreground">
          Registros de direitos conexos gerados a partir do elenco, contratos e reexibições.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Filtros</CardTitle>
          <CardDescription>Refine por origem, produto ou participante.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[1fr_180px_240px]">
          <Input
            placeholder="Buscar por pessoa, produto ou papel..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <Select value={origem} onValueChange={(v) => setOrigem(v as typeof origem)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODAS">Todas as origens</SelectItem>
              <SelectItem value="VENDA">Venda</SelectItem>
              <SelectItem value="REEXIBICAO">Reexibição</SelectItem>
            </SelectContent>
          </Select>
          <Select value={produtoId} onValueChange={setProdutoId}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="TODOS">Todos os produtos</SelectItem>
              {produtos.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.titulo}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4" /> Registros de conexos
          </CardTitle>
          <CardDescription>
            {filtrados.length} de {conexos.length} registro(s)
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Produto</TableHead>
                <TableHead>Pessoa</TableHead>
                <TableHead>Função</TableHead>
                <TableHead>Papel</TableHead>
                <TableHead>Contrato</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead>Gerado em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-sm text-muted-foreground">
                    Nenhum conexo gerado. Use o botão “Gerar conexos de venda” no
                    cadastro do produto.
                  </TableCell>
                </TableRow>
              )}
              {filtrados.map((c) => {
                const prod = produtos.find((p) => p.id === c.produtoId);
                const pessoa = pessoas.find((p) => p.id === c.pessoaId);
                const contrato = contratos.find((x) => x.id === c.contratoId);
                const funcao = funcoes.find((f) => f.id === c.funcaoId);
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      {prod ? (
                        <Link
                          to="/produtos/$id"
                          params={{ id: prod.id }}
                          className="font-medium hover:underline"
                        >
                          {prod.titulo}
                        </Link>
                      ) : "—"}
                    </TableCell>
                    <TableCell>{pessoa?.nome ?? "—"}</TableCell>
                    <TableCell>{funcao?.nome ?? "—"}</TableCell>
                    <TableCell>{c.papel}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {contrato?.numeroContrato ?? "—"}
                    </TableCell>
                    <TableCell>
                      {c.origem === "VENDA" ? (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                          {ORIGEM_CONEXO_LABEL[c.origem]}
                        </Badge>
                      ) : (
                        <Badge className="bg-indigo-100 text-indigo-800 hover:bg-indigo-100">
                          {ORIGEM_CONEXO_LABEL[c.origem]}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {fmtDateTime(c.criadoEm)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4" /> Auditoria de gerações
          </CardTitle>
          <CardDescription>Histórico das execuções da ação “Gerar conexos”.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Produto</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead className="text-right">Qtd.</TableHead>
                <TableHead>Detalhes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {audit.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                    Sem registros de auditoria.
                  </TableCell>
                </TableRow>
              )}
              {audit.map((a) => {
                const prod = produtos.find((p) => p.id === a.produtoId);
                return (
                  <TableRow key={a.id}>
                    <TableCell className="text-xs tabular-nums">{fmtDateTime(a.criadoEm)}</TableCell>
                    <TableCell>{prod?.titulo ?? a.produtoId}</TableCell>
                    <TableCell>{ORIGEM_CONEXO_LABEL[a.origem]}</TableCell>
                    <TableCell className="text-right tabular-nums">{a.quantidade}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.detalhes}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
