import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type SmtpConfig = {
  host:   string;
  port:   number;
  secure: boolean;
  user:   string;
  pass:   string;
  from:   string;
};

const SYSTEM_ID = "system";
const SMTP_KEY  = "smtp";

// ─── Utilitário privado (só roda no servidor, todos os imports são dinâmicos) ──

async function fetchSmtpConfigFromDb(): Promise<SmtpConfig | null> {
  const { db }                    = await import("@/db");
  const { userPreferences }       = await import("@/db/schema");
  const { eq, and }               = await import("drizzle-orm");
  const rows = await db
    .select()
    .from(userPreferences)
    .where(and(eq(userPreferences.userId, SYSTEM_ID), eq(userPreferences.key, SMTP_KEY)));
  return (rows[0]?.value ?? null) as SmtpConfig | null;
}

// ─── Server functions públicas ────────────────────────────────────────────────

export const getSmtpConfig = createServerFn({ method: "GET" })
  .handler(async () => {
    const cfg = await fetchSmtpConfigFromDb();
    if (!cfg) return null;
    return {
      host:    cfg.host,
      port:    cfg.port,
      secure:  cfg.secure,
      user:    cfg.user,
      from:    cfg.from,
      hasPass: !!cfg.pass,
    } as Omit<SmtpConfig, "pass"> & { hasPass: boolean };
  });

const smtpSchema = z.object({
  host:   z.string().min(1, "Host obrigatório"),
  port:   z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user:   z.string().min(1, "Usuário SMTP obrigatório"),
  pass:   z.string(),
  from:   z.string().min(1, "Remetente obrigatório"),
});

export const saveSmtpConfig = createServerFn({ method: "POST" })
  .validator(smtpSchema)
  .handler(async ({ data }) => {
    const { db }              = await import("@/db");
    const { userPreferences } = await import("@/db/schema");

    const id = `${SYSTEM_ID}:${SMTP_KEY}`;
    // Se pass vier vazio e já existir config, preserva a senha existente
    let finalData = data;
    if (!data.pass) {
      const existing = await fetchSmtpConfigFromDb();
      if (existing?.pass) finalData = { ...data, pass: existing.pass };
    }

    await db
      .insert(userPreferences)
      .values({ id, userId: SYSTEM_ID, key: SMTP_KEY, value: finalData as any, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: userPreferences.id,
        set: { value: finalData as any, updatedAt: new Date() },
      });
    return { ok: true };
  });

export const testSmtpConnection = createServerFn({ method: "POST" })
  .validator(z.object({
    host:      z.string(),
    port:      z.number(),
    secure:    z.boolean(),
    user:      z.string(),
    pass:      z.string(),
    from:      z.string(),
    testEmail: z.string().email(),
  }))
  .handler(async ({ data }) => {
    const nodemailer = await import("nodemailer");
    // Se a senha não foi preenchida no formulário, usa a salva no banco
    const pass = data.pass || (await fetchSmtpConfigFromDb())?.pass || "";
    const transporter = nodemailer.createTransport({
      host:   data.host,
      port:   data.port,
      secure: data.secure,
      auth:   { user: data.user, pass },
    });

    await transporter.verify();
    await transporter.sendMail({
      from:    data.from,
      to:      data.testEmail,
      subject: "Teste de conexão — Sistema de Gestão de Conexos",
      html:    `<p>Conexão SMTP configurada com sucesso em <strong>${new Date().toLocaleString("pt-BR")}</strong>.</p>`,
    });

    return { ok: true };
  });
