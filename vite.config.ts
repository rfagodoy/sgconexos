import { defineConfig, createRunnableDevEnvironment } from "vite"
import react from "@vitejs/plugin-react"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import tailwindcss from "@tailwindcss/vite"
import viteTsConfigPaths from "vite-tsconfig-paths"
import path from "node:path"

export default defineConfig({
  plugins: [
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
          return createRunnableDevEnvironment(name, config)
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
    include: [
      "use-sync-external-store/shim/with-selector",
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    noExternal: ["@tanstack/router-core"],
  },
})
