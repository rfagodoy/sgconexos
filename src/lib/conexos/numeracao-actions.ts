/**
 * Server functions do painel de Numeração dos conexos (Administração, 1.1.9).
 * A lógica mora em `numeracao.ts`: este arquivo só exporta server functions —
 * exportar daqui função comum que usa o banco levaria o driver para o
 * navegador.
 *
 * Ver é de quem entra na Administração; as duas ações que escrevem pedem a
 * permissão de configurações do sistema.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirPermissao, ErroHttp } from "@/lib/auth/sessao";

export const obterNumeracao = createServerFn({ method: "GET" }).handler(async () => {
  await exigirPermissao("administracao.acessar");
  const { diagnosticarNumeracao } = await import("./numeracao");
  return diagnosticarNumeracao();
});

export const realinharNumeracao = createServerFn({ method: "POST" }).handler(async () => {
  const sessao = await exigirPermissao("administracao.configuracoes");
  const { realinharContador, RecusaNumeracao } = await import("./numeracao");
  try {
    return await realinharContador({ login: sessao.login, nome: sessao.nome });
  } catch (erro) {
    if (erro instanceof RecusaNumeracao) throw new ErroHttp(409, erro.message);
    throw erro;
  }
});

export const reiniciarNumeracaoConexos = createServerFn({ method: "POST" })
  // A confirmação digitada é conferida também aqui: a tela pede, mas quem
  // chamasse a função direto pularia a tela.
  .validator(z.object({ confirmacao: z.literal("REINICIAR") }))
  .handler(async () => {
    const sessao = await exigirPermissao("administracao.configuracoes");
    const { reiniciarNumeracao, RecusaNumeracao } = await import("./numeracao");
    try {
      return await reiniciarNumeracao({ login: sessao.login, nome: sessao.nome });
    } catch (erro) {
      if (erro instanceof RecusaNumeracao) throw new ErroHttp(409, erro.message);
      throw erro;
    }
  });
