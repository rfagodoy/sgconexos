import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ManagedUser } from "./types";
import type { Permissao } from "@/lib/auth/permission-types";
import type { ADUser }    from "@/lib/auth";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

export async function ensureDefaultAdmin(): Promise<void> {
  const { db }          = await import("@/db");
  const { managedUsers } = await import("@/db/schema");
  const rows = await db.select().from(managedUsers).limit(1);
  if (rows.length > 0) return;

  const bcrypt      = await import("bcryptjs");
  const { nanoid }  = await import("nanoid");
  const { generatePassword } = await import("./email-actions");
  const { ensureDefaultProfile } = await import("./profile-actions");

  await ensureDefaultProfile();

  const password = generatePassword(14);
  const hash     = await bcrypt.hash(password, 12);
  const now      = new Date();

  await db.insert(managedUsers).values({
    id: nanoid(), name: "Administrador", email: "",
    login: "admin", passwordHash: hash,
    profileId: "system-admin", active: true, adSync: false,
    mustChangePassword: true, createdAt: now, updatedAt: now,
  });

  // Exibe a senha inicial apenas no servidor (stdout)
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║  PRIMEIRO ACESSO — credenciais do administrador  ║");
  console.log("║  Login  : admin                                  ║");
  console.log(`║  Senha  : ${password.padEnd(38)}  ║`);
  console.log("║  Troca obrigatória na 1ª entrada                 ║");
  console.log("╚══════════════════════════════════════════════════╝");
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

type DbUser = {
  id: string; name: string; email: string; login: string;
  profileId: string; active: boolean; adSync: boolean;
  mustChangePassword: boolean; createdAt: Date; updatedAt: Date;
};

function toUser(r: DbUser): ManagedUser {
  return {
    id: r.id, name: r.name, email: r.email, login: r.login,
    profileId: r.profileId, active: r.active, adSync: r.adSync,
    mustChangePassword: r.mustChangePassword,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const loginAction = createServerFn({ method: "POST" })
  .validator(z.object({ username: z.string(), password: z.string() }))
  .handler(async ({ data }): Promise<ADUser> => {
    const { db }                    = await import("@/db");
    const { managedUsers, accessProfiles } = await import("@/db/schema");
    const { eq }                    = await import("drizzle-orm");
    const bcrypt                    = await import("bcryptjs");

    await ensureDefaultAdmin();

    const rows = await db.select().from(managedUsers)
      .where(eq(managedUsers.login, data.username.trim().toLowerCase()));

    const user = rows[0];
    if (!user)         throw new Error("Usuário não encontrado.");
    if (!user.active)  throw new Error("Usuário inativo. Contate o administrador.");

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) throw new Error("Senha incorreta.");

    const profiles = await db.select().from(accessProfiles)
      .where(eq(accessProfiles.id, user.profileId));
    const permissions = ((profiles[0]?.permissions ?? []) as Permissao[]);

    return {
      username:           user.login,
      displayName:        user.name,
      email:              user.email,
      groups:             [],
      permissions,
      mustChangePassword: user.mustChangePassword,
    };
  });

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export const listUsers = createServerFn({ method: "GET" })
  .handler(async (): Promise<ManagedUser[]> => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    await ensureDefaultAdmin();
    const rows = await db.select({
      id: managedUsers.id, name: managedUsers.name, email: managedUsers.email,
      login: managedUsers.login, profileId: managedUsers.profileId,
      active: managedUsers.active, adSync: managedUsers.adSync,
      mustChangePassword: managedUsers.mustChangePassword,
      createdAt: managedUsers.createdAt, updatedAt: managedUsers.updatedAt,
    }).from(managedUsers).orderBy(managedUsers.createdAt);
    return rows.map(toUser);
  });

const createUserSchema = z.object({
  name: z.string().min(1), email: z.string().email(),
  login: z.string().min(1), password: z.string().min(1),
  profileId: z.string().min(1), active: z.boolean(), adSync: z.boolean(),
});

export const createUserAction = createServerFn({ method: "POST" })
  .validator(createUserSchema)
  .handler(async ({ data }): Promise<ManagedUser> => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    const bcrypt          = await import("bcryptjs");
    const { nanoid }      = await import("nanoid");

    const existing = await db.select().from(managedUsers)
      .where((await import("drizzle-orm")).eq(managedUsers.login, data.login.trim().toLowerCase()));
    if (existing.length > 0) throw new Error(`Login "${data.login}" já está em uso.`);

    const hash = await bcrypt.hash(data.password, 12);
    const now  = new Date();
    const id   = nanoid();
    await db.insert(managedUsers).values({
      id, name: data.name.trim(), email: data.email.trim(),
      login: data.login.trim().toLowerCase(), passwordHash: hash,
      profileId: data.profileId, active: data.active, adSync: data.adSync,
      mustChangePassword: true, createdAt: now, updatedAt: now,
    });
    return toUser({ id, name: data.name.trim(), email: data.email.trim(),
      login: data.login.trim().toLowerCase(), profileId: data.profileId,
      active: data.active, adSync: data.adSync, mustChangePassword: true,
      createdAt: now, updatedAt: now });
  });

