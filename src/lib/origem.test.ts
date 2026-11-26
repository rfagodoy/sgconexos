import { describe, expect, it } from "vitest";
import { motivoDeRecusaDeOrigem } from "./origem";

const cabecalhos = (valores: Record<string, string>) => new Headers(valores);

describe("motivoDeRecusaDeOrigem", () => {
  it("leitura nunca é recusada", () => {
    expect(
      motivoDeRecusaDeOrigem("GET", cabecalhos({ "sec-fetch-site": "cross-site" })),
    ).toBeNull();
  });

  it("gravação da própria tela passa", () => {
    expect(
      motivoDeRecusaDeOrigem("POST", cabecalhos({ "sec-fetch-site": "same-origin" })),
    ).toBeNull();
  });

  it("gravação vinda de outro site é recusada", () => {
    expect(motivoDeRecusaDeOrigem("POST", cabecalhos({ "sec-fetch-site": "cross-site" }))).toMatch(
      /cross-site/,
    );
    expect(motivoDeRecusaDeOrigem("POST", cabecalhos({ "sec-fetch-site": "same-site" }))).toMatch(
      /same-site/,
    );
  });

  it("sem Sec-Fetch-Site: Origin igual ao Host ou ao X-Forwarded-Host passa", () => {
    expect(
      motivoDeRecusaDeOrigem(
        "POST",
        cabecalhos({
          origin: "https://sgconexos.exemplo.com.br",
          host: "sgconexos.exemplo.com.br",
        }),
      ),
    ).toBeNull();
    expect(
      motivoDeRecusaDeOrigem(
        "POST",
        cabecalhos({
          origin: "https://sgconexos.exemplo.com.br",
          host: "127.0.0.1:3000",
          "x-forwarded-host": "sgconexos.exemplo.com.br",
        }),
      ),
    ).toBeNull();
  });

  it("sem Sec-Fetch-Site: Origin de outro endereço é recusado", () => {
    expect(
      motivoDeRecusaDeOrigem(
        "POST",
        cabecalhos({ origin: "https://atacante.exemplo", host: "sgconexos.exemplo.com.br" }),
      ),
    ).toMatch(/atacante/);
    expect(
      motivoDeRecusaDeOrigem(
        "POST",
        cabecalhos({ origin: "null", host: "sgconexos.exemplo.com.br" }),
      ),
    ).toMatch(/null/);
  });

  it("sem nenhum dos dois (script) passa: a sessão é conferida depois", () => {
    expect(
      motivoDeRecusaDeOrigem("POST", cabecalhos({ host: "sgconexos.exemplo.com.br" })),
    ).toBeNull();
  });
});
