import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  History,
  FileText,
} from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";

import {
  IMPORT_COLUMNS,
  generateTemplateCSV,
  parseImportFile,
  validateRows,
  toConexo,
  type ImportRow,
  type ValidationResult,
} from "@/lib/conexos/import";
import {
  importarConexosHistoricos,
  useConexosAudit,
} from "@/lib/conexos/store";
import { useAuth } from "@/lib/auth";
import { downloadCSV } from "@/lib/conexos/export-csv";
import { TemplateLayoutDownload } from "@/components/conexos/template-download";


export const Route = createFileRoute("/_app/importacoes")({
  component: ImportacoesPage,
});

interface FileState {
  nome: string;
  rows: ImportRow[];
  unknownHeaders: string[];
  validation: ValidationResult;
}

function ImportacoesPage() {
  const { user } = useAuth();
  const audit = useConexosAudit();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<FileState | null>(null);
  const [importing, setImporting] = useState(false);
  const [lastReport, setLastReport] = useState<{
    arquivo: string;
    criados: number;
    erros: number;
    avisos: number;
    quando: string;
  } | null>(null);

  const importAudits = useMemo(
    () => audit.filter((a) => a.tipo === "IMPORTACAO"),
    [audit],
  );

  function handleTemplate() {
    downloadCSV("template-conexos-historico.csv", generateTemplateCSV());
  }

  async function handleFile(f: File) {
    const text = await f.text();
    const parsed = parseImportFile(text);
    const validation = validateRows(parsed.rows);
    setFile({
      nome: f.name,
      rows: parsed.rows,
      unknownHeaders: parsed.unknownHeaders,
      validation,
    });
  }

  function handleConfirm() {
    if (!file) return;
    setImporting(true);
    try {
      const validRows = file.rows.filter((_, idx) => {
        const hasError = file.validation.issues.some(
          (i) => i.rowIndex === idx + 1 && i.severity === "error",
        );
        return !hasError;
      });
      const registros = validRows.map(toConexo);
      const result = importarConexosHistoricos(registros, {
        arquivoNome: file.nome,
        usuario: user?.username,
        usuarioNome: user?.displayName,
        erros: file.validation.errorCount,
        avisos: file.validation.warningCount,
      });
      setLastReport({
        arquivo: file.nome,
        criados: result.criados,
        erros: file.validation.errorCount,
        avisos: file.validation.warningCount,
        quando: new Date().toLocaleString("pt-BR"),
      });
      toast.success(`${result.criados} registros importados com sucesso.`);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (e) {
      toast.error("Falha na importação: " + (e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Importações</h1>
        <p className="text-sm text-muted-foreground">
          Importação histórica de conexos a partir de planilhas legado.
        </p>
      </div>

      <Tabs defaultValue="historica" className="space-y-4">
        <TabsList>
          <TabsTrigger value="historica">
            <Upload className="mr-2 h-4 w-4" />
            Importação histórica
          </TabsTrigger>
          <TabsTrigger value="auditoria">
            <History className="mr-2 h-4 w-4" />
            Auditoria ({importAudits.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="historica" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-primary" />
                1. Template / layout
              </CardTitle>
              <CardDescription>
                Baixe o modelo com todos os campos suportados. Apenas{" "}
                <strong>Produto</strong> e <strong>Participante</strong> são
                obrigatórios. Os demais são opcionais — campos sem
                correspondência no cadastro são preservados em
                "Observações" com a tag [LEGADO].
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button onClick={handleTemplate} variant="outline">
                <Download className="mr-2 h-4 w-4" />
                Baixar template CSV
              </Button>
              <TemplateLayoutDownload variant="ghost" label="Ver versões e ajuda" />
              <span className="text-xs text-muted-foreground">
                Separador: <code>;</code> · Encoding: UTF-8 · Datas:{" "}
                <code>YYYY-MM-DD</code> ou <code>DD/MM/YYYY</code>
              </span>
            </CardContent>

          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-primary" />
                2. Upload do arquivo
              </CardTitle>
              <CardDescription>
                Selecione um arquivo CSV no layout do template.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
                className="block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-semibold file:text-primary-foreground hover:file:opacity-90"
              />
            </CardContent>
          </Card>

          {file && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  3. Pré-validação · {file.nome}
                </CardTitle>
                <CardDescription>
                  {file.rows.length} linhas lidas ·{" "}
                  <span className="text-emerald-600">
                    {file.validation.validCount} válidas
                  </span>{" "}
                  ·{" "}
                  <span className="text-amber-600">
                    {file.validation.warningCount} avisos
                  </span>{" "}
                  ·{" "}
                  <span className="text-destructive">
                    {file.validation.errorCount} erros
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {file.unknownHeaders.length > 0 && (
                  <Alert>
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Colunas não reconhecidas</AlertTitle>
                    <AlertDescription>
                      {file.unknownHeaders.join(", ")} — serão ignoradas.
                    </AlertDescription>
                  </Alert>
                )}

                {file.validation.issues.length > 0 && (
                  <div className="max-h-48 overflow-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-16">Linha</TableHead>
                          <TableHead className="w-24">Severidade</TableHead>
                          <TableHead className="w-40">Campo</TableHead>
                          <TableHead>Mensagem</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {file.validation.issues.slice(0, 200).map((iss, i) => (
                          <TableRow key={i}>
                            <TableCell>{iss.rowIndex}</TableCell>
                            <TableCell>
                              {iss.severity === "error" ? (
                                <Badge variant="destructive">erro</Badge>
                              ) : (
                                <Badge variant="secondary">aviso</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">{iss.field ?? "—"}</TableCell>
                            <TableCell className="text-xs">{iss.message}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                <div>
                  <h4 className="mb-2 text-sm font-semibold">
                    Pré-visualização (primeiras 10 linhas)
                  </h4>
                  <div className="max-h-72 overflow-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-12">#</TableHead>
                          {IMPORT_COLUMNS.slice(0, 8).map((c) => (
                            <TableHead key={c.key}>{c.header}</TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {file.rows.slice(0, 10).map((r, i) => (
                          <TableRow key={i}>
                            <TableCell className="text-xs text-muted-foreground">
                              {i + 1}
                            </TableCell>
                            {IMPORT_COLUMNS.slice(0, 8).map((c) => (
                              <TableCell key={c.key} className="text-xs">
                                {(r as Record<string, string>)[c.key] ?? ""}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t pt-3">
                  <div className="text-xs text-muted-foreground">
                    Importador:{" "}
                    <strong>{user?.displayName ?? user?.username ?? "—"}</strong>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => setFile(null)}>
                      Cancelar
                    </Button>
                    <Button
                      onClick={handleConfirm}
                      disabled={importing || file.validation.validCount === 0}
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Confirmar importação ({file.validation.validCount})
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {lastReport && (
            <Alert>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <AlertTitle>Importação concluída</AlertTitle>
              <AlertDescription>
                {lastReport.criados} registros criados a partir de{" "}
                <strong>{lastReport.arquivo}</strong> em {lastReport.quando}.{" "}
                {lastReport.erros > 0 && (
                  <span className="text-destructive">
                    {lastReport.erros} linhas com erro foram descartadas.
                  </span>
                )}
              </AlertDescription>
            </Alert>
          )}
        </TabsContent>

        <TabsContent value="auditoria">
          <Card>
            <CardHeader>
              <CardTitle>Log de auditoria — Importações</CardTitle>
              <CardDescription>
                Quem importou, quando, e quantos registros foram criados.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {importAudits.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma importação registrada ainda.
                </p>
              ) : (
                <div className="overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data/Hora</TableHead>
                        <TableHead>Usuário</TableHead>
                        <TableHead>Arquivo</TableHead>
                        <TableHead className="text-right">Registros</TableHead>
                        <TableHead className="text-right">Erros</TableHead>
                        <TableHead className="text-right">Avisos</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {importAudits.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="text-xs">
                            {new Date(a.criadoEm).toLocaleString("pt-BR")}
                          </TableCell>
                          <TableCell className="text-xs">
                            {a.usuarioNome ?? a.usuario ?? "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {a.arquivoNome ?? "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge variant="secondary">{a.quantidade}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {a.erros ? (
                              <span className="inline-flex items-center gap-1 text-destructive">
                                <XCircle className="h-3 w-3" />
                                {a.erros}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">0</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {a.avisos ? (
                              <span className="inline-flex items-center gap-1 text-amber-600">
                                <AlertTriangle className="h-3 w-3" />
                                {a.avisos}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">0</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
