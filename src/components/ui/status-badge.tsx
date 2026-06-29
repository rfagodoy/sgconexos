import { cn } from "@/lib/utils";
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Lock,
  FileDown,
  Calculator,
} from "lucide-react";

export type StatusKind =
  | "pago"
  | "pendente"
  | "aprovado"
  | "cancelado"
  | "atencao"
  | "bloqueado"
  | "importado"
  | "calculado"
  | "neutro";

const STYLE: Record<StatusKind, { cls: string; icon?: typeof CheckCircle2; label?: string }> = {
  pago: {
    cls: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    icon: CheckCircle2,
  },
  pendente: {
    cls: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    icon: Clock,
  },
  aprovado: {
    cls: "bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    icon: CheckCircle2,
  },
  cancelado: {
    cls: "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
    icon: XCircle,
  },
  atencao: {
    cls: "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
    icon: AlertCircle,
  },
  bloqueado: {
    cls: "bg-zinc-200 text-zinc-700 border-zinc-300 dark:bg-zinc-500/20 dark:text-zinc-300 dark:border-zinc-500/30",
    icon: Lock,
  },
  importado: {
    cls: "bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    icon: FileDown,
  },
  calculado: {
    cls: "bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30",
    icon: Calculator,
  },
  neutro: { cls: "bg-muted text-muted-foreground border-border", icon: undefined },
};

export function StatusBadge({
  kind = "neutro",
  children,
  icon: showIcon = true,
  className,
}: {
  kind?: StatusKind;
  children: React.ReactNode;
  icon?: boolean;
  className?: string;
}) {
  const s = STYLE[kind];
  const Icon = s.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap",
        s.cls,
        className,
      )}
    >
      {showIcon && Icon && <Icon className="h-3 w-3" />}
      {children}
    </span>
  );
}

export function RecordStatus({ status }: { status: string }) {
  if (status === "ATIVO")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Ativo
      </span>
    );
  if (status === "RASCUNHO")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
        Rascunho
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />
      Inativo
    </span>
  );
}

/** Infere a categoria pelo texto da situação. */
export function inferStatusKind(label?: string | null): StatusKind {
  if (!label) return "neutro";
  const t = label.toLowerCase();
  if (t.includes("pago")) return "pago";
  if (t.includes("cancel")) return "cancelado";
  if (t.includes("aprov")) return "aprovado";
  if (t.includes("pend") || t.includes("aguard") || t.includes("anális")) return "pendente";
  if (t.includes("erro") || t.includes("rejeit")) return "cancelado";
  return "neutro";
}
