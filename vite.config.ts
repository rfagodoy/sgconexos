import { defineConfig, createRunnableDevEnvironment } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteTsConfigPaths from "vite-tsconfig-paths";
import path from "node:path";
import { caminhoNegado } from "./src/lib/dev/caminho-negado";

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

/**
 * O servidor de desenvolvimento não entrega o que não é da aplicação (1.4.31):
 * `scripts/` (os roteiros e2e têm senhas de teste), `logs/`, os `*.log` da
 * raiz, `.claude/`, `.git/` e o `start-server.mjs`. Sem isto, qualquer um que
 * alcançasse a porta lia esses arquivos sem sessão — o pentest local mostrou.
 *
 * O caminho é conferido já normalizado (revisão da 1.4.31): `/src/../scripts`
 * e `/@fs/<pasta do projeto>/scripts` chegavam ao mesmo arquivo por fora da
 * lista. `%` malformado é recusado com 400, em vez de derrubar a requisição.
 */
function negarArquivosDoProjeto() {
  return {
    name: "negar-arquivos-do-projeto",
    configureServer(server: {
      middlewares: {
        use: (
          fn: (
            req: { url?: string },
            res: { statusCode: number; end: (texto: string) => void },
            next: () => void,
          ) => void,
        ) => void;
      };
    }) {
      const raiz = process.cwd();
      server.middlewares.use((req, res, next) => {
        const negado = caminhoNegado(req.url ?? "", raiz);
        if (negado) {
          res.statusCode = negado === "invalido" ? 400 : 404;
          res.end(negado === "invalido" ? "Endereço inválido." : "Não encontrado.");
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    negarArquivosDoProjeto(),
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
  // Só nesta máquina (1.4.31). Até a 1.4.30 o servidor de desenvolvimento
  // escutava em toda a rede (0.0.0.0) e aceitava qualquer nome de host
  // (porta aberta a DNS rebinding). Para abrir na rede de propósito — testar
  // de outro computador —, `SG_DEV_HOST=0.0.0.0 npm run dev`; e, se for por
  // um nome, `SG_DEV_HOSTS_PERMITIDOS=nome1,nome2`.
  server: {
    host: process.env.SG_DEV_HOST || "localhost",
    port: 5173,
    allowedHosts: process.env.SG_DEV_HOSTS_PERMITIDOS
      ? process.env.SG_DEV_HOSTS_PERMITIDOS.split(",").map((nome) => nome.trim())
      : [],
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
