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
function dataDos(d: Date): { hora: number; data: number } {
  return {
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    data: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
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

  private async gravar(b: Buffer): Promise<void> {
    await this.arquivo.write(b, 0, b.length, this.posicao);
    this.posicao += b.length;
  }

  private cabecalhoLocal(e: Entrada): Buffer {
    const b = Buffer.alloc(30 + e.nome.length);
    b.writeUInt32LE(0x04034b50, 0);
    b.writeUInt16LE(20, 4); // versão necessária: 2.0 (deflate)
    b.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    b.writeUInt16LE(8, 8); // deflate
    b.writeUInt16LE(this.quando.hora, 10);
    b.writeUInt16LE(this.quando.data, 12);
    b.writeUInt32LE(e.crc, 14);
    b.writeUInt32LE(e.compactado, 18);
    b.writeUInt32LE(e.tamanho, 22);
    b.writeUInt16LE(e.nome.length, 26);
    b.writeUInt16LE(0, 28);
    e.nome.copy(b, 30);
    return b;
  }

  /** Entrada pequena, com o conteúdo já em mãos. */
  async arquivoPronto(nome: string, conteudo: Buffer): Promise<void> {
    const compactado = deflateRawSync(conteudo);
    const e: Entrada = {
      nome: Buffer.from(nome, "utf8"),
      crc: crc32(conteudo),
      compactado: compactado.length,
      tamanho: conteudo.length,
      posicao: this.posicao,
    };
    await this.gravar(this.cabecalhoLocal(e));
    await this.gravar(compactado);
    this.entradas.push(e);
  }

  /** Entrada grande: o conteúdo chega aos pedaços e vai direto para o disco. */
  async arquivoEmFluxo(nome: string, pedacos: AsyncIterable<string | Buffer>): Promise<void> {
    const e: Entrada = {
      nome: Buffer.from(nome, "utf8"),
      crc: 0,
      compactado: 0,
      tamanho: 0,
      posicao: this.posicao,
    };
    await this.gravar(this.cabecalhoLocal(e));

    const deflate = createDeflateRaw();
    const escrita = (async () => {
      for await (const c of deflate) {
        const b = c as Buffer;
        await this.gravar(b);
        e.compactado += b.length;
      }
    })();
    // Se a escrita falhar primeiro (disco cheio), o erro sai por `escrita`
    // abaixo; isto só evita o aviso de rejeição sem tratamento enquanto isso.
    escrita.catch(() => {});
    try {
      for await (const p of pedacos) {
        const b = typeof p === "string" ? Buffer.from(p, "utf8") : p;
        if (b.length === 0) continue;
        e.crc = crc32(b, e.crc);
        e.tamanho += b.length;
        if (e.tamanho > LIMITE_32) throw new Error("A planilha passou de 4 GB descompactada.");
        if (!deflate.write(b)) await once(deflate, "drain");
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
    const cabecalho = this.cabecalhoLocal(e);
    await this.arquivo.write(cabecalho, 0, cabecalho.length, e.posicao);
    this.entradas.push(e);
  }

  /** Grava o índice e fecha o arquivo. Devolve o tamanho final, em bytes. */
  async fechar(): Promise<number> {
    const inicio = this.posicao;
    for (const e of this.entradas) {
      const b = Buffer.alloc(46 + e.nome.length);
      b.writeUInt32LE(0x02014b50, 0);
      b.writeUInt16LE(20, 4);
      b.writeUInt16LE(20, 6);
      b.writeUInt16LE(0x0800, 8);
      b.writeUInt16LE(8, 10);
      b.writeUInt16LE(this.quando.hora, 12);
      b.writeUInt16LE(this.quando.data, 14);
      b.writeUInt32LE(e.crc, 16);
      b.writeUInt32LE(e.compactado, 20);
      b.writeUInt32LE(e.tamanho, 24);
      b.writeUInt16LE(e.nome.length, 28);
      b.writeUInt32LE(e.posicao, 42);
      e.nome.copy(b, 46);
      await this.gravar(b);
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
