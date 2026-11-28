import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirPermissao } from "@/lib/auth/sessao";
import type { Executor } from "@/lib/historico/registrar";
import { recusar, validar } from "./entrada";
import { RECUSA_PORTA_SMTP, portaSmtpPermitida } from "./regras-administracao";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
};

const SYSTEM_ID = "system";
const SMTP_KEY = "smtp";

// ─── Utilitário privado (só roda no servidor, todos os imports são dinâmicos) ──

async function fetchSmtpConfigFromDb(): Promise<SmtpConfig | null> {
  const { queryOne } = await import("@/db/client");
  // `value` é NVARCHAR(MAX) com a config SMTP serializada em JSON.
  const row = await queryOne<{ value: string }>(
    `SELECT value FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`,
    [SYSTEM_ID, SMTP_KEY],
  );
  if (!row) return null;
  const cfg = JSON.parse(row.value) as SmtpConfig;
  // A senha fica cifrada no banco (1.4.23, ver `segredos.ts`).
  const { revelar, avisarSegredoIlegivel } = await import("@/lib/segredos");
  cfg.pass = revelar(cfg.pass, (motivo) =>
    avisarSegredoIlegivel("a senha do servidor de e-mail", motivo),
  );
  return cfg;
}

/**
 * Histórico de alterações (1.4.30): a config SMTP como o histórico a vê. A
 * senha NÃO entra: nem a clara, nem a cifrada (que muda a cada gravação, pelo
 * IV aleatório). Vai só um resumo SHA-256 da senha clara, num campo `senha`,
 * que `diferencas.ts` mascara como "(sigiloso)": o resumo serve apenas para
 * saber SE a senha mudou e nunca é gravado.
 */
async function fotografiaSmtp(executor: Executor) {
  const [linha] = await executor.query<{ value: string }>(
    `SELECT value FROM user_preferences WITH (UPDLOCK, HOLDLOCK) WHERE id = @p0`,
    [`${SYSTEM_ID}:${SMTP_KEY}`],
  );
  if (!linha) return null;
  const { pass, ...resto } = JSON.parse(linha.value) as SmtpConfig;
  const { revelar } = await import("@/lib/segredos");
  const { createHash } = await import("node:crypto");
  const clara = revelar(pass);
  return { ...resto, senha: clara ? createHash("sha256").update(clara).digest("hex") : null };
}

// ─── Server functions públicas ────────────────────────────────────────────────

export const getSmtpConfig = createServerFn({ method: "GET" }).handler(async () => {
  await exigirPermissao("administracao.configuracoes");
  const cfg = await fetchSmtpConfigFromDb();
  if (!cfg) return null;
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    from: cfg.from,
    hasPass: !!cfg.pass,
  } as Omit<SmtpConfig, "pass"> & { hasPass: boolean };
});

const REDIGITAR_SENHA_SMTP =
  "O servidor, a porta, a conexão segura ou o usuário mudaram: digite a senha SMTP de novo.";

/** A senha guardada só vale para o servidor, porta, modo e usuário em que foi digitada. */
function mesmoDestinoSmtp(
  salvo: { host: string; port: number; secure: boolean; user: string },
  novo: { host: string; port: number; secure: boolean; user: string },
): boolean {
  return (
    salvo.host.trim().toLowerCase() === novo.host.trim().toLowerCase() &&
    salvo.port === novo.port &&
    salvo.secure === novo.secure &&
    salvo.user.trim().toLowerCase() === novo.user.trim().toLowerCase()
  );
}

/**
 * Regras do SMTP (1.4.31). Antes o servidor só exigia que os campos não
 * fossem vazios: aceitava espaço nas pontas (que fazia o "mesmo servidor"
 * de `mesmoDestinoSmtp` falhar), texto de qualquer tamanho e um remetente
 * com quebra de linha — que vira cabeçalho a mais no e-mail enviado. O teste
 * de conexão nem conferia a porta.
 */
const SEM_QUEBRA = /^[^\r\n]*$/;
const EMAIL_SIMPLES = String.raw`[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+`;
/** "email@dominio" ou "Nome exibido <email@dominio>", como a tela explica. */
const REMETENTE = new RegExp(
  String.raw`^(?:${EMAIL_SIMPLES}|[^<>\r\n]{0,200}<\s*${EMAIL_SIMPLES}\s*>)$`,
);

const smtpSchema = z.object({
  host: z
    .string()
    .trim()
    .min(1, "Host obrigatório")
    .max(255, "No máximo 255 caracteres.")
    .regex(/^[A-Za-z0-9.\-:[\]]+$/, "Host inválido (só o nome ou IP do servidor, sem espaços)."),
  // A lista de portas de e-mail é conferida no handler (`exigirPortaSmtp`),
  // porque a porta JÁ gravada continua valendo mesmo fora dela.
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z
    .string()
    .trim()
    .min(1, "Usuário SMTP obrigatório")
    .max(320, "No máximo 320 caracteres.")
    .regex(SEM_QUEBRA, "Sem quebra de linha."),
  pass: z.string().max(500, "No máximo 500 caracteres."),
  from: z
    .string()
    .trim()
    .min(1, "Remetente obrigatório")
    .max(320, "No máximo 320 caracteres.")
    .regex(REMETENTE, "Use email@dominio ou Nome exibido <email@dominio>."),
});

