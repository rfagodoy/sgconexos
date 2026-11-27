import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { nonceDaRequisicao } from "./lib/csp-nonce";

export const getRouter = () => {
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Nonce da CSP desta requisição (1.4.32): vai para os <script> que o
    // framework injeta. Na tela é `undefined`.
    ssr: { nonce: nonceDaRequisicao() },
  });

  return router;
};
