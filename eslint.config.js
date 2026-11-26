import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

/**
 * Nomes que dizem o que guardam (1.4.29). Variável, parâmetro e desestruturação
 * com uma letra só (`f`, `v`, `r`) são recusados. Exceções, por convenção
 * universal: `i` e `j` como contador de laço e `_` para o que se ignora.
 * Propriedades de objeto não entram: elas seguem contratos externos (SQL, APIs).
 *
 * Isto vale para o CÓDIGO-FONTE. O JavaScript que chega ao navegador continua
 * com nomes curtos: é o Vite que os encurta no build, para o arquivo ficar
 * menor — o que todo sistema web faz e não tem relação com segurança.
 */
const NOMES_LEGIVEIS = {
  "id-length": ["error", { min: 2, exceptions: ["i", "j", "_"], properties: "never" }],
};

export default tseslint.config(
  {
    // Saídas geradas pelo instalador: cópias do build e dos .mjs, não código-fonte.
    ignores: [
      "dist",
      ".output",
      ".vinxi",
      ".wrangler",
      "installer/payload",
      "installer/**/Output",
      "scratch_tmp",
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
            {
              name: "sonner",
              importNames: ["toast"],
              message:
                'Use `import { toast } from "@/lib/toast"`: erro fica até fechar e o aviso ganha a faixa de tempo.',
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      ...NOMES_LEGIVEIS,
    },
  },
  {
    // Os .mjs (servidor de produção, instalador, scripts) seguem a mesma regra.
    files: ["**/*.mjs"],
    rules: NOMES_LEGIVEIS,
  },
  eslintPluginPrettier,
);
