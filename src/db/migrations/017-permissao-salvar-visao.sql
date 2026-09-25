/* ============================================================================
   Migração 017 — a permissão `conexos.salvar_visao`
   ----------------------------------------------------------------------------
   Até aqui, criar uma visão exigia `conexos.gerenciar_colunas`. As duas coisas
   viviam na mesma caixinha do perfil, e o efeito era um beco sem saída:

     quem tinha `conexos.editar` mas não `gerenciar_colunas` conseguia ajustar
     colunas, ordem e filtros na tela — porque isso é dele — mas não tinha onde
     guardar. O ajuste vivia só naquela sessão e morria ao trocar de visão.

   O problema de simplesmente afrouxar a guarda é que, desde a 1.0.8, TODA
   visão é de todos: soltá-la para qualquer um significaria cada usuário
   publicando visões na lista da equipe inteira. Quem decide isso é quem
   administra, e para decidir precisa de uma caixinha separada.

   POR QUE UMA PERMISSÃO NOVA, E NÃO REUSAR A QUE EXISTE:

   As duas ações que moravam em `gerenciar_colunas` têm riscos de tamanhos bem
   diferentes. Guardar um arranjo de colunas é rotina de quem usa o sistema.
   RENOMEAR uma coluna muda o rótulo na tela de todo mundo, para sempre. Juntar
   as duas obrigava o administrador a conceder a segunda para liberar a
   primeira.

   ESTA MIGRAÇÃO NÃO TIRA NADA DE NINGUÉM:

   Todo perfil que já tem `conexos.gerenciar_colunas` ganha
   `conexos.salvar_visao` junto. Quem criava visão ontem continua criando hoje,
   sem o administrador precisar tocar em nada. A separação só passa a valer
   para o que for concedido daqui em diante.

   As permissões são um ARRAY JSON em `access_profiles.permissions`, então o
   acréscimo é feito com as funções JSON do SQL Server. `JSON_MODIFY` com
   `append` cuida do array; a guarda do `WHERE` evita duplicar em quem rodar a
   migração duas vezes (ela é idempotente, como todas).
   ============================================================================ */

UPDATE access_profiles
   SET permissions = JSON_MODIFY(permissions, 'append $', 'conexos.salvar_visao')
 WHERE ISJSON(permissions) = 1
   AND EXISTS (
         SELECT 1 FROM OPENJSON(permissions)
          WHERE [value] = 'conexos.gerenciar_colunas')
   AND NOT EXISTS (
         SELECT 1 FROM OPENJSON(permissions)
          WHERE [value] = 'conexos.salvar_visao');
GO
