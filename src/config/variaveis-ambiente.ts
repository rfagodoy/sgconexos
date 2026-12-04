/**
 * FONTE ÚNICA das variáveis de ambiente do sistema.
 *
 * Antes desta lista, uma variável nova precisava ser lembrada em SEIS lugares —
 * `.env.example`, `installer/manual/env.modelo`, `MontarEnv` e `ComplementarEnv`
 * no `sgconexos.iss`, o `1-instalar-app.ps1` do kit manual e a validação de boot
 * do `start-server.mjs` — e nenhum deles reclamava se você esquecesse. O sintoma
 * aparecia longe: quem instalava do zero ficava com a chave, quem atualizava
 * não, e a diferença só se manifestava quando aquela funcionalidade era usada.
 *
 * É o mesmo defeito que `lookups-padrao.ts` resolveu para os cadastros básicos,
 * e a solução é a mesma: declarar aqui, gerar o resto, e ter um verificador que
 * denuncia quando algo sai de sincronia.
 *
 *   npm run gen:env      regenera os arquivos derivados
 *   npm run check:env    confere que tudo está em dia (roda no CI e antes de publicar)
 *
 * ─── COMO ACRESCENTAR UMA VARIÁVEL ──────────────────────────────────────────
 *
 *   1. Acrescente uma entrada aqui, com `desdeVersao` na versão que vai sair.
 *   2. `npm run gen:env`
 *   3. `npm run check:env`
 *
 * `desdeVersao` é o que faz a variável chegar em quem ATUALIZA: o instalador
 * acrescenta ao `.env` existente as chaves que ainda não estão lá. Sem ela, a
 * variável só existiria em instalação nova.
 */

/** Onde a variável precisa aparecer, além do `.env.example`. */
export type DestinoVariavel =
  /** Modelo do kit de instalação manual (`installer/manual/env.modelo`). */
  | "modelo-manual"
  /** Escrita pelo assistente do setup.exe a partir das telas (`MontarEnv`). */
  | "assistente"
  /** Acrescentada na ATUALIZAÇÃO quando faltar (`ComplementarEnv`). */
  | "complementar";

export interface VariavelAmbiente {
  nome: string;
  /**
   * O serviço RECUSA subir sem ela. Mantido em sincronia com
   * `CONFIG_OBRIGATORIA` do `start-server.mjs` pelo `check:env`.
   */
  obrigatoria: boolean;
  /**
   * Valor padrão quando a variável não está no `.env`. `null` = sem padrão
   * (obrigatórias e opcionais puras, como as de SMTP).
   */
  padrao: string | null;
  /** Uma linha, escrita para quem opera o servidor — não para quem programa. */
  descricao: string;
  /** Linhas extras de comentário, quando a escolha tem consequência. */
  detalhe?: string[];
  /** Sai comentada nos modelos: não se aplica a toda instalação. */
  comentada?: boolean;
  /** Valor de exemplo nos modelos, quando `padrao` não serve como exemplo. */
  exemplo?: string;
  destinos: DestinoVariavel[];
  grupo: GrupoVariavel;
  /**
   * Versão em que a variável passou a existir. Quem atualiza de uma versão
   * ANTERIOR a esta recebe a linha acrescentada ao `.env`.
   */
  desdeVersao: string;
}

export type GrupoVariavel = "banco" | "servidor" | "smtp" | "ajuste";

export const GRUPOS: Record<GrupoVariavel, string> = {
  banco: "Banco de dados (SQL Server 2016+)",
  servidor: "Servidor da aplicação",
  smtp: "E-mail (SMTP) — opcional",
  ajuste: "Ajuste fino",
};