const ROTULOS_SMTP = {
  host: "Servidor",
  port: "Porta",
  user: "Usuário",
  pass: "Senha",
  from: "Remetente",
  testEmail: "E-mail de teste",
};

/**
 * Só portas de servidor de e-mail (1.4.31): vale para salvar e para o "Testar
 * conexão", que com qualquer porta sondava serviços internos. A exceção é o
 * servidor e a porta que JÁ estão gravados (revisão da 1.4.31): um relay
 * interno numa porta fora da lista (26, 1025...) não pode travar quem só muda
 * o remetente — e testar o que já está gravado não sonda nada novo.
 */
async function exigirPortaSmtp(dados: { host: string; port: number }): Promise<void> {
  if (portaSmtpPermitida(dados.port)) return;
  const salvo = await fetchSmtpConfigFromDb();
  const mesmoServidor =
    !!salvo &&
    salvo.port === dados.port &&
    salvo.host.trim().toLowerCase() === dados.host.trim().toLowerCase();
  if (!mesmoServidor) recusar(400, `Dados inválidos. Porta: ${RECUSA_PORTA_SMTP}`);
}

export const saveSmtpConfig = createServerFn({ method: "POST" })
  .validator(validar(smtpSchema, ROTULOS_SMTP))
  .handler(async ({ data }) => {
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { comHistorico } = await import("@/lib/historico/registrar");
    await exigirPortaSmtp(data);

    const id = `${SYSTEM_ID}:${SMTP_KEY}`;
    // Se pass vier vazio e já existir config, preserva a senha existente — mas
    // só para o MESMO servidor e usuário (1.4.28). Antes um administrador
    // trocava o host para um servidor seu e a senha guardada ia junto.
    let finalData = data;
    if (!data.pass) {
      const existing = await fetchSmtpConfigFromDb();
      if (existing?.pass) {
        if (!mesmoDestinoSmtp(existing, data)) recusar(400, REDIGITAR_SENHA_SMTP);
        finalData = { ...data, pass: existing.pass };
      }
    }

    // Upsert por id: atualiza; se nenhuma linha foi afetada, insere.
    // `value` é NVARCHAR(MAX) → JSON serializado da config SMTP.
    const { proteger, faltaChaveParaGuardar } = await import("@/lib/segredos");
    // Sem chave no servidor, senha nova não é gravada em texto puro (1.4.34).
    const semChave = faltaChaveParaGuardar(data.pass);
    if (semChave) recusar(400, semChave);
    const value = JSON.stringify({ ...finalData, pass: proteger(finalData.pass) });
    const updatedAt = new Date();
    await comHistorico(
      {
        autor: sessao,
        cadastro: "configuracoes",
        registroId: SMTP_KEY,
        fotografia: fotografiaSmtp,
        descricao: () => "Servidor de e-mail (SMTP)",
      },
      (executor) =>
        executor.execute(
          `UPDATE user_preferences SET value = @p1, updated_at = @p2 WHERE id = @p0;
           IF @@ROWCOUNT = 0
             INSERT INTO user_preferences (id, user_id, [key], value, updated_at)
             VALUES (@p0, @p3, @p4, @p1, @p2);`,
          [id, value, updatedAt, SYSTEM_ID, SMTP_KEY],
        ),
    );
    return { ok: true };
  });

export const testSmtpConnection = createServerFn({ method: "POST" })
  .validator(
    validar(
      smtpSchema.extend({
        testEmail: z.string().trim().max(320).pipe(z.email("E-mail inválido.")),
      }),
      ROTULOS_SMTP,
    ),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.configuracoes");
    await exigirPortaSmtp(data);
    const nodemailer = await import("nodemailer");
    // Se a senha não foi preenchida no formulário, usa a salva no banco — só
    // para o MESMO servidor e usuário (1.4.28), senão o teste mandaria a senha
    // guardada para qualquer host.
    let pass = data.pass;
    if (!pass) {
      const salvo = await fetchSmtpConfigFromDb();
      if (salvo?.pass && !mesmoDestinoSmtp(salvo, data)) recusar(400, REDIGITAR_SENHA_SMTP);
      pass = salvo?.pass ?? "";
    }
    const transporter = nodemailer.createTransport({
      host: data.host,
      port: data.port,
      secure: data.secure,
      auth: { user: data.user, pass },
    });

    await transporter.verify();
    await transporter.sendMail({
      from: data.from,
      to: data.testEmail,
      subject: "Teste de conexão — Sistema de Gestão de Conexos",
      html: `<p>Conexão SMTP configurada com sucesso em <strong>${new Date().toLocaleString("pt-BR")}</strong>.</p>`,
    });

    return { ok: true };
  });
