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
end;
