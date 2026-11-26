/**
 * Limite de tentativas de login por ENDEREÇO (1.4.28) — só servidor.
 *
 * O bloqueio por conta (5 erros, 15 min, `bloqueioEmMinutos`) não impede quem
 * tenta UMA senha comum em muitos logins diferentes: cada conta gasta uma
 * tentativa só. Aqui conta-se por IP: passadas 20 falhas em 15 minutos, aquele
 * endereço espera. Fica em memória: o serviço é um processo só, e reiniciá-lo
 * zerar a contagem é aceitável.
 *
 * Atrás do nginx/IIS a conexão vem de 127.0.0.1; o endereço real é o ÚLTIMO
 * do `X-Forwarded-For` (o que o proxy acrescentou). Só se confia no cabeçalho
 * quando a conexão é local — de fora, ele seria forjado para escapar do limite.
 */
import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";

const JANELA_MS = 15 * 60_000;
const MAXIMO_FALHAS = 20;
const LOCAIS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const falhas = new Map<string, { n: number; desde: number }>();

export function ipDoCliente(): string {
  const direto = getRequestIP() ?? "";
  const encaminhado = getRequestHeader("x-forwarded-for");
  if (LOCAIS.has(direto) && encaminhado) {
    const partes = encaminhado
      .split(",")
      .map((parte) => parte.trim())
      .filter(Boolean);
    return partes[partes.length - 1] ?? direto;
  }
  return direto;
}

/** Minutos de espera, ou `null` se o endereço pode tentar. */
export function esperaDoIp(ip: string): number | null {
  const registro = falhas.get(ip);
  if (!registro) return null;
  const passou = Date.now() - registro.desde;
  if (passou > JANELA_MS) {
    falhas.delete(ip);
    return null;
  }
  return registro.n >= MAXIMO_FALHAS ? Math.ceil((JANELA_MS - passou) / 60_000) : null;
}

export function registrarFalhaDoIp(ip: string): void {
  const agora = Date.now();
  const registro = falhas.get(ip);
  if (!registro || agora - registro.desde > JANELA_MS) falhas.set(ip, { n: 1, desde: agora });
  else registro.n++;
  // Não deixa o mapa crescer sem fim com endereços antigos.
  if (falhas.size > 10_000)
    for (const [chave, entrada] of falhas)
      if (agora - entrada.desde > JANELA_MS) falhas.delete(chave);
}
