/**
 * Volta a senha da conta "admin" para a senha inicial (1.4.12).
 *
 *   node.exe redefinir-senha-admin.mjs
 *
 * Roda na pasta da instalação (lê o .env ao lado). Quem chama é o setup.exe,
 * quando a pessoa marca "Redefinir a senha do admin" na atualização; nunca
 * acontece sozinho, porque a senha inicial é conhecida (o fornecedor a informa
 * a quem instala).
 *
 * 1.4.28: o texto da senha inicial não aparece em nada que é distribuído. Aqui
 * fica só o HASH bcrypt dela, o mesmo que o sistema grava na instalação nova.
 *
 * Numa transação:
 *   - senha = a inicial, com a TROCA exigida no próximo acesso;
 *   - conta reativada e com o perfil Administrador do sistema (é a conta de
 *     emergência: com o login Microsoft ligado, a única que entra por senha);
 *   - bloqueio por tentativas erradas levantado;
 *   - sessões abertas da conta encerradas (quem estava dentro como admin sai).
 * Se a conta "admin" não existir, ela é criada assim.
 */
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const aqui = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const sql = require("mssql");

const LOGIN = "admin";
// Hash bcrypt (custo 12) da senha inicial. Trocar a senha inicial = trocar este
// hash e o do código do sistema juntos.
const HASH_SENHA_INICIAL = "$2b$12$nrwtSEiza6K8ED1GpgWts.Xy7EzzcZcD3CTZnsYFc2K603Pv5nN4G";
const PERFIL_ADMIN = "system-admin";

function carregarEnv() {
  for (const cand of [join(aqui, ".env"), join(aqui, "..", ".env")]) {
    if (!existsSync(cand)) continue;
    for (const linha of readFileSync(cand, "utf8").split("\n")) {
      const conteudo = linha.trim();
      if (!conteudo || conteudo.startsWith("#")) continue;
      const i = conteudo.indexOf("=");
      if (i === -1) continue;
      const chave = conteudo.slice(0, i).trim();
      let valor = conteudo.slice(i + 1).trim();
      if (valor.startsWith('"') && valor.endsWith('"')) valor = valor.slice(1, -1);
      if (!(chave in process.env)) process.env[chave] = valor;
    }
    break;
  }
}

async function main() {
  carregarEnv();
  const ambiente = process.env;
  if (!ambiente.SQLSERVER_DATABASE)
    throw new Error("SQLSERVER_DATABASE não definida (verifique o .env).");
  const pool = await new sql.ConnectionPool({
    server: ambiente.SQLSERVER_HOST || "localhost",
    port: ambiente.SQLSERVER_PORT ? Number(ambiente.SQLSERVER_PORT) : 1433,
    user: ambiente.SQLSERVER_USER,
    password: ambiente.SQLSERVER_PASSWORD,
    database: ambiente.SQLSERVER_DATABASE,
    options: {
      encrypt: ambiente.SQLSERVER_ENCRYPT ? ambiente.SQLSERVER_ENCRYPT !== "false" : true,
      // 1.4.28: sem a chave, o certificado é validado (igual ao db-setup.mjs).
      trustServerCertificate: String(ambiente.SQLSERVER_TRUST_CERT).trim().toLowerCase() === "true",
      ...(ambiente.SQLSERVER_INSTANCE ? { instanceName: ambiente.SQLSERVER_INSTANCE } : {}),
      enableArithAbort: true,
    },
  }).connect();

  try {
    const hash = HASH_SENHA_INICIAL;
    const agora = new Date();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const req = () => new sql.Request(tx);
      const perfil = await req()
        .input("p", sql.NVarChar, PERFIL_ADMIN)
        .query("select id from access_profiles where id = @p");
      if (!perfil.recordset.length) {
        throw new Error(`o perfil "${PERFIL_ADMIN}" não existe no banco.`);
      }
      const atual = await req()
        .input("l", sql.NVarChar, LOGIN)
        .query("select id from managed_users where login = @l");
      let id;
      if (atual.recordset.length) {
        id = atual.recordset[0].id;
        await req()
          .input("id", sql.NVarChar, id)
          .input("h", sql.NVarChar, hash)
          .input("p", sql.NVarChar, PERFIL_ADMIN)
          .input("a", sql.DateTimeOffset, agora)
          .query(
            `update managed_users
                set password_hash = @h, must_change_password = 1, active = 1,
                    profile_id = @p, perfil_base_id = @p, updated_at = @a
              where id = @id`,
          );
      } else {
        id = randomUUID();
        await req()
          .input("id", sql.NVarChar, id)
          .input("l", sql.NVarChar, LOGIN)
          .input("h", sql.NVarChar, hash)
          .input("p", sql.NVarChar, PERFIL_ADMIN)
          .input("a", sql.DateTimeOffset, agora)
          .query(
            `insert into managed_users
               (id, name, email, login, password_hash, profile_id, active, ad_sync,
                must_change_password, created_at, updated_at)
             values (@id, N'Administrador', N'', @l, @h, @p, 1, 0, 1, @a, @a)`,
          );
      }
      await req()
        .input("l", sql.NVarChar, LOGIN)
        .query("delete from login_bloqueios where login = @l");
      const sessoes = await req()
        .input("id", sql.NVarChar, id)
        .query("delete from sessions where user_id = @id");
      await tx.commit();
      console.log(
        `OK: senha da conta "${LOGIN}" redefinida para a inicial; a troca será exigida no ` +
          `próximo acesso. Sessões encerradas: ${sessoes.rowsAffected[0] ?? 0}.`,
      );
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  } finally {
    await pool.close();
  }
}

main().catch((err) => {
  console.error(`ERRO: não foi possível redefinir a senha do admin: ${err.message ?? err}`);
  process.exit(1);
});
