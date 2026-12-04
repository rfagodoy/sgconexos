/**
 * Segredos de terceiros guardados no banco, cifrados (1.4.23).
 *
 * São dois: o segredo do cliente do login Microsoft (SSO) e a senha do servidor
 * de e-mail. Ficavam em texto puro dentro do JSON de configuração, e quem
 * lesse o banco — um backup, uma cópia para homologação — levava as duas
 * credenciais junto.
 *
 * A chave fica FORA do banco: `SG_CHAVE_SEGREDOS` no `.env`, gerada pelo
 * instalador (`installer/db-setup.mjs`). O banco sozinho não abre os segredos.
 *
 * Três regras que evitam o pior desfecho, que é o login ou o e-mail pararem:
 *   • sem chave, um segredo NOVO não é gravado (1.4.34): a tela recusa e diz
 *     o que falta (`faltaChaveParaGuardar`). Até a 1.4.33 ele era gravado em
 *     texto puro, sem ninguém ser avisado. O que já estava gravado em texto
 *     puro continua sendo lido e preservado, para o login e o e-mail não
 *     pararem;
 *   • valor antigo em texto puro continua sendo lido, e é cifrado na próxima
 *     subida do serviço (`cifrarSegredosGravados`);
 *   • valor cifrado que não abre (chave trocada, banco restaurado em outro
 *     servidor sem o `.env`) vira "sem segredo": a tela mostra que falta
 *     informar, em vez de o sistema tentar usar lixo como senha.
 *
 * Só servidor.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIXO = "enc:v1:";

/** A chave de 32 bytes, ou `null` quando não há chave válida no ambiente. */
function chave(): Buffer | null {
  const hex = (process.env.SG_CHAVE_SEGREDOS ?? "").trim();
  return /^[0-9a-fA-F]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null;
}

export function haChaveDeSegredos(): boolean {
  return chave() !== null;
}

/**
 * A frase da recusa quando alguém informa um segredo novo e o servidor não tem
 * chave para cifrá-lo; `null` quando pode gravar. Em branco não é segredo novo:
 * é "manter o que está gravado".
 */
export function faltaChaveParaGuardar(segredoInformado: string | null | undefined): string | null {
  if (!segredoInformado || !segredoInformado.trim() || haChaveDeSegredos()) return null;
  return (
    "Não foi possível guardar a senha ou o segredo informado: falta a chave " +
    "SG_CHAVE_SEGREDOS no arquivo .env do servidor, e sem ela o valor ficaria gravado " +
    "sem proteção. Peça a quem administra o servidor para repor a chave e reiniciar o " +
    "serviço, e então informe o valor de novo."
  );
}

export function estaCifrado(valor: string | null | undefined): boolean {
  return typeof valor === "string" && valor.startsWith(PREFIXO);
}

/**
 * O valor como vai para o banco. AES-256-GCM: `enc:v1:` + base64 de
 * IV (12 bytes) + etiqueta (16 bytes) + texto cifrado.
 */
export function proteger(valor: string): string {
  if (!valor || estaCifrado(valor)) return valor;
  const chaveAtual = chave();
  if (!chaveAtual) return valor;
  const iv = randomBytes(12);
  const cifra = createCipheriv("aes-256-gcm", chaveAtual, iv);
  const corpo = Buffer.concat([cifra.update(valor, "utf8"), cifra.final()]);
  return PREFIXO + Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString("base64");
}

/**
 * O valor como o sistema usa. Devolve `""` quando o valor está cifrado e não
 * abre; `aoFalhar` recebe o motivo, para quem chama registrar.
 */
export function revelar(
  valor: string | null | undefined,
  aoFalhar?: (motivo: string) => void,
): string {
  if (!valor) return "";
  if (!estaCifrado(valor)) return valor;
  const chaveAtual = chave();
  if (!chaveAtual) {
    aoFalhar?.("não há SG_CHAVE_SEGREDOS no .env deste servidor");
    return "";
  }
  try {
    const bruto = Buffer.from(valor.slice(PREFIXO.length), "base64");
    // Etiqueta de 16 bytes, fixada (1.4.28): sem `authTagLength`, uma etiqueta
    // truncada seria aceita.
    const decifra = createDecipheriv("aes-256-gcm", chaveAtual, bruto.subarray(0, 12), {
      authTagLength: 16,
    });
    decifra.setAuthTag(bruto.subarray(12, 28));
    return Buffer.concat([decifra.update(bruto.subarray(28)), decifra.final()]).toString("utf8");
  } catch {
    aoFalhar?.("a SG_CHAVE_SEGREDOS deste servidor não é a que cifrou o valor");
    return "";
  }
}

/** Avisa, no log e em Administração › Erros (um por dia), que um segredo não abre. */
export function avisarSegredoIlegivel(qual: string, motivo: string): void {
  void (async () => {
    const { registrar } = await import("@/lib/log");
    registrar("aviso", "segredos.ilegivel", { qual, motivo });
    const { execute } = await import("@/db/client");
    const { nomeInstancia } = await import("@/lib/instancia");
    await execute(
      `if not exists (select 1 from erros_sistema
                       where origem = @p0 and mensagem = @p1
                         and quando > dateadd(day, -1, sysdatetimeoffset()))
       begin
         if col_length('dbo.erros_sistema','servidor') is not null
           insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel, servidor)
           values (@p0, @p1, @p2, N'(sistema)', 'alerta', @p3)
         else
           insert into erros_sistema (origem, mensagem, detalhe, usuario, nivel)
           values (@p0, @p1, @p2, N'(sistema)', 'alerta')
       end`,
      [
        "Segredos",
        `Não foi possível ler ${qual}: ${motivo}. Informe o valor de novo em Administração › Configurações.`,
        null,
        nomeInstancia(),
      ],
    );
  })().catch(() => {});
}

let cifrados = false;

/**
 * Cifra os segredos que ainda estão em texto puro no banco. Uma vez por
 * processo, e só quando há chave. Nunca lança.
 */
export function cifrarSegredosGravados(): void {
  if (cifrados) return;
  cifrados = true;
  if (!haChaveDeSegredos()) return;
  void (async () => {
    const { query, execute } = await import("@/db/client");
    const { registrar } = await import("@/lib/log");
    const linhas = await query<{ id: string; chave: string; value: string }>(
      `select id, [key] as chave, value from user_preferences
        where user_id = N'system' and [key] in (N'sso', N'smtp')`,
    );
    for (const linha of linhas) {
      const campo = linha.chave === "sso" ? "clientSecret" : "pass";
      let cfg: Record<string, unknown>;
      try {
        cfg = JSON.parse(linha.value) as Record<string, unknown>;
      } catch {
        continue;
      }
      const atual = cfg[campo];
      if (typeof atual !== "string" || !atual || estaCifrado(atual)) continue;
      cfg[campo] = proteger(atual);
      // Só troca se ninguém gravou nesse meio-tempo.
      await execute(`update user_preferences set value = @p1 where id = @p0 and value = @p2`, [
        linha.id,
        JSON.stringify(cfg),
        linha.value,
      ]);
      registrar("info", "segredos.cifrado", { qual: linha.chave });
    }
  })().catch(async (erro) => {
    const { registrarAviso } = await import("@/lib/log");
    registrarAviso("segredos.cifragem_falhou", erro);
  });
}
