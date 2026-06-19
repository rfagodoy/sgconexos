import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  LayoutDashboard, Link2, FileText, Package, Users,
  TrendingUp, ArrowRight,
} from "lucide-react";
import { Card } from "@/components/ui/card";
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
    const totalPagarReex = sum("totalPagarReexibicao");
    const totalPagarVenda = sum("totalPagarVenda");
    const valorPago = sum("valorPago");
    const totalPagar = totalPagarReex + totalPagarVenda;
    return {
      total: conexos.length,
      venda: conexos.filter((c) => c.origem === "VENDA").length,
      reexibicao: conexos.filter((c) => c.origem === "REEXIBICAO").length,
      importacao: conexos.filter((c) => c.origem === "IMPORTACAO").length,
      totalPagarReex,
      totalPagarVenda,
      valorPago,
      totalPagar,
      pctPago: totalPagar > 0 ? Math.round((valorPago / totalPagar) * 100) : 0,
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
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
          <LayoutDashboard className="h-4 w-4" />
        </div>
        <div>
          <h1 className="text-lg font-medium tracking-tight">
            {saudacao}, {user?.displayName?.split(" ")[0] ?? "bem-vindo"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Resumo geral do Sistema de Gestão de Conexos.
          </p>
        </div>
      </header>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Conexos
          </h2>
          <Link to="/conexos" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors">
            Ver todos <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            href="/conexos"
            label="Total de conexos"
            value={resumo.total.toLocaleString("pt-BR")}
            icon={Link2}
            accent="blue"
          />
          <StatCard
            href="/conexos"
            label="Venda"
            value={resumo.venda.toLocaleString("pt-BR")}
            sub={resumo.total > 0 ? `${Math.round((resumo.venda / resumo.total) * 100)}% do total` : undefined}
            accent="violet"
          />
          <StatCard
            href="/conexos"
            label="Reexibição"
            value={resumo.reexibicao.toLocaleString("pt-BR")}
            sub={resumo.total > 0 ? `${Math.round((resumo.reexibicao / resumo.total) * 100)}% do total` : undefined}
            accent="amber"
          />
          <StatCard
            href="/conexos"
            label="Importação"
            value={resumo.importacao.toLocaleString("pt-BR")}
            sub={resumo.total > 0 ? `${Math.round((resumo.importacao / resumo.total) * 100)}% do total` : undefined}
            accent="teal"
          />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5" /> Financeiro
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total a pagar – Reexibição"
            value={fmtMoneyBR(resumo.totalPagarReex)}
            accent="orange"
          />
          <StatCard
            label="Total a pagar – Venda"
            value={fmtMoneyBR(resumo.totalPagarVenda)}
            accent="orange"
          />
          <StatCard
            label="Valor pago"
            value={fmtMoneyBR(resumo.valorPago)}
            accent="green"
            progress={resumo.pctPago}
            sub={`${resumo.pctPago}% do total comprometido`}
          />
          <StatCard
            label="DC em aberto"
            value={fmtMoneyBR(resumo.dcAberto)}
            accent={resumo.dcAberto > 0 ? "red" : "green"}
          />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          Cadastros
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard href="/contratos" label="Contratos" value={resumo.totalContratos.toLocaleString("pt-BR")} icon={FileText} accent="slate" />
          <StatCard href="/produtos" label="Produtos" value={resumo.totalProdutos.toLocaleString("pt-BR")} icon={Package} accent="slate" />
          <StatCard href="/cadastros/pessoas" label="Pessoas" value={resumo.totalPessoas.toLocaleString("pt-BR")} icon={Users} accent="slate" />
        </div>
      </section>
    </div>
  );
}

type Accent = "blue" | "violet" | "amber" | "teal" | "orange" | "green" | "red" | "slate";

const ACCENT_DOT: Record<Accent, string> = {
  blue:   "bg-blue-500",
  violet: "bg-violet-500",
  amber:  "bg-amber-500",
  teal:   "bg-teal-500",
  orange: "bg-orange-500",
  green:  "bg-emerald-500",
  red:    "bg-red-500",
  slate:  "bg-slate-400",
};

function StatCard({
  label,
  value,
  sub,
  href,
  icon: Icon,
  accent = "slate",
  progress,
}: {
  label: string;
  value: string;
  sub?: string;
  href?: string;
  icon?: React.ComponentType<{ className?: string }>;
  accent?: Accent;
  progress?: number;
}) {
  const inner = (
    <Card className={href ? "group hover:shadow-md transition-shadow cursor-pointer" : ""}>
      <div className="px-4 pb-4 pt-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full shrink-0 ${ACCENT_DOT[accent]}`} />
            <p className="text-xs text-muted-foreground leading-tight">{label}</p>
          </div>
          {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground/40" />}
          {href && !Icon && (
            <ArrowRight className="h-3 w-3 text-muted-foreground/30 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          )}
        </div>
        <p className="text-xl font-semibold tabular-nums tracking-tight">{value}</p>
        {sub && <p className="text-[11px] text-muted-foreground/70">{sub}</p>}
        {progress !== undefined && (
          <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-700"
              style={{ width: `${Math.min(progress, 100)}%` }}
            />
          </div>
        )}
      </div>
    </Card>
  );

  if (href) return <Link to={href}>{inner}</Link>;
  return inner;
}

function fmtMoneyBR(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
