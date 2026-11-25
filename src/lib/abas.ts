/**
 * Abas de trabalho (1.4.19): consultar outras telas sem sair da atual.
 *
 * ─── COMO FUNCIONA ───────────────────────────────────────────────────────────
 *
 * A aba "principal" é a tela de sempre: o `<Outlet />` do roteador, com o
 * endereço na barra do navegador. Cada aba a MAIS é um `<iframe>` do próprio
 * sistema, aberto no endereço da tela. Assim cada aba é uma tela inteira e
 * independente: a de Conexos continua com o filtro, a página, a linha
 * selecionada e o que estiver sendo editado, porque nunca é desmontada.
 *
 * Por que iframe e não "manter a tela montada" no mesmo roteador: as telas
 * leem parâmetros e busca da rota ATUAL (`useParams`, `useSearch`). Uma tela
 * escondida que continuasse montada leria o endereço de OUTRA tela e
 * quebraria. O iframe tem o seu próprio roteador e o seu próprio endereço.
 *
 * Dentro da aba, o sistema se reconhece pelo nome da janela (`sgc-aba-…`) e
 * desenha só o conteúdo: sem o menu lateral e sem o cabeçalho (ver `_app.tsx`).
 *
 * ─── CONVERSA ENTRE AS JANELAS ───────────────────────────────────────────────
 *
 * Por `postMessage`, sempre conferindo a origem:
 *  - aba → principal  `sgc:local`      endereço e título atuais da aba;
 *  - aba → principal  `sgc:abrir-aba`  "abra esta tela numa nova aba"
 *                                       (o menu da grade, dentro de uma aba);
 *  - principal → aba  `sgc:navegar`    clique normal no menu lateral com a
 *                                       aba ativa: a tela troca DENTRO dela.
 *
 * As abas abertas ficam no `sessionStorage`: o F5 as reabre, e outra guia do
 * navegador começa sem nenhuma. A saída do sistema apaga.
 */
import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";

export const ABA_PRINCIPAL = "principal";
/** Abas além da principal. Cada uma é o sistema inteiro carregado de novo. */
export const MAX_ABAS = 8;
const PREFIXO_JANELA = "sgc-aba-";
const CHAVE = "sg-abas:v1";

export interface Aba {
  id: string;
  /** Endereço atual dentro da aba (caminho + busca). */
  href: string;
  titulo: string;
  /**
   * Título dado por quem abriu ("Pessoa · Ana Souza"). Vale enquanto a aba
   * estiver no endereço em que nasceu; navegou, volta a ser o da rota.
   */
  tituloFixo?: { href: string; titulo: string };
}

interface Estado {
  abas: Aba[];
  ativa: string;
}

// ─── Dentro de uma aba? ──────────────────────────────────────────────────────

/** `true` quando este documento é o conteúdo de uma aba (o iframe). */
export function estaDentroDeAba(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top && window.name.startsWith(PREFIXO_JANELA);
  } catch {
    // Acesso a `window.top` negado: só acontece com origem diferente, e aí
    // não é uma aba do sistema.
    return false;
  }
}

const nada = () => () => {};
/** Hook de `estaDentroDeAba` (falso no servidor; não muda depois). */
export function useDentroDeAba(): boolean {
  return useSyncExternalStore(nada, estaDentroDeAba, () => false);
}

export const nomeDaJanela = (id: string) => `${PREFIXO_JANELA}${id}`;

// ─── Títulos ─────────────────────────────────────────────────────────────────

const TITULOS: Record<string, [plural: string, singular: string]> = {
  pessoas: ["Pessoas", "Pessoa"],
  "tipos-solicitacao": ["Tipos de solicitação", "Tipo de solicitação"],
  "situacoes-pagamento": ["Situações de pagamento", "Situação de pagamento"],
  "origem-despesa": ["Origem da despesa", "Origem da despesa"],
  "tipos-obra": ["Tipos de obra", "Tipo de obra"],
  funcoes: ["Funções", "Função"],
  paises: ["Países", "País"],
  moedas: ["Moedas", "Moeda"],
  indices: ["Índices de reajuste", "Índice de reajuste"],
  orcamento: ["Orçamento", "Orçamento"],
  contratos: ["Contratos", "Contrato"],
  produtos: ["Produtos", "Produto"],
  conexos: ["Conexos", "Conexo"],
  administracao: ["Administração", "Administração"],
};

