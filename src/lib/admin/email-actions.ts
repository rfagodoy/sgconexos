import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirPermissao, ErroHttp } from "@/lib/auth/sessao";

// ─── Geração de senha ─────────────────────────────────────────────────────────

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I e O (confusos)
const LOWER = "abcdefghjkmnpqrstuvwxyz"; // sem i, l, o
const DIGITS = "23456789"; // sem 0 e 1
const SPECIAL = "!@#$%&*";

/**
 * Índice aleatório em [0, max) por CSPRNG (`crypto.getRandomValues`, presente no
 * navegador e no Node 20+), com rejeição de amostra para não enviesar. Substitui
 * `Math.random()`, que não é criptográfico: a senha de primeiro acesso é enviada
 * por e-mail e vale até a troca obrigatória — não pode ser previsível.
 */
function randInt(max: number): number {
  const limite = Math.floor(0xffffffff / max) * max;
  const buf = new Uint32Array(1);
  let sorteado: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    sorteado = buf[0];
  } while (sorteado >= limite);
  return sorteado % max;
}

export function generatePassword(length = 12): string {
  const pool = UPPER + LOWER + DIGITS + SPECIAL;
  const chars = [
    UPPER[randInt(UPPER.length)],
    LOWER[randInt(LOWER.length)],
    DIGITS[randInt(DIGITS.length)],
    SPECIAL[randInt(SPECIAL.length)],
    ...Array.from({ length: Math.max(0, length - 4) }, () => pool[randInt(pool.length)]),
  ];
  // Fisher-Yates: o `sort(() => Math.random() - 0.5)` anterior, além de fraco,
  // produz permutação enviesada.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

// ─── Server function de envio ────────────────────────────────────────────────

const escaparHtml = (texto: string) =>
  texto.replace(/[&<>"']/g, (caractere) => `&#${caractere.charCodeAt(0)};`);

export const sendWelcomeEmail = createServerFn({ method: "POST" })
  .validator(
    z.object({
      name: z.string(),
      email: z.string().email(),
      login: z.string(),
      password: z.string(),
    }),
  )
  .handler(async ({ data }) => {
    await exigirPermissao("administracao.acessar");
    const nodemailer = await import("nodemailer");

    // Prioridade: configuração salva no banco → variáveis de ambiente
    const { queryOne } = await import("@/db/client");
    type SmtpCfg = {
      host: string;
      port: number;
      secure: boolean;
      user: string;
      pass: string;
      from: string;
    };
    // `value` é NVARCHAR(MAX) com a config SMTP serializada em JSON.
    const row = await queryOne<{ value: string }>(
      `SELECT value FROM user_preferences WHERE user_id = @p0 AND [key] = @p1`,
      ["system", "smtp"],
    );
    const dbCfg = row ? (JSON.parse(row.value) as SmtpCfg) : null;
    if (dbCfg) {
      // A senha fica cifrada no banco (1.4.23, ver `segredos.ts`).
      const { revelar, avisarSegredoIlegivel } = await import("@/lib/segredos");
      dbCfg.pass = revelar(dbCfg.pass, (motivo) =>
        avisarSegredoIlegivel("a senha do servidor de e-mail", motivo),
      );
    }
    const host = dbCfg?.host ?? process.env.SMTP_HOST;
    const port = dbCfg?.port ?? Number(process.env.SMTP_PORT ?? 587);
    const secure = dbCfg?.secure ?? process.env.SMTP_SECURE === "true";
    const user = dbCfg?.user ?? process.env.SMTP_USER;
    const pass = dbCfg?.pass ?? process.env.SMTP_PASS;
    const from = dbCfg?.from ?? process.env.SMTP_FROM ?? user;

    if (!host || !user || !pass) {
      throw new ErroHttp(
        409,
        "SMTP não configurado. Acesse Administração → Configurações para preencher os dados do servidor de e-mail.",
      );
    }

    const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });

    await transporter.sendMail({
      from,
      to: data.email,
      subject: "Seu acesso ao Sistema de Gestão de Conexos",
      html: buildEmailHtml(data),
    });

    return { ok: true };
  });

// ─── Template HTML do e-mail ─────────────────────────────────────────────────

function buildEmailHtml(data: { name: string; login: string; password: string }) {
  // Escapados (1.4.28): nome, login e senha entram no HTML do e-mail, e um
  // nome com "<a href=…>" virava conteúdo do e-mail enviado pelo SMTP da empresa.
  const firstName = escaparHtml(data.name.split(" ")[0]);
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f6fb;font-family:Inter,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:40px 0">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.08)">

        <!-- Header -->
        <tr>
          <td style="background:#303E9F;padding:32px 40px;text-align:center">
            <p style="margin:0;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.5px">
              Sistema de Gestão de Conexos
            </p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:36px 40px">
            <p style="margin:0 0 16px;color:#1e293b;font-size:16px">Olá, <strong>${firstName}</strong>!</p>
            <p style="margin:0 0 24px;color:#475569;font-size:14px;line-height:1.6">
              Seu acesso ao <strong>Sistema de Gestão de Conexos</strong> foi criado.
              Use as credenciais abaixo para entrar pela primeira vez.
            </p>

            <!-- Credenciais -->
            <table width="100%" cellpadding="0" cellspacing="0"
              style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:24px">
              <tr>
                <td style="padding:20px 24px">
                  <p style="margin:0 0 12px;color:#94a3b8;font-size:11px;font-weight:600;letter-spacing:.8px;text-transform:uppercase">
                    Suas credenciais
                  </p>
                  <table cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#64748b;font-size:13px;padding:4px 0;width:80px">Login</td>
                      <td style="color:#1e293b;font-size:14px;font-weight:600;font-family:monospace;padding:4px 0">
                        ${escaparHtml(data.login)}
                      </td>
                    </tr>
                    <tr>
                      <td style="color:#64748b;font-size:13px;padding:4px 0">Senha</td>
                      <td style="color:#1e293b;font-size:14px;font-weight:600;font-family:monospace;padding:4px 0">
                        ${escaparHtml(data.password)}
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>

            <p style="margin:0 0 8px;color:#475569;font-size:13px;line-height:1.6">
              ⚠️ <strong>Por segurança</strong>, recomendamos alterar sua senha no primeiro acesso.
            </p>
            <p style="margin:0;color:#94a3b8;font-size:12px">
              Se você não esperava receber este e-mail, entre em contato com o administrador do sistema.
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;text-align:center">
            <p style="margin:0;color:#94a3b8;font-size:11px">
              Este é um e-mail automático. Não responda.
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
