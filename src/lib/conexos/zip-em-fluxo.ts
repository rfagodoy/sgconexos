/**
 * Escritor de ZIP que grava uma entrada em FLUXO, sem tê-la inteira na memória
 * (1.4.27). É o que deixa a planilha de 168 mil conexos sair do servidor: a aba
 * de dados descompactada passa de 700 MB, e o JSZip a montaria toda em memória.
 *
 * Só o que um .xlsx precisa: entradas compactadas (deflate), nomes em UTF-8,
 * sem ZIP64. Cada entrada e o arquivo todo têm de ficar abaixo de 4 GB — a
 * exportação recusa antes disso, com mensagem.
 *
 * A compactação da entrada em fluxo roda no zlib nativo, fora da linha de
 * execução principal: o servidor continua atendendo enquanto a planilha sai.
 *
 * O tamanho e o CRC de uma entrada em fluxo só se conhecem no fim. Em vez do
 * "data descriptor" (que nem todo leitor em fluxo aceita), o cabeçalho local é
 * gravado com zeros e CORRIGIDO no lugar depois — o arquivo fica igual ao de um
 * zip comum.
 */
import { once } from "node:events";
import { open, type FileHandle } from "node:fs/promises";
import { crc32, createDeflateRaw, deflateRawSync } from "node:zlib";

const LIMITE_32 = 0xffffffff;

interface Entrada {
  nome: Buffer;
  crc: number;
  compactado: number;
  tamanho: number;
  posicao: number;
}

/** Data e hora no formato do DOS, que é o que o ZIP guarda. */
function dataDos(momento: Date): { hora: number; data: number } {
  return {
    hora: (momento.getHours() << 11) | (momento.getMinutes() << 5) | (momento.getSeconds() >> 1),
    data:
      (Math.max(0, momento.getFullYear() - 1980) << 9) |
      ((momento.getMonth() + 1) << 5) |
      momento.getDate(),
  };
}

export class EscritorZip {
  private posicao = 0;
  private entradas: Entrada[] = [];
  private quando = dataDos(new Date());

  private constructor(private arquivo: FileHandle) {}

  static async abrir(caminho: string): Promise<EscritorZip> {
    return new EscritorZip(await open(caminho, "w"));
  }

  private async gravar(dados: Buffer): Promise<void> {
    await this.arquivo.write(dados, 0, dados.length, this.posicao);
    this.posicao += dados.length;
  }

  private cabecalhoLocal(entrada: Entrada): Buffer {
    const cabecalho = Buffer.alloc(30 + entrada.nome.length);
    cabecalho.writeUInt32LE(0x04034b50, 0);
    cabecalho.writeUInt16LE(20, 4); // versão necessária: 2.0 (deflate)
    cabecalho.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    cabecalho.writeUInt16LE(8, 8); // deflate
    cabecalho.writeUInt16LE(this.quando.hora, 10);
    cabecalho.writeUInt16LE(this.quando.data, 12);
    cabecalho.writeUInt32LE(entrada.crc, 14);
    cabecalho.writeUInt32LE(entrada.compactado, 18);
    cabecalho.writeUInt32LE(entrada.tamanho, 22);
    cabecalho.writeUInt16LE(entrada.nome.length, 26);
    cabecalho.writeUInt16LE(0, 28);
    entrada.nome.copy(cabecalho, 30);
    return cabecalho;
  }

  /** Entrada pequena, com o conteúdo já em mãos. */
  async arquivoPronto(nome: string, conteudo: Buffer): Promise<void> {
    const compactado = deflateRawSync(conteudo);
    const entrada: Entrada = {
      nome: Buffer.from(nome, "utf8"),
      crc: crc32(conteudo),
      compactado: compactado.length,
      tamanho: conteudo.length,
      posicao: this.posicao,
    };
    await this.gravar(this.cabecalhoLocal(entrada));
    await this.gravar(compactado);
    this.entradas.push(entrada);
  }

