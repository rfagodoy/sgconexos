import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AccessProfile } from "./types";
import { TODAS_PERMISSOES } from "@/lib/auth/permissions";

// ─── Bootstrap ────────────────────────────────────────────────────────────────

export async function ensureDefaultProfile(): Promise<void> {
  const { db }            = await import("@/db");
  const { accessProfiles } = await import("@/db/schema");
  const rows = await db.select().from(accessProfiles).limit(1);
  if (rows.length > 0) return;

  await db.insert(accessProfiles).values({
    id: "system-admin",
    name: "Administrador",
    description: "Acesso completo a todos os módulos do sistema.",
    permissions: TODAS_PERMISSOES as string[],
    isSystem: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toProfile(r: {
  id: string; name: string; description: string;
  permissions: unknown; isSystem: boolean;
  createdAt: Date; updatedAt: Date;
}): AccessProfile {
  return {
    id: r.id, name: r.name, description: r.description,
    permissions: (r.permissions as unknown as import("@/lib/auth/permission-types").Permissao[]) ?? [],
    isSystem: r.isSystem,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ─── Server functions ─────────────────────────────────────────────────────────

export const listProfiles = createServerFn({ method: "GET" })
  .handler(async (): Promise<AccessProfile[]> => {
    const { db }             = await import("@/db");
    const { accessProfiles } = await import("@/db/schema");
    await ensureDefaultProfile();
    const rows = await db.select().from(accessProfiles).orderBy(accessProfiles.createdAt);
    return rows.map(toProfile);
  });

const profileSchema = z.object({
  name:        z.string().min(1),
  description: z.string().default(""),
  permissions: z.array(z.string()),
});

export const createProfileAction = createServerFn({ method: "POST" })
  .validator(profileSchema)
  .handler(async ({ data }): Promise<AccessProfile> => {
    const { db }             = await import("@/db");
    const { accessProfiles } = await import("@/db/schema");
    const { nanoid }         = await import("nanoid");
    const now = new Date();
    const id  = nanoid();
    await db.insert(accessProfiles).values({
      id, name: data.name, description: data.description,
      permissions: data.permissions, isSystem: false,
      createdAt: now, updatedAt: now,
    });
    return toProfile({ id, ...data, isSystem: false, createdAt: now, updatedAt: now });
  });

export const updateProfileAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string(), ...profileSchema.shape }))
  .handler(async ({ data }): Promise<AccessProfile> => {
    const { db }             = await import("@/db");
    const { accessProfiles } = await import("@/db/schema");
    const { eq }             = await import("drizzle-orm");
    const now = new Date();
    await db.update(accessProfiles)
      .set({ name: data.name, description: data.description, permissions: data.permissions, updatedAt: now })
      .where(eq(accessProfiles.id, data.id));
    const rows = await db.select().from(accessProfiles).where(eq(accessProfiles.id, data.id));
    return toProfile(rows[0]);
  });

export const deleteProfileAction = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const { db }             = await import("@/db");
    const { accessProfiles } = await import("@/db/schema");
    const { eq }             = await import("drizzle-orm");
    await db.delete(accessProfiles).where(eq(accessProfiles.id, data.id));
    return { ok: true };
  });
