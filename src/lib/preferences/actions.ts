import { createServerFn } from "@tanstack/react-start";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { userPreferences, type JsonValue } from "@/db/schema";

/** Returns all preferences for a user as a key→value map. */
export const getUserPreferences = createServerFn({ method: "GET" })
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const rows = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, data.userId));
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  });

/** Upserts a single preference for a user. */
export const setUserPreference = createServerFn({ method: "POST" })
  .validator(z.object({
    userId: z.string().min(1),
    key:    z.string().min(1),
    value:  z.unknown(),
  }))
  .handler(async ({ data }) => {
    const id = `${data.userId}:${data.key}`;
    await db
      .insert(userPreferences)
      .values({
        id,
        userId:    data.userId,
        key:       data.key,
        value:     data.value as JsonValue,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.id,
        set: {
          value:     data.value as JsonValue,
          updatedAt: new Date(),
        },
      });
  });

/** Deletes a single preference for a user. */
export const deleteUserPreference = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().min(1), key: z.string().min(1) }))
  .handler(async ({ data }) => {
    await db
      .delete(userPreferences)
      .where(
        and(
          eq(userPreferences.userId, data.userId),
          eq(userPreferences.key,    data.key),
        ),
      );
  });
