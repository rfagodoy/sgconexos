/**
 * Quem é este processo, para o banco (1.4.36). Só do servidor.
 *
 * O PRD roda em duas máquinas com o mesmo banco. Cada tarefa longa grava em
 * `dono` qual processo a executa (ver `trava-com-dono.ts`), e para isso cada
 * processo precisa de um nome que nenhum outro tenha — nem o processo anterior
 * desta mesma máquina, que morreu e foi reiniciado pelo serviço:
 *
 *     <nome da máquina>:<pid>:<6 caracteres aleatórios>
 *
 * O nome da máquina vem antes para a regra "mesma máquina, outro processo =
 * o antigo morreu" (`sqlDonoVivo`) poder compará-lo com `like '<nome>:%'`. Por
 * isso ele só leva letras, números, ponto e hífen: um `_` ou `%` no nome seria
 * curinga no `like` e confundiria a máquina com outra. Os aleatórios separam
 * dois processos que, por acaso, reaproveitem o mesmo pid.
 *
 * Fica em `globalThis`, como os outros registros do servidor: o empacotador
 * gera mais de uma cópia dos módulos, e todas precisam ver o MESMO valor.
 */
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";

const CHAVE = Symbol.for("sgconexos.instancia");

interface Identidade {
  nome: string;
  instancia: string;
}

type ComRegistro = typeof globalThis & { [CHAVE]?: Identidade };

/** Cabe em `dono NVARCHAR(80)` com folga para o pid e os aleatórios. */
const MAXIMO_DO_NOME = 60;

function criar(): Identidade {
  const bruto = (process.env.SG_NOME_INSTANCIA ?? "").trim() || hostname();
  const nome = bruto.replace(/[^A-Za-z0-9.-]/g, "-").slice(0, MAXIMO_DO_NOME) || "servidor";
  const aleatorios = randomBytes(6).toString("base64url").slice(0, 6);
  return { nome, instancia: `${nome}:${process.pid}:${aleatorios}` };
}

function identidade(): Identidade {
  return ((globalThis as ComRegistro)[CHAVE] ??= criar());
}

/** `<máquina>:<pid>:<aleatórios>` — o valor gravado em `dono`. */
export function instancia(): string {
  return identidade().instancia;
}

/** `SG_NOME_INSTANCIA`, ou o nome do Windows; já limpo para o `like`. */
export function nomeInstancia(): string {
  return identidade().nome;
}
