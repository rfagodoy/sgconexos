import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Link2,
  FileText,
  Package,
  Users,
  TrendingUp,
  ArrowRight,
  Coins,
  Repeat,
  Wallet,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { getDashboardResumo, type DashboardResumo } from "@/lib/dashboard/actions";
import { useAuth } from "@/lib/auth";

const RESUMO_ZERO: DashboardResumo = {
  total: 0,
  venda: 0,
  reexibicao: 0,
  importacao: 0,
  totalPagarReex: 0,
  totalPagarVenda: 0,
  valorPago: 0,
  dcAberto: 0,
  totalContratos: 0,
  totalProdutos: 0,
  totalPessoas: 0,
};

export const Route = createFileRoute("/_app/")({
  component: InicioPage,
});

function InicioPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResumo>(RESUMO_ZERO);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    getDashboardResumo()
      .then((r) => {
        setData(r);
        setErro(false);
      })
      // Engolir a falha em silêncio deixava a tela com zeros por toda parte,
      // indistinguível de uma base vazia — foi o que escondeu por semanas que a
      // consulta estava quebrada. Zero é um número; falha tem de aparecer.
      .catch((e) => {
        console.error("[inicio] falha ao carregar o resumo:", e);
        setErro(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const totalPagar = data.totalPagarReex + data.totalPagarVenda;
  const pctPago = totalPagar > 0 ? Math.round((data.valorPago / totalPagar) * 100) : 0;
  const pct = (v: number) => (data.total > 0 ? Math.round((v / data.total) * 100) : 0);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const hoje = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="space-y-8">
      {/* ── Hero ──────────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-6">
        <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary shadow-sm">
            <LayoutDashboard className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              {saudacao}, {user?.displayName?.split(" ")[0] ?? "bem-vindo"} 👋
            </h1>
            <p className="mt-0.5 text-sm capitalize text-muted-foreground">{hoje}</p>
          </div>
        </div>
      </header>

      {erro && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
          <p className="font-medium text-destructive">Não foi possível carregar o resumo.</p>
          <p className="mt-0.5 text-muted-foreground">
            Os números abaixo estão zerados por falha na consulta, não porque não há dados. O
            detalhe do erro está no console.
          </p>
        </div>
      )}

      {/* ── Conexos ───────────────────────────────────────────────────────── */}
      <Section title="Conexos" action={{ to: "/conexos", label: "Ver todos" }}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard
            href="/conexos"
            label="Total de conexos"
            value={loading ? "—" : data.total.toLocaleString("pt-BR")}
            icon={Link2}
            accent="blue"
            loading={loading}
          >
            {data.total > 0 && (
              <div className="space-y-1.5">
                <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                  <div className="bg-violet-500" style={{ width: `${pct(data.venda)}%` }} />
                  <div className="bg-amber-500" style={{ width: `${pct(data.reexibicao)}%` }} />
                  <div className="bg-teal-500" style={{ width: `${pct(data.importacao)}%` }} />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                  <Legend color="bg-violet-500" label={`Venda ${pct(data.venda)}%`} />
                  <Legend color="bg-amber-500" label={`Reexib. ${pct(data.reexibicao)}%`} />
                  {data.importacao > 0 && (
                    <Legend color="bg-teal-500" label={`Import. ${pct(data.importacao)}%`} />
                  )}
                </div>
              </div>
            )}
          </StatCard>

          <StatCard
            href="/conexos"
            label="Venda"
            value={loading ? "—" : data.venda.toLocaleString("pt-BR")}
            icon={Coins}
            accent="violet"
            loading={loading}
          >
            <Bar
              pct={pct(data.venda)}
              color="bg-violet-500"
              caption={`${pct(data.venda)}% do total`}
            />
          </StatCard>

          <StatCard
            href="/conexos"
            label="Reexibição"
            value={loading ? "—" : data.reexibicao.toLocaleString("pt-BR")}
            icon={Repeat}
            accent="amber"
            loading={loading}
          >
            <Bar
              pct={pct(data.reexibicao)}
              color="bg-amber-500"
              caption={`${pct(data.reexibicao)}% do total`}
            />
          </StatCard>
        </div>
      </Section>

      {/* ── Financeiro ────────────────────────────────────────────────────── */}
      <Section title="Financeiro" icon={TrendingUp}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total a pagar – Reexibição"
            value={fmtMoneyBR(data.totalPagarReex)}
            icon={Repeat}
            accent="orange"
            loading={loading}
          />
          <StatCard
            label="Total a pagar – Venda"
            value={fmtMoneyBR(data.totalPagarVenda)}
            icon={Coins}
            accent="orange"
            loading={loading}
          />
          <StatCard
            label="Valor pago"
            value={fmtMoneyBR(data.valorPago)}
            icon={CheckCircle2}
            accent="green"
            loading={loading}
          >
            <div className="space-y-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-1000"
                  style={{ width: `${Math.min(pctPago, 100)}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground/70">
                {pctPago}% do total comprometido
              </p>
            </div>
          </StatCard>
          <StatCard
            label="D.C. em aberto"
            value={fmtMoneyBR(data.dcAberto)}
            icon={Clock}
            accent={data.dcAberto > 0 ? "red" : "green"}
            loading={loading}
          />
        </div>
      </Section>

      {/* ── Cadastros ─────────────────────────────────────────────────────── */}
      <Section title="Cadastros">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            href="/contratos"
            label="Contratos"
            value={loading ? "—" : data.totalContratos.toLocaleString("pt-BR")}
            icon={FileText}
            accent="slate"
            loading={loading}
          />
          <StatCard
            href="/produtos"
            label="Produtos"
            value={loading ? "—" : data.totalProdutos.toLocaleString("pt-BR")}
            icon={Package}
            accent="slate"
            loading={loading}
          />
          <StatCard
            href="/cadastros/pessoas"
            label="Pessoas"
            value={loading ? "—" : data.totalPessoas.toLocaleString("pt-BR")}
            icon={Users}
            accent="slate"
            loading={loading}
          />
        </div>
      </Section>
    </div>
  );
}

// ─── Subcomponentes ──────────────────────────────────────────────────────────

type Accent = "blue" | "violet" | "amber" | "teal" | "orange" | "green" | "red" | "slate";

const ACCENT: Record<Accent, { badge: string; grad: string }> = {
  blue: { badge: "bg-blue-500/10 text-blue-600 dark:text-blue-400", grad: "from-blue-500/70" },
  violet: {
    badge: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    grad: "from-violet-500/70",
  },
  amber: { badge: "bg-amber-500/10 text-amber-600 dark:text-amber-400", grad: "from-amber-500/70" },
  teal: { badge: "bg-teal-500/10 text-teal-600 dark:text-teal-400", grad: "from-teal-500/70" },
  orange: {
    badge: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
    grad: "from-orange-500/70",
  },
  green: {
    badge: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    grad: "from-emerald-500/70",
  },
  red: { badge: "bg-red-500/10 text-red-600 dark:text-red-400", grad: "from-red-500/70" },
  slate: { badge: "bg-slate-500/10 text-slate-600 dark:text-slate-300", grad: "from-slate-400/70" },
};

function Section({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: { to: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {Icon && <Icon className="h-3.5 w-3.5" />}
          {title}
        </h2>
        {action && (
          <Link
            to={action.to}
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-primary"
          >
            {action.label} <ArrowRight className="h-3 w-3" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function StatCard({
  label,
  value,
  href,
  icon: Icon,
  accent = "slate",
  loading,
  children,
}: {
  label: string;
  value: string;
  href?: string;
  icon?: React.ComponentType<{ className?: string }>;
  accent?: Accent;
  loading?: boolean;
  children?: React.ReactNode;
}) {
  const a = ACCENT[accent];
  const inner = (
    <Card className="group relative h-full overflow-hidden border-border/60 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lg">
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r to-transparent ${a.grad}`} />
      <div className="flex h-full flex-col p-4">
        <div className="flex items-start justify-between">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${a.badge} transition-transform group-hover:scale-110`}
          >
            {Icon && <Icon className="h-5 w-5" />}
          </div>
          {href && (
            <ArrowRight className="h-4 w-4 text-muted-foreground/30 transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
          )}
        </div>
        <p className="mt-3 text-xs font-medium text-muted-foreground">{label}</p>
        {loading ? (
          <div className="mt-1.5 h-7 w-24 animate-pulse rounded bg-muted" />
        ) : (
          <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight text-foreground">
            {value}
          </p>
        )}
        {children && <div className="mt-auto pt-3">{children}</div>}
      </div>
    </Card>
  );

  if (href)
    return (
      <Link to={href} className="block h-full">
        {inner}
      </Link>
    );
  return inner;
}

function Bar({ pct, color, caption }: { pct: number; color: string; caption: string }) {
  return (
    <div className="space-y-1">
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full ${color} transition-all duration-1000`}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <p className="text-[11px] text-muted-foreground/70">{caption}</p>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} /> {label}
    </span>
  );
}

function fmtMoneyBR(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
