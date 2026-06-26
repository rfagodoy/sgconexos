// Tipos compartilhados da camada de dados.
//
// Antes este arquivo definia as tabelas Drizzle (e os tipos $inferSelect). Com
// a migração para o driver `mssql` direto, as queries são T-SQL em texto e cada
// action define seus próprios tipos de linha/domínio. Resta aqui apenas o tipo
// JSON genérico, ainda usado por preferences/actions e pela config de sistema.

// Qualquer valor JSON válido (serializável por definição).
type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };
