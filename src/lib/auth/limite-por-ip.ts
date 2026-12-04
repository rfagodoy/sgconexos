/**
 * Limite de tentativas de login por ENDEREÇO (1.4.28) — só servidor.
 *
 * O bloqueio por conta (5 erros, 15 min, `bloqueioEmMinutos`) não impede quem
 * tenta UMA senha comum em muitos logins diferentes: cada conta gasta uma
 * tentativa só. Aqui conta-se por IP: passadas 20 falhas em 15 minutos, aquele
 * endereço espera.
 *
 * (1.4.36) A contagem mora no banco (`tentativas_login_ip`, migração 059), e
 * não mais na memória: com duas máquinas atrás do balanceador, cada uma teria
 * a sua e o limite dobraria. O prazo vale pelo relógio do banco.
 *
 * Atrás do nginx/IIS a conexão vem de 127.0.0.1; o endereço real é o ÚLTIMO
 * do `X-Forwarded-For` (o que o proxy acrescentou). Só se confia no cabeçalho
 * quando a conexão é local — de fora, ele seria forjado para escapar do limite.
 * (1.4.36) Atrás do balanceador a conexão vem do IP DELE: `SG_PROXIES_CONFIAVEIS`
 * (IPs e CIDRs separados por vírgula) o inclui na confiança. Sem a variável,
 * vale só o loopback, como sempre. No PRD (NetScaler → nginx/IIS local → Node)
 * a lista leva o IP do NetScaler, haja ou não nginx/IIS local na frente.
 * Quando a cadeia parece errada (balanceador fora da lista), o log recebe uma
 * vez `login.ip_parece_proxy` (ver `avisarProxy`).
 */
import { BlockList, isIP } from "node:net";
import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { execute, query } from "@/db/client";
import { registrar } from "@/lib/log";

const JANELA_MS = 15 * 60_000;
const MAXIMO_FALHAS = 20;
const LOCAIS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Tira a porta que o IIS/ARR põe no `X-Forwarded-For` (`a.b.c.d:porta`,
 * `[v6]:porta`) — sem isso cada tentativa cairia num balde novo — e o
 * mapeamento IPv4 em IPv6. IPv6 sem colchetes não é cortado nos dois-pontos.
 */
export function normalizarEndereco(bruto: string): string {
  let ip = bruto.trim();
  const colchetes = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (colchetes) ip = colchetes[1];
  else {
    const v4 = /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(ip);
    if (v4) ip = v4[1];
  }
  return semMapeamento(ip);
}

/** `::ffff:10.1.2.3` vira `10.1.2.3`, para casar com entradas IPv4. */
function semMapeamento(ip: string): string {
  const mapeado = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return mapeado ? mapeado[1] : ip;
}

const listas = new Map<string, BlockList>();
let avisouEntradaInvalida = false;

function montarLista(lista: string): BlockList {
  const bloco = new BlockList();
  for (const bruta of lista.split(",")) {
    const entrada = bruta.trim();
    if (!entrada) continue;
    try {
      const [endereco, prefixo] = entrada.split("/");
      const familia = isIP(semMapeamento(endereco));
      if (!familia) throw new Error("endereço inválido");
      const tipo = familia === 4 ? "ipv4" : "ipv6";
      if (prefixo === undefined) bloco.addAddress(semMapeamento(endereco), tipo);
      else {
        if (!/^\d+$/.test(prefixo)) throw new Error("prefixo inválido");
        bloco.addSubnet(semMapeamento(endereco), Number(prefixo), tipo);
      }
    } catch {
      // Entrada inválida não derruba o login: é ignorada, e avisada uma vez.
      if (!avisouEntradaInvalida) {
        avisouEntradaInvalida = true;
        console.warn(
          JSON.stringify({
            nivel: "aviso",
            evento: "login.proxy_confiavel_invalido",
            entrada,
          }),
        );
      }
    }
  }
  return bloco;
}

/** O IP direto da conexão é de um proxy em que se confia o `X-Forwarded-For`? */
export function ipConfiavel(direto: string, lista: string): boolean {
  if (LOCAIS.has(direto)) return true;
  const ip = semMapeamento(direto);
  const familia = isIP(ip);
  if (!familia || !lista.trim()) return false;
  let bloco = listas.get(lista);
  if (!bloco) listas.set(lista, (bloco = montarLista(lista)));
  return bloco.check(ip, familia === 4 ? "ipv4" : "ipv6");
}

let avisouProxy = false;

/**
 * Configuração de proxy que parece errada (1.4.36): uma linha de aviso no log,
 * uma vez por processo. Sem ela, um NetScaler fora de `SG_PROXIES_CONFIAVEIS`
 * só apareceria quando todos os usuários ficassem bloqueados juntos.
 */
