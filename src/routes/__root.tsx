import {
  Outlet,
  Link,
  createRootRoute,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { AuthProvider } from "@/lib/auth";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider, THEME_SCRIPT } from "@/lib/theme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A rota acessada não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

// `error` é `unknown` desde o TanStack 1.168.61 (1.4.8): só é registrado.
function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ocorreu um erro inesperado. Tente novamente ou volte ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Sistema de Gestão de Conexos" },
      {
        name: "description",
        content:
          "Gestão corporativa de direitos conexos: contratos, produtos, importações e auditoria.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/logo-simbolo.png" },
      { rel: "apple-touch-icon", href: "/logo-simbolo.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* O nonce da CSP (1.4.32): sem ele o script do tema é bloqueado. O
            navegador esconde o valor do atributo depois de ler, daí o
            suppressHydrationWarning. */}
        <script
          nonce={useRouter().options.ssr?.nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// Chaves de localStorage que eram usadas antes da migração para PostgreSQL.
// Removidas uma única vez para evitar que dados antigos apareçam no app.
const LEGACY_LS_KEYS = [
  "conexos:tipos-solicitacao:v1",
  "conexos:situacoes-pagamento:v1",
  "conexos:origem-despesa:v1",
  "conexos:tipos-obra:v1",
  "conexos:funcoes:v1",
  "conexos:paises:v1",
  "conexos:moedas:v1",
  "conexos:indices-reajuste:v1",
  "conexos:orcamento:v1",
  "conexos:pessoas:v1",
  "conexos:contratos:v1",
  "conexos:produtos:v1",
  "conexos:conexos:v1",
  "conexos:conexos-audit:v1",
  // Identidade e permissões que o cliente guardava por conta própria. A sessão
  // passou a viver no servidor (cookie + tabela `sessions`); deixar a cópia
  // antiga no navegador só serviria para confundir quem fosse depurar.
  "conexos.auth.user",
];

if (typeof window !== "undefined") {
  LEGACY_LS_KEYS.forEach((chave) => window.localStorage.removeItem(chave));
}

function RootComponent() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Outlet />
        <Toaster />
      </AuthProvider>
    </ThemeProvider>
  );
}
