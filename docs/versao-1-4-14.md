# Versão 1.4.14

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.14 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.13 |
| Instalador | sgconexos-setup-1.4.14.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão muda só um texto de tela. O restante é o mesmo da 1.4.13.

---

## O que muda

### O aviso da troca em conexo pago

Nas janelas de troca do **Participante** e do **Contratado e/ou favorecido**, a opção "Trocar também o conexo já pago" dizia: "O pagamento feito continua registrado para quem recebeu".

A frase prometia mais do que o sistema faz: não existe um registro do pagamento ligado a quem recebeu. O texto agora diz o que acontece:

> O conexo pago passa a mostrar a pessoa nova, com os dados do pagamento antigo. Quem era antes fica no histórico. Use para corrigir um lançamento na pessoa errada.

O funcionamento da troca não mudou:

- com a opção desligada, que é o padrão, os conexos pagos ficam de fora;
- com a opção ligada, a Situação, o valor pago, a AP e os cálculos continuam os mesmos, e a linha passa a mostrar a pessoa nova.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.14.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.14".

Se a instalação atual for de uma versão anterior à 1.4.13, valem também as orientações das notas da 1.4.13, como não excluir as linhas de origem dos rateios antigos antes de atualizar. As migrações dela rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.14".
- [ ] Selecionar um conexo Pago e abrir "Trocar participante…" e "Trocar contratado…": as duas janelas mostram o texto novo.

---

## Verificação feita antes da entrega

- No ambiente de desenvolvimento, com um conexo Pago, as duas janelas mostram o texto novo e não mostram mais o antigo (`scripts/verificar-rateio-herdeiros-e2e.ts`).
- Os testes automatizados foram aprovados.
- A atualização não foi exercitada num servidor real.
