/**
 * Conferência de origem das gravações (1.4.30, item informativo da auditoria
 * de 24/11/2026).
 *
 * O cookie de sessão já é `SameSite=Lax`, e isso barra a falsificação de
 * requisição vinda de outro site (CSRF) nos navegadores atuais. Esta é a
 * segunda barreira: uma requisição que GRAVA (POST, PUT, PATCH, DELETE) e que
 * o navegador diz ter vindo de outro site é recusada antes de chegar à função.
 *
 * Como decide:
 *   1. `Sec-Fetch-Site`, que o próprio navegador preenche e uma página não
 *      consegue falsificar: só "same-origin" (a própria tela) e "none" (o
 *      usuário digitou/abriu direto) passam.
 *   2. Sem ele (navegador antigo), o `Origin`, quando existe, tem de ser o
 *      mesmo endereço do sistema. O endereço vem do `Host` ou, atrás do nginx
 *      ou do IIS, do `X-Forwarded-Host`: vale qualquer um dos dois.
 *   3. Sem nenhum dos dois não é navegador (ex.: um script). Passa: CSRF é um
 *      ataque que só um navegador executa, e quem chama por script precisa do
 *      cookie de uma sessão válida de qualquer jeito.
 *
 * Não impede um usuário autenticado de chamar o servidor por fora da tela
 * com o próprio cookie — isso nenhum sistema web impede; o que vale é o
 * servidor conferir a permissão de cada operação, e o histórico registrar.
 */

const METODOS_DE_LEITURA = new Set(["GET", "HEAD", "OPTIONS"]);

/** O que o servidor responde quando recusa. */
export const RECUSA_DE_ORIGEM = "Requisição recusada: origem diferente do sistema.";

function hostDe(endereco: string): string | null {
  try {
    return new URL(endereco).host.toLowerCase();
  } catch {
    return null;
  }
}

/** Os endereços pelos quais o sistema está sendo acessado nesta requisição. */
function hostsDoSistema(cabecalhos: Headers): string[] {
  const hosts: string[] = [];
  const host = cabecalhos.get("host");
  if (host) hosts.push(host.trim().toLowerCase());
  // Pode vir uma lista ("a, b") quando há mais de um proxy no caminho.
  for (const encaminhado of (cabecalhos.get("x-forwarded-host") ?? "").split(","))
    if (encaminhado.trim()) hosts.push(encaminhado.trim().toLowerCase());
  return hosts;
}

/** `null` quando a requisição pode seguir; senão, o motivo da recusa (para o log). */
export function motivoDeRecusaDeOrigem(metodo: string, cabecalhos: Headers): string | null {
  if (METODOS_DE_LEITURA.has(metodo.toUpperCase())) return null;

  const site = cabecalhos.get("sec-fetch-site")?.toLowerCase();
  if (site) {
    if (site === "same-origin" || site === "none") return null;
    return `Sec-Fetch-Site: ${site}`;
  }

  const origem = cabecalhos.get("origin");
  if (!origem) return null;
  const hostDaOrigem = hostDe(origem);
  if (hostDaOrigem && hostsDoSistema(cabecalhos).includes(hostDaOrigem)) return null;
  return `Origin: ${origem}`;
}
