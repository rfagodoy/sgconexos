/**
 * Começar uma conferência (1.1.15): a planilha do SharePoint e com o que ela é
 * comparada. Nada para configurar — as colunas são reconhecidas sozinhas.
 *
 * O envio vai pela rota própria com `XMLHttpRequest`, que é o que informa
 * quanto do arquivo já subiu: a planilha do cliente tem ~48 MB.
 */
import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import type { CargaParaConferir } from "@/lib/conexos/conferencia/acoes";
import {
  CAB_IMPORT,
  CAB_NOME,
  CAMINHO_ENVIO_CONFERENCIA,
} from "@/lib/conexos/conferencia/protocolo";

const mb = (bytes: number) =>
  (bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function enviar(
  file: File,
  importId: string | null,
  aoAvancar: (enviados: number) => void,
): Promise<{ id: string }> {
  return new Promise((ok, falha) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", CAMINHO_ENVIO_CONFERENCIA);
    xhr.withCredentials = true;
    xhr.setRequestHeader(CAB_NOME, encodeURIComponent(file.name));
    if (importId) xhr.setRequestHeader(CAB_IMPORT, importId);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (evento) => aoAvancar(evento.lengthComputable ? evento.loaded : 0);
    xhr.onerror = () => falha(new Error("A conexão com o servidor caiu durante o envio."));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          ok(JSON.parse(xhr.responseText));
        } catch {
          falha(new Error("Resposta inválida do servidor."));
        }
      } else falha(new Error(xhr.responseText || `HTTP ${xhr.status}`));
    };
    xhr.send(file);
  });
}

export function NovaConferencia({
  onCriada,
  onCancelar,
}: {
  onCriada: (id: string) => void;
  onCancelar?: () => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [alcance, setAlcance] = useState<"BASE" | "CARGA">("BASE");
  const [cargas, setCargas] = useState<CargaParaConferir[] | null>(null);
  const [carga, setCarga] = useState<string>("");
  const [enviados, setEnviados] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void import("@/lib/conexos/conferencia/acoes")
      .then(({ cargasParaConferir }) => cargasParaConferir())
      .then((lista) => {
        setCargas(lista);
        if (lista[0]) setCarga(lista[0].importId);
      })
      .catch(() => setCargas([]));
  }, []);

  const escolher = (arquivoEscolhido: File | undefined) => {
    if (!arquivoEscolhido) return;
    if (!/\.xlsx$/i.test(arquivoEscolhido.name)) {
      toast.error(
        `"${arquivoEscolhido.name}" não é um arquivo .xlsx. Abra a planilha no Excel e use Salvar como → Pasta de Trabalho do Excel (.xlsx).`,
      );
      return;
    }
    setArquivo(arquivoEscolhido);
  };

  const conferir = async () => {
    if (!arquivo) return;
    setEnviados(0);
    try {
      const criada = await enviar(arquivo, alcance === "CARGA" ? carga : null, setEnviados);
      onCriada(criada.id);
    } catch (erro) {
      setEnviados(null);
      toast.error((erro as Error).message);
    }
  };

  const enviando = enviados !== null;
  const pct = arquivo && enviados !== null ? Math.round((enviados / arquivo.size) * 100) : 0;

  return (
    <section className="grid gap-2.5 rounded-xl border border-[var(--vidro-borda)] bg-[var(--vidro-cartao)] p-3">
      <div className="grid gap-1.5">
        <h3 className="text-[13.5px] font-semibold">Conferir com o SharePoint</h3>
        <p className="max-w-prose text-xs text-muted-foreground">
          Envie a planilha do SharePoint. O sistema compara conexo por conexo, mostra o que está
          diferente e explica o porquê. Nenhum dado do sistema é alterado.
        </p>
      </div>

      <button
        type="button"
        onClick={() => entrada.current?.click()}
        onDragOver={(evento) => {
          evento.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(evento) => {
          evento.preventDefault();
          setArrastando(false);
          escolher(evento.dataTransfer.files?.[0]);
        }}
        disabled={enviando}
        className={cn(
          "flex items-center gap-3 rounded-lg border-2 border-dashed bg-muted/40 p-2.5 text-left text-[12.5px] transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          arrastando && "border-primary bg-primary/5",
        )}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-card text-primary">
          <Upload className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {arquivo ? arquivo.name : "Arraste a planilha aqui ou clique para escolher"}
          </span>
          <span className="block text-xs text-muted-foreground">
            {arquivo
              ? `${mb(arquivo.size)} MB · clique para trocar`
              : "A planilha exportada do SharePoint, em .xlsx. Pode ser grande: 165 mil linhas levam uns minutos."}
          </span>
        </span>
      </button>
      <input
        ref={entrada}
        type="file"
        accept=".xlsx"
        className="hidden"
        onChange={(evento) => {
          escolher(evento.target.files?.[0]);
          evento.target.value = "";
        }}
      />

      <div className="grid gap-2">
        <p className="text-xs font-semibold">Comparar com</p>
        <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
          {(
            [
              [
                "BASE",
                "Os conexos do sistema",
                "Todos os conexos das origens que estão no sistema.",
              ],
              [
                "CARGA",
                "Uma importação",
                "Só os conexos de uma carga. Diz também se o erro veio da planilha importada.",
              ],
            ] as const
          ).map(([opcao, titulo, descricao]) => (
            <button
              key={opcao}
              type="button"
              onClick={() => setAlcance(opcao)}
              disabled={enviando || (opcao === "CARGA" && cargas?.length === 0)}
              aria-pressed={alcance === opcao}
              className={cn(
                "grid gap-0 rounded-lg border bg-card px-2.5 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
                alcance === opcao && "border-primary bg-primary/5 ring-1 ring-primary",
              )}
            >
              <span className="text-[12.5px] font-semibold">{titulo}</span>
              <span className="text-xs text-muted-foreground">
                {opcao === "CARGA" && cargas?.length === 0
                  ? "Nenhuma importação aplicada ainda."
                  : descricao}
              </span>
            </button>
          ))}
        </div>
        {alcance === "CARGA" && cargas && cargas.length > 0 && (
          <label className="grid gap-0.5 text-xs">
            <span className="text-muted-foreground">Qual importação</span>
            <select
              value={carga}
              onChange={(evento) => setCarga(evento.target.value)}
              disabled={enviando}
              className="h-[26px] rounded-[7px] border bg-card px-2 text-[12.5px]"
            >
              {cargas.map((opcaoCarga) => (
                <option key={opcaoCarga.importId} value={opcaoCarga.importId}>
                  {new Date(opcaoCarga.criadoEm).toLocaleDateString("pt-BR")} ·{" "}
                  {opcaoCarga.arquivoNome} · {opcaoCarga.quantidade.toLocaleString("pt-BR")} conexos
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {enviando && arquivo && (
        <div className="grid gap-1.5">
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {pct < 100
              ? `Enviando… ${mb(enviados ?? 0)} de ${mb(arquivo.size)} MB`
              : "Planilha enviada. Começando a conferência…"}
          </p>
        </div>
      )}

      <div className="flex justify-end gap-2">
        {onCancelar && (
          <Button variant="ghost" onClick={onCancelar} disabled={enviando}>
            Voltar
          </Button>
        )}
        <Button
          onClick={() => void conferir()}
          disabled={!arquivo || enviando || (alcance === "CARGA" && !carga)}
        >
          Conferir
        </Button>
      </div>
    </section>
  );
}
