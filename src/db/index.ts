import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Pool de conexões reutilizado entre requisições.
// Em desenvolvimento (vite dev), o módulo é reimportado a cada hot-reload,
// então verificamos se já existe uma instância no globalThis para evitar
// criar pools infinitos.

declare global {
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
}

function getPool(): Pool {
  if (!globalThis.__pgPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL não definida. Crie um arquivo .env com a variável DATABASE_URL.");
    globalThis.__pgPool = new Pool({ connectionString: url });
  }
  return globalThis.__pgPool;
}

export const db = drizzle(getPool(), { schema });

export type Db = typeof db;
