# Versão 1.4.5

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.5 |
| Data | 29 de outubro de 2026 |
| Substitui | 1.4.4 |
| Instalador | sgconexos-setup-1.4.5.exe |
| Migração de banco | Não. O instalador faz o backup do banco antes, como sempre. |
| Recálculo depois da atualização | Não. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige o defeito que a 1.4.4 tentou corrigir e não corrigiu. Na manhã de 29/10/2026, já com a 1.4.4 instalada, a planilha corrigida foi importada de novo, e a tela mostrou outra vez:

> A importação foi interrompida: O processo que aplicava esta carga parou antes de terminar (servidor reiniciado ou falha ao registrar o erro).

---

## O que muda

### A verificação automática enxerga as cargas em andamento

**A causa real.** A 1.4.3 trouxe uma verificação automática que procura carga presa e a desfaz. Ela roda no máximo uma vez por minuto, quando alguém usa o sistema. Uma carga é dada como presa quando está "aplicando" e o servidor não a tem na sua lista de cargas em processamento.

Na montagem do sistema para produção, o código da importação sai em **duas cópias**: uma atende o botão Importar, a outra é a que a verificação automática usa. Cada cópia tinha a sua própria lista. O botão anotava a carga na lista dele, e a verificação olhava a outra, que estava sempre vazia. Assim, **toda** carga em andamento era tomada por presa e desfeita no primeiro minuto, e não só a que caísse numa janela de poucos segundos, como a 1.4.4 supunha.

Nos testes da 1.4.4 o código rodava sem essa montagem, numa cópia só. Por isso o defeito não apareceu antes da entrega.

**Agora.** A lista de cargas em processamento fica num lugar único do servidor, compartilhado pelas duas cópias. Uma checagem nova confere isso no próprio sistema montado para produção, para o defeito não voltar.

O desfazer automático de carga realmente interrompida continua igual ao da 1.4.3.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.5.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento"). Se a carga que caiu na 1.4.4 ainda aparecer, aguarde um ou dois minutos: o sistema a desfaz sozinho e libera a importação.
3. Execute o instalador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.5".

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que fazer depois de atualizar

1. **Importar de novo** a planilha corrigida.
2. Continua pendente pedir à TI do cliente que verifique **por que o SQL Server ficou fora do ar** entre cerca de 00:05 e 00:30 de 29/10 (log do SQL Server e Visualizador de Eventos do Windows no RRDVHOA0301).

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.5".
- [ ] Administração › Importação mostra "Nenhuma importação em andamento".
- [ ] A planilha corrigida importa até o fim, e a Auditoria mostra "Importação em massa: … conexo(s) criado(s)".

---

## Verificação feita antes da entrega

| Verificação | Resultado |
|---|---|
| No sistema montado para produção: carga registrada pelo lado do botão Importar é vista como "aplicando", e não como presa, pela cópia que a verificação automática usa | Aprovado |
| Checagem nova sobre a montagem de produção: as duas cópias usam a mesma lista (falharia na 1.4.4) | Aprovado |
| Scripts da 1.4.3 e 1.4.4 (carga recém-tomada, carga presa, desfazer automático), contra o banco | Aprovado |
| Testes automáticos, checagem de tipos, lint e compilação de produção | Aprovado |

Uma importação completa de ponta a ponta pela tela não foi refeita para esta versão. A correção foi provada sobre o sistema montado para produção, que é onde o defeito estava.
