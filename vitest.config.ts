/**
 * Testes unitários (issue #29). Configuração própria, separada do
 * `vite.config.ts`: os plugins do TanStack Start não servem para rodar função
 * pura, e só atrasariam cada execução.
 *
 *   npm test
 *
 * Os testes moram ao lado do código (`*.test.ts`) e não tocam no banco — o
 * que precisa de SQL Server continua nos `scripts/verificar-*`.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts", "installer/**/*.test.ts"],
    environment: "node",
  },
});
