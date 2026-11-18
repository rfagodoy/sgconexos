/**
 * Acompanha, na tela, as exportações geradas no servidor (1.4.27).
 *
 * A pessoa pede a planilha e continua trabalhando. Um aviso mostra o andamento
 * e, quando o arquivo fica pronto, vira um botão "Baixar". O acompanhamento não
 * pertence a nenhuma tela: é um relógio só, do módulo, que segue rodando quando
 * a pessoa sai de Conexos — e é retomado ao recarregar a página, porque a
 * situação vem do servidor.
 *
 * Só consulta o servidor enquanto há o que mostrar: a cada 2 s com exportação
 * em andamento, a cada 15 s com planilha pronta esperando o download, e nunca
 * quando não há nenhuma.
 */
import { toast } from "@/lib/toast";
import { cancelarExportacaoConexos, listarExportacoesConexos } from "./actions";
import { CAMINHO_EXPORTACAO_CONEXOS, type ExportacaoDeConexos } from "./protocolo-exportacao";

const CHAVE_DISPENSADAS = "sg.exportacoes.dispensadas";
const numero = (n: number) => n.toLocaleString("pt-BR");
const idDoAviso = (id: string) => `exportacao-${id}`;

/** Avisos que a pessoa fechou: não voltam ao recarregar a página. */
function dispensadas(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_DISPENSADAS) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function dispensar(id: string): void {
  try {
    localStorage.setItem(CHAVE_DISPENSADAS, JSON.stringify([...dispensadas(), id].slice(-20)));
  } catch {
    // Sem armazenamento local o aviso só volta a aparecer ao recarregar.
  }
}

function baixar(e: ExportacaoDeConexos): void {
  const a = document.createElement("a");
  a.href = `${CAMINHO_EXPORTACAO_CONEXOS}?id=${encodeURIComponent(e.id)}`;
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
  dispensar(e.id);
  toast.dismiss(idDoAviso(e.id));
}

export function textoDoAndamento(e: ExportacaoDeConexos): string {
  if (e.situacao === "FILA") return "Exportação na fila: há outra planilha sendo gerada.";
  if (e.total > 0)
    return `Gerando a planilha: ${numero(Math.min(e.linhas, e.total))} de ${numero(e.total)} linhas.`;
  return "Gerando a planilha: preparando a consulta.";
}
export function textoDaPronta(e: ExportacaoDeConexos): string {
  const mb = e.bytes / 1048576;
  const tamanho =
    mb >= 1 ? `${numero(Math.round(mb))} MB` : `${numero(Math.ceil(e.bytes / 1024))} KB`;
  return `Planilha pronta: ${numero(e.linhas)} ${e.linhas === 1 ? "linha" : "linhas"} (${tamanho}).`;
}

let relogio: ReturnType<typeof setTimeout> | null = null;
let rodando = false;
/** Avisos que este acompanhamento pôs na tela e ainda não tirou. */
const naTela = new Set<string>();

async function passo(): Promise<void> {
  relogio = null;
  if (rodando) return;
  rodando = true;
  let proximo = 0;
  try {
    const lista = (await listarExportacoesConexos()) as ExportacaoDeConexos[];
    const fechadas = new Set(dispensadas());
    const vistas = new Set<string>();
    for (const e of lista) {
      const id = idDoAviso(e.id);
      vistas.add(e.id);
      if (e.situacao === "FILA" || e.situacao === "GERANDO") {
        naTela.add(e.id);
        proximo = 2000;
        toast.loading(textoDoAndamento(e), {
          id,
          duration: Infinity,
          description: "Você pode continuar usando o sistema.",
          action: {
            label: "Cancelar",
            onClick: () => {
              void cancelarExportacaoConexos({ data: { id: e.id } }).then(acompanharExportacoes);
            },
          },
        });
      } else if (e.situacao === "PRONTA" && !e.baixada && !fechadas.has(e.id)) {
        naTela.add(e.id);
        proximo ||= 15_000;
        toast.success(textoDaPronta(e), {
          id,
          duration: Infinity,
          description: "Fica disponível por duas horas.",
          action: { label: "Baixar", onClick: () => baixar(e) },
          onDismiss: () => dispensar(e.id),
        });
      } else if (e.situacao === "ERRO" && !fechadas.has(e.id)) {
        naTela.add(e.id);
        toast.error(e.erro || "Não foi possível gerar a planilha.", {
          id,
          action: undefined,
          description: undefined,
          onDismiss: () => dispensar(e.id),
        });
      } else if (naTela.delete(e.id)) {
        // Cancelada, ou baixada em outra aba: o aviso sai.
        toast.dismiss(id);
        if (e.situacao === "CANCELADA") toast.info("Exportação cancelada.");
      }
    }
    // Venceu no servidor (duas horas) ou o serviço reiniciou.
    for (const id of [...naTela]) {
      if (!vistas.has(id)) {
        naTela.delete(id);
        toast.dismiss(idDoAviso(id));
      }
    }
  } catch {
    // Falha de rede: tenta de novo, sem alarde, enquanto houver aviso na tela.
    if (naTela.size > 0) proximo = 5000;
  } finally {
    rodando = false;
  }
  if (proximo > 0 && relogio == null) relogio = setTimeout(() => void passo(), proximo);
}

/**
 * Olha as exportações da pessoa e mostra o que houver. Chamado ao abrir o
 * sistema e logo depois de pedir uma exportação.
 */
export function acompanharExportacoes(): void {
  if (typeof window === "undefined") return;
  if (relogio != null) {
    clearTimeout(relogio);
    relogio = null;
  }
  void passo();
}