export const VARIAVEIS: VariavelAmbiente[] = [
  // ─── Banco ────────────────────────────────────────────────────────────────
  {
    nome: "SQLSERVER_HOST",
    obrigatoria: false,
    padrao: "localhost",
    descricao: "Nome ou IP do servidor do SQL Server.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_PORT",
    obrigatoria: false,
    padrao: "1433",
    descricao: "Porta do SQL Server. Ignorada quando há instância nomeada.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_DATABASE",
    obrigatoria: true,
    padrao: "sgconexos",
    descricao: "Nome do banco de dados do sistema.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_USER",
    obrigatoria: true,
    padrao: null,
    exemplo: "sgconexos_app",
    descricao: "Login SQL usado pelo sistema.",
    detalhe: [
      "Um login dedicado com db_owner APENAS neste banco, nunca `sa` nem outro",
      "sysadmin. Desde a 1.4.28 o instalador cria `<banco>_app` com senha",
      "aleatória e grava aqui; no kit manual, use criar-login-sgconexos.sql.",
    ],
    // Gravada pelo db-setup (login dedicado), não pelo assistente (1.4.28).
    destinos: ["modelo-manual"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_PASSWORD",
    obrigatoria: true,
    padrao: null,
    exemplo: "TROCAR_PELA_SENHA_REAL",
    descricao: "Senha do login SQL.",
    detalhe: ["⚠️ Em texto puro: restrinja o acesso à pasta a Administradores."],
    // Gravada pelo db-setup (login dedicado), não pelo assistente (1.4.28).
    destinos: ["modelo-manual"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_ENCRYPT",
    obrigatoria: false,
    padrao: "true",
    descricao: "Criptografa a conexão com o banco.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_TRUST_CERT",
    obrigatoria: false,
    padrao: "false",
    exemplo: "true",
    descricao: "Aceita certificado autoassinado do SQL Server.",
    detalhe: [
      "Banco no MESMO servidor, com certificado autoassinado: mantenha `true`.",
      "Banco em servidor SEPARADO: use `false` e um certificado válido, para não",
      "aceitar qualquer certificado em silêncio. Ausente = `false` (1.4.28; antes",
      "a ausência aceitava qualquer certificado). A atualização acrescenta `true`",
      "aos `.env` antigos que não tinham a chave, para nada mudar no dia.",
    ],
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_INSTANCE",
    obrigatoria: false,
    padrao: null,
    exemplo: "SQLEXPRESS",
    comentada: true,
    descricao: "Instância nomeada. Deixe ausente na instância padrão.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SQLSERVER_CRIAR_BANCO",
    obrigatoria: false,
    padrao: null,
    exemplo: "false",
    comentada: true,
    descricao: "Use `false` quando o banco já foi criado pelo administrador.",
    detalhe: [
      "Com `false` o setup não acessa o `master` — é o caso do login ter db_owner",
      "apenas neste banco, sem permissão para criar bancos.",
    ],
    destinos: ["modelo-manual", "assistente"],
    grupo: "banco",
    desdeVersao: "1.0.0",
  },

  // ─── Servidor ─────────────────────────────────────────────────────────────
  {
    nome: "PORT",
    obrigatoria: false,
    padrao: "3000",
    descricao: "Porta em que o Node escuta.",
    detalhe: [
      "Atrás do nginx NÃO é a porta que o usuário acessa: o usuário entra pelo",
      "nginx (80/443), que repassa para cá.",
    ],
    destinos: ["modelo-manual", "assistente"],
    grupo: "servidor",
    desdeVersao: "1.0.0",
  },
  {
    nome: "HOST",
    obrigatoria: false,
    padrao: null,
    exemplo: "127.0.0.1",
    comentada: true,
    descricao: "Interface em que o Node escuta. Ausente = atende a rede.",
    detalhe: [
      "Atrás do nginx, ESTA LINHA É IMPORTANTE: faz o Node escutar somente em",
      "localhost. Sem ela a porta continua alcançável pela rede e é possível",
      "contornar o proxy — e com ele o HTTPS, as regras de acesso e os logs.",
    ],
    destinos: ["modelo-manual", "assistente"],
    grupo: "servidor",
    desdeVersao: "1.0.0",
  },
  {
    nome: "HEAP_MB",
    obrigatoria: false,
    padrao: "8192",
    descricao: "Limite de memória do Node, em MB.",
    detalhe: [
      "Ajuste à RAM do servidor; a importação de 200 mil linhas tem pico próximo",
      "de 460 MB.",
    ],
    destinos: ["modelo-manual", "assistente", "complementar"],
    grupo: "servidor",
    desdeVersao: "1.0.1",
  },
  {
    nome: "SG_BACKUP_DIAS",
    obrigatoria: false,
    padrao: "14",
    descricao: "Quantos dias guardar os backups diários do banco.",
    detalhe: [
      'Usado pela tarefa agendada "SGConexos\\Backup diario" (02:00). Vale para os',
      "backups dela. Os de antes de cada atualização têm regra própria (ficam os 3",
      "mais recentes; os demais saem com mais de 90 dias) e os do DBA não são tocados.",
    ],
    destinos: ["modelo-manual", "assistente", "complementar"],
    grupo: "servidor",
    desdeVersao: "1.2.0",
  },
  {
    nome: "SG_LOG_DIAS",
    obrigatoria: false,
    padrao: "90",
    descricao: "Quantos dias guardar os arquivos de log diários (0 = não apagar).",
    detalhe: [
      "Vale para os arquivos com data no nome, em logs\\: os do sistema",
      "(sgconexos-AAAA-MM-DD.log) e os da rotina de backup. Os da instalação e",
      "os do serviço não são apagados.",
    ],
    destinos: ["modelo-manual", "assistente", "complementar"],
    grupo: "servidor",
    desdeVersao: "1.4.22",
  },
  {
    nome: "SG_CONSULTA_TELA_SEG",
    obrigatoria: false,
    padrao: null,
    exemplo: "120",
    comentada: true,
    descricao: "Tempo máximo, em segundos, de uma consulta da grade de Conexos (padrão: 120).",
    detalhe: [
      "Acima disso a consulta é interrompida e a tela avisa. Aumente só se uma",
      "consulta legítima da grade (filtro ou ordenação pesada numa base muito",
      "grande) estiver sendo cortada.",
    ],
    destinos: ["modelo-manual"],
    grupo: "ajuste",
    desdeVersao: "1.4.24",
  },
  {
    nome: "SG_CHAVE_SEGREDOS",
    obrigatoria: false,
    padrao: null,
    exemplo: "64 caracteres hexadecimais",
    comentada: true,
    descricao: "Chave que cifra os segredos de SSO e de e-mail gravados no banco.",
    detalhe: [
      "NÃO preencha à mão: o instalador gera a chave e a acrescenta a este arquivo",
      "(installer/db-setup.mjs). Não altere nem apague depois: os segredos só",
      "abrem com a chave que os cifrou, e sem ela precisam ser informados de novo",
      "em Administração › Configurações. Ao restaurar o banco em outro servidor,",
      "leve este valor junto. Sem a chave, o sistema recusa guardar segredo novo",
      "(1.4.34); em desenvolvimento, gere uma com",
      "node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    ],
    destinos: ["modelo-manual"],
    grupo: "servidor",
    desdeVersao: "1.4.23",
  },
  {
    nome: "SG_PASTA_TEMP",
    obrigatoria: false,
    padrao: null,
    exemplo: "C:\\Program Files\\SGConexos\\tmp",
    comentada: true,
    descricao: "Pasta dos arquivos temporários (planilhas enviadas e exportadas).",
    detalhe: [
      "O instalador cria `<pasta do sistema>\\tmp`, restrita ao serviço e aos",
      "administradores, e grava este valor (1.4.28). Ausente, vale a pasta",
      "temporária do Windows, que outros programas também usam.",
    ],
    destinos: [],
    grupo: "servidor",
    desdeVersao: "1.4.28",
  },
  {
    nome: "SG_BACKUP_DIR",
    obrigatoria: false,
    padrao: null,
    exemplo: "D:\\Backups\\SGConexos",
    comentada: true,
    descricao: "Pasta do backup diário NO SERVIDOR DO SQL SERVER (padrão: a da instância).",
    detalhe: ["A conta do serviço do SQL Server precisa poder gravar nela."],
    destinos: ["modelo-manual"],
    grupo: "servidor",
    desdeVersao: "1.2.0",
  },

  // ─── SMTP ─────────────────────────────────────────────────────────────────
  {
    nome: "SMTP_HOST",
    obrigatoria: false,
    padrao: null,
    exemplo: "smtp.empresa.com.br",
    comentada: true,
    descricao: "Servidor de e-mail de saída.",
    detalhe: [
      "Usado no e-mail de boas-vindas ao cadastrar usuário. Pode ficar em branco",
      "e ser configurado depois na tela de Administração — o que estiver no banco",
      "tem prioridade sobre o que estiver aqui.",
    ],
    destinos: ["modelo-manual", "assistente"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SMTP_PORT",
    obrigatoria: false,
    padrao: null,
    exemplo: "587",
    comentada: true,
    descricao: "Porta do servidor de e-mail.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SMTP_SECURE",
    obrigatoria: false,
    padrao: null,
    exemplo: "false",
    comentada: true,
    descricao: "`true` para TLS implícito (porta 465).",
    destinos: ["modelo-manual"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SMTP_USER",
    obrigatoria: false,
    padrao: null,
    exemplo: "sistema@empresa.com.br",
    comentada: true,
    descricao: "Usuário de autenticação no SMTP.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SMTP_PASS",
    obrigatoria: false,
    padrao: null,
    comentada: true,
    descricao: "Senha de autenticação no SMTP.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SMTP_FROM",
    obrigatoria: false,
    padrao: null,
    exemplo: "nao-responder@empresa.com.br",
    comentada: true,
    descricao: "Remetente que aparece para quem recebe.",
    destinos: ["modelo-manual", "assistente"],
    grupo: "smtp",
    desdeVersao: "1.0.0",
  },

  // ─── Ajuste fino ──────────────────────────────────────────────────────────
  {
    nome: "SQLSERVER_REQUEST_TIMEOUT",
    obrigatoria: false,
    padrao: null,
    exemplo: "300000",
    comentada: true,
    descricao: "Timeout de consulta em ms (padrão 300000 = 5 min).",
    detalhe: ["Aumente só se o servidor do cliente exigir para cargas muito grandes."],
    destinos: [],
    grupo: "ajuste",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SG_IMPORT_LOTE",
    obrigatoria: false,
    padrao: null,
    exemplo: "50000",
    comentada: true,
    descricao: "Tamanho do lote de parse em streaming (padrão 50000).",
    detalhe: ["Raramente precisa mudar."],
    destinos: [],
    grupo: "ajuste",
    desdeVersao: "1.0.0",
  },
  {
    nome: "SG_NOME_INSTANCIA",
    obrigatoria: false,
    padrao: null,
    exemplo: "SRVAPP01",
    comentada: true,
    descricao: "Nome desta máquina nas tarefas e nos erros (padrão: o nome do Windows).",
    detalhe: [
      "Só faz diferença com dois servidores no mesmo banco (1.4.36): cada tarefa",
      "longa grava qual máquina a executa. Deixe ausente, a não ser que as duas",
      "máquinas tenham o mesmo nome. Letras, números, ponto e hífen; o resto vira hífen.",
      "Dois serviços na MESMA máquina no mesmo banco: um nome diferente em cada .env,",
      "senão um toma e desfaz o trabalho do outro (o log avisa instancia.nome_duplicado).",
    ],
    destinos: ["modelo-manual"],
    grupo: "ajuste",
    desdeVersao: "1.4.36",
  },
  {
    nome: "SG_PROXIES_CONFIAVEIS",
    obrigatoria: false,
    padrao: null,
    exemplo: "10.1.0.5, 10.1.0.6/32",
    comentada: true,
    descricao: "IPs ou CIDRs do balanceador em que se confia o X-Forwarded-For (padrão: só local).",
    detalhe: [
      "Com dois servidores atrás de um balanceador (1.4.36), toda conexão chega com o",
      "IP DELE; sem esta lista, o limite de 20 senhas erradas por endereço contaria",
      "todo mundo como um só. No PRD informe o IP do NetScaler, haja ou não nginx/IIS",
      "local na frente do sistema. Separe por vírgula. Entradas inválidas são ignoradas.",
    ],
    destinos: ["modelo-manual"],
    grupo: "ajuste",
    desdeVersao: "1.4.36",
  },
  {
    nome: "SG_PRAZO_DONO_MS",
    obrigatoria: false,
    padrao: null,
    exemplo: "2100000",
    comentada: true,
    descricao:
      "Só para os roteiros de teste: prazo, em ms, da posse de uma tarefa (padrão 35 min).",
    detalhe: [
      "NÃO use em produção. O prazo é maior que a espera pelo banco (30 min) de",
      "propósito: menor que ela, a outra máquina tomaria por abandonada uma",
      "tarefa que ainda vai voltar a gravar.",
    ],
    destinos: [],
    grupo: "ajuste",
    desdeVersao: "1.4.36",
  },
];

/** Nomes das que o serviço exige para subir. */
export const OBRIGATORIAS = VARIAVEIS.filter((variavel) => variavel.obrigatoria).map(
  (variavel) => variavel.nome,
);

/** As que o instalador acrescenta ao `.env` na atualização, quando faltarem. */
export const COMPLEMENTARES = VARIAVEIS.filter((variavel) =>
  variavel.destinos.includes("complementar"),
);

export function variaveisDoGrupo(grupo: GrupoVariavel): VariavelAmbiente[] {
  return VARIAVEIS.filter((variavel) => variavel.grupo === grupo);
}