/** Título curto da tela de um endereço: "Pessoas", "Contrato", "Nova pessoa"… */
export function tituloDaRota(href: string): string {
  const caminho = href.split(/[?#]/)[0];
  const segs = caminho.split("/").filter(Boolean);
  if (segs[0] === "cadastros") segs.shift();
  if (!segs.length) return "Início";
  const par = TITULOS[segs[0]];
  if (!par) return segs[0].charAt(0).toUpperCase() + segs[0].slice(1);
  const [plural, singular] = par;
  if (segs.length === 1) return plural;
  if (segs[1] === "novo") return `Incluir ${singular.toLowerCase()}`;
  if (segs[2] === "editar") return `Editar ${singular.toLowerCase()}`;
  return singular;
}

// ─── Estado ──────────────────────────────────────────────────────────────────

function ler(): Estado {
  const vazio: Estado = { abas: [], ativa: ABA_PRINCIPAL };
  if (typeof window === "undefined" || estaDentroDeAba()) return vazio;
  try {
    const bruto = JSON.parse(window.sessionStorage.getItem(CHAVE) ?? "null") as Estado | null;
    if (!bruto || !Array.isArray(bruto.abas)) return vazio;
    const abas = bruto.abas
      .filter((aba) => aba && typeof aba.id === "string" && typeof aba.href === "string")
      .filter((aba) => aba.href.startsWith("/") && !aba.href.startsWith("//"))
      .slice(0, MAX_ABAS);
    const ativa = abas.some((aba) => aba.id === bruto.ativa) ? bruto.ativa : ABA_PRINCIPAL;
    return { abas, ativa };
  } catch {
    return vazio;
  }
}

let estado: Estado | null = null;
const ouvintes = new Set<() => void>();

function atual(): Estado {
  if (!estado) estado = ler();
  return estado;
}

function mudar(novo: Estado) {
  estado = novo;
  try {
    window.sessionStorage.setItem(CHAVE, JSON.stringify(novo));
  } catch {
    // Sem sessionStorage (modo restrito): as abas só não sobrevivem ao F5.
  }
  for (const ouvinte of ouvintes) ouvinte();
}

const SERVIDOR: Estado = { abas: [], ativa: ABA_PRINCIPAL };

export function useAbas(): Estado {
  return useSyncExternalStore(
    (ouvinte) => {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
    atual,
    () => SERVIDOR,
  );
}

let seq = 0;
const novoId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Só endereços do próprio sistema ("/contratos/123"), nunca de fora. */
function hrefInterno(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  return href;
}

/**
 * Abre a tela numa aba nova e a deixa ativa. Dentro de uma aba, pede à janela
 * principal, que é quem tem a barra de abas.
 */
export function abrirEmNovaAba(href: string, titulo?: string): void {
  const alvo = hrefInterno(href);
  if (!alvo) return;
  if (estaDentroDeAba()) {
    window.parent.postMessage({ tipo: "sgc:abrir-aba", href: alvo, titulo }, location.origin);
    return;
  }
  const estadoAtual = atual();
  if (estadoAtual.abas.length >= MAX_ABAS) {
    toast.error(`Já há ${MAX_ABAS} abas abertas além da principal. Feche uma para abrir outra.`);
    return;
  }
  const aba: Aba = {
    id: novoId(),
    href: alvo,
    titulo: titulo ?? tituloDaRota(alvo),
    ...(titulo ? { tituloFixo: { href: alvo, titulo } } : {}),
  };
  mudar({ abas: [...estadoAtual.abas, aba], ativa: aba.id });
}

export function ativarAba(id: string): void {
  const estadoAtual = atual();
  if (estadoAtual.ativa === id) return;
  if (id !== ABA_PRINCIPAL && !estadoAtual.abas.some((aba) => aba.id === id)) return;
  mudar({ ...estadoAtual, ativa: id });
}

/** Fecha a aba. Se era a ativa, a da esquerda assume (ou a principal). */
export function fecharAba(id: string): void {
  const estadoAtual = atual();
  const i = estadoAtual.abas.findIndex((aba) => aba.id === id);
  if (i < 0) return;
  const abas = estadoAtual.abas.filter((aba) => aba.id !== id);
  const ativa =
    estadoAtual.ativa !== id
      ? estadoAtual.ativa
      : (abas[i - 1]?.id ?? abas[i]?.id ?? ABA_PRINCIPAL);
  mudar({ abas, ativa });
}

export function fecharTodasAsAbas(): void {
  if (atual().abas.length) mudar({ abas: [], ativa: ABA_PRINCIPAL });
}

/** A aba avisou que mudou de tela: guarda o endereço (para o F5) e o título. */
export function atualizarAba(id: string, href: string): void {
  const alvo = hrefInterno(href);
  if (!alvo) return;
  const estadoAtual = atual();
  const aba = estadoAtual.abas.find((candidata) => candidata.id === id);
  if (!aba || aba.href === alvo) return;
  const fixo = aba.tituloFixo?.href === alvo ? aba.tituloFixo.titulo : null;
  mudar({
    ...estadoAtual,
    abas: estadoAtual.abas.map((existente) =>
      existente.id === id
        ? { ...existente, href: alvo, titulo: fixo ?? tituloDaRota(alvo) }
        : existente,
    ),
  });
}

// ─── Navegar na aba ativa ────────────────────────────────────────────────────

const janelas = new Map<string, Window>();

/** O quadro da aba registra a sua janela, para receber `sgc:navegar`. */
export function registrarJanela(id: string, janela: Window | null): void {
  if (janela) janelas.set(id, janela);
  else janelas.delete(id);
}

/** Qual aba é dona desta janela (a origem de uma mensagem). */
export function abaDaJanela(janela: MessageEventSource | null): string | null {
  for (const [id, j] of janelas) if (j === janela) return id;
  return null;
}

/**
 * Clique normal no menu lateral: com uma aba ativa, a tela troca DENTRO dela,
 * como num navegador. Devolve `true` quando cuidou do clique (quem chamou
 * cancela a navegação da janela principal).
 */
export function navegarNaAbaAtiva(href: string): boolean {
  const estadoAtual = atual();
  if (estadoAtual.ativa === ABA_PRINCIPAL || estaDentroDeAba()) return false;
  const janela = janelas.get(estadoAtual.ativa);
  const alvo = hrefInterno(href);
  if (!janela || !alvo) return false;
  janela.postMessage({ tipo: "sgc:navegar", href: alvo }, location.origin);
  return true;
}

/**
 * Clique no menu: Ctrl/⌘ + clique ou botão do meio abrem numa aba nova; o
 * clique normal troca a tela da aba ativa. Devolve `true` se cuidou do clique.
 */
export function tratarCliqueDeMenu(
  evento: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button: number },
  href: string,
): boolean {
  if (estaDentroDeAba()) return false;
  if (evento.ctrlKey || evento.metaKey || evento.button === 1) {
    abrirEmNovaAba(href);
    return true;
  }
  if (evento.shiftKey) return false; // Shift + clique: janela do navegador, como sempre.
  return navegarNaAbaAtiva(href);
}
