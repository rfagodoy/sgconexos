// Ponto de entrada da camada de dados. Reexporta os helpers do driver mssql
// (`query`, `queryOne`, `execute`, `withTransaction`, `getPool`, `sql`).
// As actions devem importar diretamente de "@/db/client"; este reexport mantém
// "@/db" resolvível para código legado.

export * from "./client";
