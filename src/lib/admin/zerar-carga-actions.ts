/**
 * Server functions de Zerar os dados da carga (Administração › Importação,
 * 1.4.7). A lógica mora em `zerar-carga.ts`: este arquivo só exporta server
 * functions — exportar daqui função comum que usa o banco levaria o driver
 * para o navegador.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirPermissao, ErroHttp } from "@/lib/auth/sessao";

export const CONFIRMACAO_ZERAR = "ZERAR";

export const obterEstadoZeragem = createServerFn({ method: "GET" }).handler(async () => {
  await exigirPermissao("administracao.acessar");
  const { estadoZeragem } = await import("./zerar-carga");
  return estadoZeragem();
});

export const zerarDadosDaCarga = createServerFn({ method: "POST" })
  // A confirmação digitada é conferida também aqui: a tela pede, mas quem
  // chamasse a função direto pularia a tela.
  .validator(z.object({ confirmacao: z.literal(CONFIRMACAO_ZERAR) }))
  .handler(async () => {
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { iniciarZeragem, RecusaZeragem } = await import("./zerar-carga");
    try {
      await iniciarZeragem({ userId: sessao.userId, login: sessao.login, nome: sessao.nome });
    } catch (erro) {
      if (erro instanceof RecusaZeragem) throw new ErroHttp(409, erro.message);
      throw erro;
    }
  });
