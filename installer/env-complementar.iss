{ ==========================================================================
  ⚠️ ARQUIVO GERADO. Não edite à mão.
     Fonte:    src/config/variaveis-ambiente.ts
     Gerar:    npm run gen:env
     Conferir: npm run check:env

  Chaves que o instalador ACRESCENTA ao .env existente quando faltarem.
  Chave que já está no arquivo nunca é tocada, nem para corrigir o valor:
  se está diferente do padrão, alguém quis assim.
  ========================================================================== }

procedure ChavesNovasDoEnv(var Novas: String);
begin
  { HEAP_MB — desde a versão 1.0.1. Limite de memória do Node, em MB. }
  if not EnvTemChave('HEAP_MB') then
    Novas := Novas + 'HEAP_MB=8192' + #13#10;
  { SG_BACKUP_DIAS — desde a versão 1.2.0. Quantos dias guardar os backups diários do banco. }
  if not EnvTemChave('SG_BACKUP_DIAS') then
    Novas := Novas + 'SG_BACKUP_DIAS=14' + #13#10;
  { SG_LOG_DIAS — desde a versão 1.4.22. Quantos dias guardar os arquivos de log diários (0 = não apagar). }
  if not EnvTemChave('SG_LOG_DIAS') then
    Novas := Novas + 'SG_LOG_DIAS=90' + #13#10;
end;
