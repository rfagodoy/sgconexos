import { defineConfig, createRunnableDevEnvironment } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteTsConfigPaths from "vite-tsconfig-paths";
import path from "node:path";

// O driver do SQL Server (mssql/tedious) é SERVER-ONLY. Se ele acaba no bundle
// do CLIENTE (o TanStack tenta remover, mas o chunking pode arrastá-lo), o
// tedious executa `[util.inspect.custom]` no navegador — onde `util.inspect` é
// undefined — e quebra a página. Este plugin substitui mssql/tedious por um
// módulo vazio APENAS na build do cliente; o servidor continua usando o real.
function stubDbDriverOnClient() {
  const VIRTUAL = "\0virtual:empty-db-driver";
  return {
    name: "stub-db-driver-on-client",
    enforce: "pre" as const,
    resolveId(id: string, _importer: string | undefined, options?: { ssr?: boolean }) {
      if (!options?.ssr && (id === "mssql" || id === "tedious")) return VIRTUAL;
      return null;
    },
    load(id: string) {
      if (id === VIRTUAL) return "export default {};";
      return null;
    },
  };
}

export default defineConfig({
  plugins: [
    stubDbDriverOnClient(),
    tailwindcss(),
    viteTsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart(),
    react(),
  ],
  // O app roda em Node (driver pg do PostgreSQL). Garante que o ambiente SSR
  // do dev server seja "runnable" (Node), senão o middleware SSR do TanStack
  // Start não é instalado e todas as rotas retornam "Cannot GET /".
  environments: {
    ssr: {
      dev: {
        createEnvironment(name, config) {
          return createRunnableDevEnvironment(name, config);
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: true,
  },
  optimizeDeps: {
    include: ["use-sync-external-store/shim/with-selector"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    noExternal: ["@tanstack/router-core"],
  },
});