const updateUserSchema = z.object({
  id: z.string(), name: z.string().min(1), email: z.string().email(),
  login: z.string().min(1), profileId: z.string().min(1),
  active: z.boolean(), adSync: z.boolean(),
  newPassword: z.string().optional(),
});

export const updateUserAction = createServerFn({ method: "POST" })
  .validator(updateUserSchema)
  .handler(async ({ data }): Promise<ManagedUser> => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    const { eq }          = await import("drizzle-orm");
    const bcrypt          = await import("bcryptjs");

    const set: Record<string, unknown> = {
      name: data.name.trim(), email: data.email.trim(),
      login: data.login.trim().toLowerCase(),
      profileId: data.profileId, active: data.active, adSync: data.adSync,
      updatedAt: new Date(),
    };
    if (data.newPassword) set.passwordHash = await bcrypt.hash(data.newPassword, 12);

    await db.update(managedUsers).set(set).where(eq(managedUsers.id, data.id));
    const rows = await db.select({
      id: managedUsers.id, name: managedUsers.name, email: managedUsers.email,
      login: managedUsers.login, profileId: managedUsers.profileId,
      active: managedUsers.active, adSync: managedUsers.adSync,
      mustChangePassword: managedUsers.mustChangePassword,
      createdAt: managedUsers.createdAt, updatedAt: managedUsers.updatedAt,
    }).from(managedUsers).where(eq(managedUsers.id, data.id));
    return toUser(rows[0]);
  });

export const deleteUserAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    const { eq }          = await import("drizzle-orm");
    await db.delete(managedUsers).where(eq(managedUsers.id, data.id));
    return { ok: true };
  });

export const changePasswordAction = createServerFn({ method: "POST" })
  .validator(z.object({ login: z.string(), newPassword: z.string().min(8) }))
  .handler(async ({ data }) => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    const { eq }          = await import("drizzle-orm");
    const bcrypt          = await import("bcryptjs");
    const hash = await bcrypt.hash(data.newPassword, 12);
    await db.update(managedUsers)
      .set({ passwordHash: hash, mustChangePassword: false, updatedAt: new Date() })
      .where(eq(managedUsers.login, data.login));
    return { ok: true };
  });

export const resetPasswordAction = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string(), newPassword: z.string().min(1) }))
  .handler(async ({ data }) => {
    const { db }          = await import("@/db");
    const { managedUsers } = await import("@/db/schema");
    const { eq }          = await import("drizzle-orm");
    const bcrypt          = await import("bcryptjs");
    const hash = await bcrypt.hash(data.newPassword, 12);
    await db.update(managedUsers)
      .set({ passwordHash: hash, mustChangePassword: true, updatedAt: new Date() })
      .where(eq(managedUsers.id, data.userId));
    return { ok: true };
  });
