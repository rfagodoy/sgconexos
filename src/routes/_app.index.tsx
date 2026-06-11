import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { LayoutDashboard } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useConexos } from "@/lib/conexos/store";
import { useProdutos } from "@/lib/produtos/store";
import { useContratos } from "@/lib/contratos/store";
import { usePessoas } from "@/lib/pessoas/store";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/")({
  component: InicioPage,
});

function InicioPage() {
  const { user } = useAuth();
  const conexos = useConexos();
  const produtos = useProdutos();
  const contratos = useContratos();
  const pessoas = usePessoas();

  const resumo = useMemo(() => {
    const sum = (k: keyof (typeof conexos)[0]) =>
      conexos.reduce((acc, c) => acc + (typeof c[k] === "number" ? (c[k] as number) : 0), 0);
    return {
      total: conexos.length,
      venda: conexos.filter((c) => c.origem === "VENDA").length,
      reexibicao: conexos.filter((c) => c.origem === "REEXIBICAO").length,
      importacao: conexos.filter((c) => c.origem === "IMPORTACAO").length,
      totalPagarReex: sum("totalPagarReexibicao"),
      totalPagarVenda: sum("totalPagarVenda"),
      valorPago: sum("valorPago"),
      dcAberto: sum("dcBruto") - sum("dcPagos"),
      totalContratos: contratos.length,
      totalProdutos: produtos.length,
      totalPessoas: pessoas.length,
    };
  }, [conexos, contratos, produtos, pessoas]);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
          <LayoutDashboard className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {saudacao}, {user?.displayName?.split(" ")[0] ?? "bem-vindo"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Resumo geral do Sistema de Gestão de Conexos.
          </p>
        </div>
      </header>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
          Conexos
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ResumoCard title="Total de conexos" value={resumo.total.toLocaleString("pt-BR")} />
          <ResumoCard title="Venda" value={resumo.venda.toLocaleString("pt-BR")} />
          <ResumoCard title="Reexibição" value={resumo.reexibicao.toLocaleString("pt-BR")} />
          <ResumoCard title="Importação" value={resumo.importacao.toLocaleString("pt-BR")} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
          Financeiro
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <ResumoCard title="Total a pagar – Reexibição" value={fmtMoneyBR(resumo.totalPagarReex)} />
          <ResumoCard title="Total a pagar – Venda" value={fmtMoneyBR(resumo.totalPagarVenda)} />
          <ResumoCard title="Valor pago" value={fmtMoneyBR(resumo.valorPago)} />
          <ResumoCard title="DC em aberto" value={fmtMoneyBR(resumo.dcAberto)} />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
          Cadastros
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <ResumoCard title="Contratos" value={resumo.totalContratos.toLocaleString("pt-BR")} />
          <ResumoCard title="Produtos" value={resumo.totalProdutos.toLocaleString("pt-BR")} />
          <ResumoCard title="Pessoas" value={resumo.totalPessoas.toLocaleString("pt-BR")} />
        </div>
      </section>
    </div>
  );
}

function ResumoCard({ title, value }: { title: string; value: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-xl tabular-nums">{value}</CardTitle>
      </CardHeader>
    </Card>
  );
}

function fmtMoneyBR(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
