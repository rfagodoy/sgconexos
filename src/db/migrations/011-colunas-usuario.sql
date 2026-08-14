/* ============================================================================
   Migração 011 — Colunas de usuário viram SCHEMA, não preferência
   ----------------------------------------------------------------------------
   A definição de cada coluna criada no gerenciador — nome técnico, TIPO, opções
   de lista, tamanho máximo — vivia em `user_preferences`, na chave
   `conexos:columns-config:v1`, indexada pelo LOGIN de quem criou. Os DADOS
   correspondentes sempre viveram em `conexos.custom_fields`, um JSON na tabela
   de conexos, que é global.

   Ou seja: o dado era de todo mundo, e o significado dele era de uma pessoa.

   O que isso causava, verificado na base:

     • As 5 colunas existentes estavam SÓ no usuário `admin`. Qualquer outro
       usuário entrando não via nenhuma delas — o dado estava gravado nos
       conexos e era invisível para ele.
     • Apagar a linha de preferência do `admin`, ou renomear o login dele,
       deixaria o JSON dos conexos sem o dicionário que o interpreta.
     • A importação PRECISA do tipo para converter data e número (senão grava o
       serial cru do Excel). Ela varria a configuração de TODOS os usuários e
       ficava com a primeira definição de cada nome técnico — num
       `select ... from user_preferences` SEM `ORDER BY`. Dois usuários
       declarando o mesmo nome com tipos diferentes fariam o vencedor depender
       da ordem que o SQL Server devolvesse, e mudar entre execuções.

   Aqui a definição passa a ser SCHEMA COMPARTILHADO, numa tabela, com o nome
   técnico único. Continua em `user_preferences` só o que é legitimamente de
   cada pessoa: visibilidade, ordem, largura e rótulo sobrescrito — exatamente o
   mesmo tratamento que as colunas NATIVAS já recebiam.

   ⚠️ Os dados em `conexos.custom_fields` NÃO são tocados. A chave do JSON é o
   nome técnico, que é preservado na migração — as colunas continuam lendo o que
   já estava lá.

   Idempotente. Instalação nova já vem pronta pelo init.sql.
   ============================================================================ */

IF OBJECT_ID('dbo.conexos_colunas_usuario', 'U') IS NULL
BEGIN
  CREATE TABLE conexos_colunas_usuario (
    id             NVARCHAR(150)  NOT NULL CONSTRAINT pk_conexos_colunas_usuario PRIMARY KEY,
    /* Vira caminho JSON literal em `json_modify($.nome_tecnico)` na importação,
       e é a chave dentro de `conexos.custom_fields`. Validado no servidor por
       ^[a-z0-9_]+$ antes de qualquer escrita. */
    nome_tecnico   NVARCHAR(150)  NOT NULL CONSTRAINT uq_colunas_usuario_nome UNIQUE,
    rotulo         NVARCHAR(450)  NOT NULL,
    tipo           NVARCHAR(30)   NOT NULL,
    tamanho_max    INT            NULL,
    entidade       NVARCHAR(40)   NOT NULL CONSTRAINT df_colunas_usuario_ent DEFAULT 'MANUTENCAO_CONEXOS',
    opcoes         NVARCHAR(MAX)  NULL,  -- JSON array, quando tipo = 'lista'
    criado_em      DATETIMEOFFSET NOT NULL CONSTRAINT df_colunas_usuario_criado DEFAULT SYSDATETIMEOFFSET(),
    criado_por     NVARCHAR(200)  NULL,
    atualizado_em  DATETIMEOFFSET NULL,
    atualizado_por NVARCHAR(200)  NULL
  );
END
GO

/* ─── Migração dos dados que já existem ───────────────────────────────────────
   Lê o `custom[]` de TODAS as configurações gravadas e promove cada nome técnico
   uma única vez.

   O desempate é EXPLÍCITO (`row_number` por criado_em, depois user_id) porque a
   regra antiga — "a primeira que aparecer" sem ORDER BY — é justamente o defeito
   que esta migração corrige. Aqui acontece uma vez, de forma determinística, e
   o resultado fica gravado.

   `OPENJSON` exige SQL Server 2016+, que já é o piso do projeto. */

IF NOT EXISTS (SELECT 1 FROM conexos_colunas_usuario)
BEGIN
  WITH extraidas AS (
    SELECT
      j.id,
      j.technicalName,
      j.label,
      j.type,
      j.maxLength,
      j.entidade,
      j.opcoes,
      j.createdAt,
      j.createdBy,
      up.user_id,
      ROW_NUMBER() OVER (
        PARTITION BY LOWER(j.technicalName)
        ORDER BY ISNULL(j.createdAt, '9999'), up.user_id
      ) AS rn
    FROM user_preferences up
    CROSS APPLY OPENJSON(up.value, '$.custom') WITH (
      id            NVARCHAR(150)  '$.id',
      technicalName NVARCHAR(150)  '$.technicalName',
      label         NVARCHAR(450)  '$.label',
      type          NVARCHAR(30)   '$.type',
      maxLength     INT            '$.maxLength',
      entidade      NVARCHAR(40)   '$.entidade',
      opcoes        NVARCHAR(MAX)  '$.opcoes' AS JSON,
      createdAt     NVARCHAR(50)   '$.createdAt',
      createdBy     NVARCHAR(200)  '$.createdBy'
    ) j
    WHERE up.[key] = 'conexos:columns-config:v1'
      AND ISJSON(up.value) = 1
      AND j.technicalName IS NOT NULL
      AND j.technicalName <> ''
  )
  INSERT INTO conexos_colunas_usuario
    (id, nome_tecnico, rotulo, tipo, tamanho_max, entidade, opcoes, criado_em, criado_por)
  SELECT
    ISNULL(id, LOWER(technicalName)),
    technicalName,
    ISNULL(NULLIF(label, ''), technicalName),
    ISNULL(NULLIF(type, ''), 'texto'),
    maxLength,
    ISNULL(NULLIF(entidade, ''), 'MANUTENCAO_CONEXOS'),
    opcoes,
    ISNULL(TRY_CONVERT(DATETIMEOFFSET, createdAt), SYSDATETIMEOFFSET()),
    createdBy
  FROM extraidas
  WHERE rn = 1;
END
GO
