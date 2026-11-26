import { createFileRoute, Link } from "@tanstack/react-router";
import { usePermissions } from "@/lib/auth/permissions";
import { useEffect, useState } from "react";
import {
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
  totalPagarReex: 0,
  totalPagarVenda: 0,
  valorPago: 0,
  dcAberto: 0,
  totalContratos: 0,
  totalProdutos: 0,
  totalParticipantes: 0,
};

export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: "Início — Gestão de Conexos" }] }),
  component: InicioRota,
});

/**
 * O painel mostra totais dos conexos: exige `conexos.visualizar` (1.4.28). Sem
 * ela, o Início só dá as boas-vindas — é a tela para onde o login leva.
 */
function InicioRota() {
  const { doPerfil } = usePermissions();
  const { user } = useAuth();
  if (doPerfil("conexos.visualizar")) return <InicioPage />;
  return (
    <div className="p-6">
      <h1 className="text-lg font-semibold">Olá, {user?.displayName ?? user?.username}</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Use o menu ao lado para abrir as telas do seu perfil.
      </p>
    </div>
  );
}

function InicioPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardResumo>(RESUMO_ZERO);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    getDashboardResumo()
      .then((resumo) => {
        setData(resumo);
        setErro(false);
      })
      // Engolir a falha em silêncio deixava a tela com zeros por toda parte,
      // indistinguível de uma base vazia — foi o que escondeu por semanas que a
      // consulta estava quebrada. Zero é um número; falha tem de aparecer.
      .catch((falha) => {
        console.error("[inicio] falha ao carregar o resumo:", falha);
        setErro(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const totalPagar = data.totalPagarReex + data.totalPagarVenda;
  const pctPago = totalPagar > 0 ? Math.round((data.valorPago / totalPagar) * 100) : 0;
  const pct = (valor: number) => (data.total > 0 ? Math.round((valor / data.total) * 100) : 0);

  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="space-y-4">
      {/*
        A saudação virou UMA LINHA.
        Era um bloco de ~110px com degradê, borda, halo desfocado e um ícone de
        48px — desenho de página inicial de produto, numa tela que o usuário abre
        dez vezes por dia e usa para conferir número. O cabeçalho flutuante logo
        acima já diz "Início", então o ícone e o título repetiam o que estava a
        30px de distância. O que sobrou é o que só existe aqui: o nome de quem
        entrou.
        A data saiu daqui quando o relógio entrou no cabeçalho (`Relogio`): ela
        passou a aparecer em TODA tela, e repeti-la por extenso logo abaixo era
        dizer duas vezes a mesma coisa em duas grafias diferentes.
      */}
      <header className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h1 className="text-base font-semibold tracking-tight text-foreground">
          {saudacao}, {user?.displayName?.split(" ")[0] ?? "bem-vindo"} 👋
        </h1>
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
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard
            href="/conexos"
            label="Total de conexos"
            value={loading ? "—" : data.total.toLocaleString("pt-BR")}
            icon={Link2}
            accent="blue"
            loading={loading}
          >
            {data.total > 0 && (
              <div className="space-y-1">
                <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="bg-violet-500" style={{ width: `${pct(data.venda)}%` }} />
                  <div className="bg-amber-500" style={{ width: `${pct(data.reexibicao)}%` }} />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                  <Legend color="bg-violet-500" label={`Venda ${pct(data.venda)}%`} />
                  <Legend color="bg-amber-500" label={`Reexib. ${pct(data.reexibicao)}%`} />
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
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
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
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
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
        <div className="grid gap-2.5 sm:grid-cols-3">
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
            label="Participantes"
            value={loading ? "—" : data.totalParticipantes.toLocaleString("pt-BR")}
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
    <section className="space-y-2">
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
  const cores = ACCENT[accent];
  const inner = (
    /*
      O cartão perdeu ~34px de altura, e quase tudo veio de respiro, não de
      conteúdo: ícone 36→28, rótulo e número na MESMA linha do ícone (eram três
      blocos empilhados), respiro interno 16→10.

      O `-translate-y` e a sombra grande no hover saíram junto: levantar o cartão
      do chão é gesto de cartão de vitrine, e numa tela de conferir número o
      movimento chama atenção para o lugar errado. A borda ao passar o mouse
      continua — ela diz "isto é clicável" sem mexer no layout.

      A faixa de cor no topo afinou de 4px para 2px: ela codifica a origem
      (venda/reexibição/pago), então fica; só não precisa de 4px para isso.
    */
    <Card className="group relative h-full overflow-hidden transition-colors duration-150 hover:border-primary/40">
      <div
        className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r to-transparent ${cores.grad}`}
      />
      <div className="flex h-full flex-col p-2.5">
        <div className="flex items-center gap-2">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${cores.badge}`}
          >
            {Icon && <Icon className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium leading-tight text-muted-foreground">
              {label}
            </p>
            {loading ? (
              <div className="mt-0.5 h-5 w-20 animate-pulse rounded bg-muted" />
            ) : (
              <p className="truncate text-lg font-bold leading-tight tabular-nums tracking-tight text-foreground">
                {value}
              </p>
            )}
          </div>
          {href && (
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/30 transition-colors group-hover:text-primary" />
          )}
        </div>
        {children && <div className="mt-auto pt-2">{children}</div>}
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
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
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

function fmtMoneyBR(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
