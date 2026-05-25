import { Download, FileSpreadsheet, Info, History, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { downloadCSV } from "@/lib/conexos/export-csv";
import {
  CURRENT_TEMPLATE_VERSION,
  TEMPLATE_HELP_SECTIONS,
  TEMPLATE_VERSIONS,
  TEMPLATE_COLUMN_COUNT,
  generateVersionedTemplateCSV,
} from "@/lib/conexos/template-versions";

interface Props {
  /** Variante de exibição: botão completo ou ícone discreto. */
  variant?: "default" | "outline" | "ghost";
  size?: "sm" | "default";
  label?: string;
}

export function TemplateLayoutDownload({
  variant = "outline",
  size = "sm",
  label = "Layout de importação",
}: Props) {
  const handleDownload = () => {
    downloadCSV(
      `template-conexos-v${CURRENT_TEMPLATE_VERSION}.csv`,
      generateVersionedTemplateCSV(),
    );
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant={variant} size={size} className="h-9 gap-1">
          <FileSpreadsheet className="h-4 w-4" />
          {label}
          <Badge variant="secondary" className="ml-1 h-5 px-1.5 font-mono text-[10px]">
            v{CURRENT_TEMPLATE_VERSION}
          </Badge>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[420px] p-0">
        <div className="flex items-start gap-3 border-b bg-muted/30 p-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold">Template de importação</h4>
              <Badge variant="outline" className="font-mono text-[10px]">
                v{CURRENT_TEMPLATE_VERSION}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              CSV com {TEMPLATE_COLUMN_COUNT} colunas. Versionado e compatível com importação histórica.
            </p>
          </div>
        </div>

        <Tabs defaultValue="ajuda" className="p-3">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="ajuda" className="text-xs">
              <Info className="mr-1 h-3 w-3" /> Como preencher
            </TabsTrigger>
            <TabsTrigger value="historico" className="text-xs">
              <History className="mr-1 h-3 w-3" /> Histórico
            </TabsTrigger>
          </TabsList>

          <TabsContent value="ajuda" className="max-h-72 space-y-3 overflow-auto pt-3">
            {TEMPLATE_HELP_SECTIONS.map((s) => (
              <div key={s.title}>
                <h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {s.title}
                </h5>
                <ul className="space-y-1 text-xs">
                  {s.items.map((it, i) => (
                    <li key={i} className="flex gap-1.5">
                      <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" />
                      <span dangerouslySetInnerHTML={{ __html: it.replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">$1</code>') }} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </TabsContent>

          <TabsContent value="historico" className="max-h-72 space-y-3 overflow-auto pt-3">
            {TEMPLATE_VERSIONS.map((v, i) => (
              <div key={v.version} className="rounded-md border p-2.5">
                <div className="mb-1 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={i === 0 ? "default" : "secondary"}
                      className="font-mono text-[10px]"
                    >
                      v{v.version}
                    </Badge>
                    {i === 0 && (
                      <span className="text-[10px] uppercase tracking-wide text-emerald-600">
                        atual
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {v.publishedAt}
                  </span>
                </div>
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {v.changes.map((c, j) => (
                    <li key={j}>· {c}</li>
                  ))}
                </ul>
              </div>
            ))}
          </TabsContent>
        </Tabs>

        <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-3 py-2">
          <span className="text-[11px] text-muted-foreground">UTF-8 · separador `;`</span>
          <Button size="sm" onClick={handleDownload} className="h-8 gap-1">
            <Download className="h-3.5 w-3.5" />
            Baixar template
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