function avisarProxy(motivo: string, direto: string, encaminhado: string): void {
  if (avisouProxy) return;
  avisouProxy = true;
  registrar("aviso", "login.ip_parece_proxy", {
    motivo,
    ip_direto: direto,
    x_forwarded_for: encaminhado.slice(0, 300),
  });
}

/** Só para os testes: volta ao estado de um processo que acabou de subir. */
export function reiniciarAvisoDeProxyParaTestes(): void {
  avisouProxy = false;
}

export function ipDoCliente(): string {
  // `start-server.mjs` informa o endereço da conexão num cabeçalho próprio (a
  // `Request` que entrega não leva o socket); `getRequestIP()` é o reserva.
  const direto = getRequestHeader("x-sg-ip-direto") || (getRequestIP() ?? "");
  const encaminhado = getRequestHeader("x-forwarded-for");
  const lista = process.env.SG_PROXIES_CONFIAVEIS ?? "";
  if (!encaminhado) return direto;
  if (!ipConfiavel(direto, lista)) {
    // Quem não é local nem da lista mandou X-Forwarded-For: provavelmente um
    // proxy (o NetScaler) que falta em SG_PROXIES_CONFIAVEIS — todo usuário
    // conta como o IP dele.
    avisarProxy(
      "conexão de um IP fora de SG_PROXIES_CONFIAVEIS trouxe X-Forwarded-For: " +
        "se for o balanceador, inclua o IP dele na lista",
      direto,
      encaminhado,
    );
    return direto;
  }
  // Percorre da DIREITA para a ESQUERDA (cada proxy acrescenta o endereço de
  // quem lhe falou), pulando os proxies em que se confia: o primeiro que não é
  // de confiança é o cliente. Se todos são, vale o da ponta esquerda. Sem a
  // lista isso se reduz ao de sempre (um nginx local, uma entrada). Com o
  // NetScaler na frente de um nginx local, a lista PRECISA ter o IP do
  // NetScaler; sem ele, o "cliente" seria o próprio NetScaler.
  const partes = encaminhado
    .split(",")
    .map((parte) => normalizarEndereco(parte))
    .filter(Boolean);
  for (let i = partes.length - 1; i >= 0; i--) {
    if (ipConfiavel(partes[i], lista)) continue;
    // O "cliente" é o último salto e ainda há endereços à esquerda: o mais
    // provável é o NetScaler atrás de um nginx/IIS local sem estar na lista.
    if (i === partes.length - 1 && i > 0)
      avisarProxy(
        "o endereço do usuário saiu do último salto do X-Forwarded-For, com outros à " +
          "esquerda: se esse salto for o balanceador, inclua o IP dele em SG_PROXIES_CONFIAVEIS",
        direto,
        encaminhado,
      );
    return partes[i];
  }
  return partes[0] ?? direto;
}

/** Minutos de espera, ou `null` se o endereço pode tentar. */
export async function esperaDoIp(ip: string): Promise<number | null> {
  const [registro] = await query<{ falhas: number; passou: number }>(
    `select falhas, datediff_big(millisecond, desde, sysdatetimeoffset()) as passou
       from tentativas_login_ip where ip = @p0`,
    [ip.slice(0, 64)],
  );
  if (!registro) return null;
  const passou = Number(registro.passou);
  if (passou > JANELA_MS) return null;
  return registro.falhas >= MAXIMO_FALHAS ? Math.ceil((JANELA_MS - passou) / 60_000) : null;
}

let gravacoes = 0;

/** Conta uma falha, numa instrução só (duas máquinas não perdem contagem). */
export async function registrarFalhaDoIp(ip: string): Promise<void> {
  await execute(
    `merge tentativas_login_ip with (holdlock) as t
     using (select @p0 as ip) as s on t.ip = s.ip
     when matched then update set
       falhas = case when datediff_big(millisecond, t.desde, sysdatetimeoffset()) > ${JANELA_MS}
                     then 1 else t.falhas + 1 end,
       desde  = case when datediff_big(millisecond, t.desde, sysdatetimeoffset()) > ${JANELA_MS}
                     then sysdatetimeoffset() else t.desde end
     when not matched then insert (ip, falhas, desde) values (@p0, 1, sysdatetimeoffset());`,
    [ip.slice(0, 64)],
  );
  // Faxina dos endereços antigos, de vez em quando e por uma máquina só.
  if (++gravacoes % 50 === 1) {
    try {
      const { comTravaDoBanco } = await import("@/db/trava-do-banco");
      await comTravaDoBanco("sgconexos-faxina-tentativas-login", async () => {
        await execute(
          `delete from tentativas_login_ip
            where desde < dateadd(millisecond, -${JANELA_MS}, sysdatetimeoffset())`,
        );
      });
    } catch {
      // Faxina é conveniência: falhar não pode atrapalhar o login.
    }
  }
}