  /** Entrada grande: o conteúdo chega aos pedaços e vai direto para o disco. */
  async arquivoEmFluxo(nome: string, pedacos: AsyncIterable<string | Buffer>): Promise<void> {
    const entrada: Entrada = {
      nome: Buffer.from(nome, "utf8"),
      crc: 0,
      compactado: 0,
      tamanho: 0,
      posicao: this.posicao,
    };
    await this.gravar(this.cabecalhoLocal(entrada));

    const deflate = createDeflateRaw();
    const escrita = (async () => {
      for await (const pedaco of deflate) {
        const compactadoDoPedaco = pedaco as Buffer;
        await this.gravar(compactadoDoPedaco);
        entrada.compactado += compactadoDoPedaco.length;
      }
    })();
    // Se a escrita falhar primeiro (disco cheio), o erro sai por `escrita`
    // abaixo; isto só evita o aviso de rejeição sem tratamento enquanto isso.
    escrita.catch(() => {});
    try {
      for await (const pedaco of pedacos) {
        const dados = typeof pedaco === "string" ? Buffer.from(pedaco, "utf8") : pedaco;
        if (dados.length === 0) continue;
        entrada.crc = crc32(dados, entrada.crc);
        entrada.tamanho += dados.length;
        if (entrada.tamanho > LIMITE_32)
          throw new Error("A planilha passou de 4 GB descompactada.");
        if (!deflate.write(dados)) await once(deflate, "drain");
      }
      deflate.end();
      await escrita;
    } catch (erro) {
      deflate.destroy();
      await escrita.catch(() => {});
      throw erro;
    }
    if (this.posicao > LIMITE_32) throw new Error("O arquivo da planilha passou de 4 GB.");

    // Agora que se sabe o CRC e os tamanhos, o cabeçalho é corrigido no lugar.
    const cabecalho = this.cabecalhoLocal(entrada);
    await this.arquivo.write(cabecalho, 0, cabecalho.length, entrada.posicao);
    this.entradas.push(entrada);
  }

  /** Grava o índice e fecha o arquivo. Devolve o tamanho final, em bytes. */
  async fechar(): Promise<number> {
    const inicio = this.posicao;
    for (const entrada of this.entradas) {
      const registro = Buffer.alloc(46 + entrada.nome.length);
      registro.writeUInt32LE(0x02014b50, 0);
      registro.writeUInt16LE(20, 4);
      registro.writeUInt16LE(20, 6);
      registro.writeUInt16LE(0x0800, 8);
      registro.writeUInt16LE(8, 10);
      registro.writeUInt16LE(this.quando.hora, 12);
      registro.writeUInt16LE(this.quando.data, 14);
      registro.writeUInt32LE(entrada.crc, 16);
      registro.writeUInt32LE(entrada.compactado, 20);
      registro.writeUInt32LE(entrada.tamanho, 24);
      registro.writeUInt16LE(entrada.nome.length, 28);
      registro.writeUInt32LE(entrada.posicao, 42);
      entrada.nome.copy(registro, 46);
      await this.gravar(registro);
    }
    const fim = Buffer.alloc(22);
    fim.writeUInt32LE(0x06054b50, 0);
    fim.writeUInt16LE(this.entradas.length, 8);
    fim.writeUInt16LE(this.entradas.length, 10);
    fim.writeUInt32LE(this.posicao - inicio, 12);
    fim.writeUInt32LE(inicio, 16);
    await this.gravar(fim);
    if (this.posicao > LIMITE_32) {
      await this.arquivo.close();
      throw new Error("O arquivo da planilha passou de 4 GB.");
    }
    await this.arquivo.close();
    return this.posicao;
  }

  /** Fecha sem terminar (a geração falhou ou foi cancelada). */
  async abandonar(): Promise<void> {
    await this.arquivo.close().catch(() => {});
  }
}
