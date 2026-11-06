# Versão 1.4.15

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.15 |
| Data | 5 de novembro de 2026 |
| Substitui | 1.4.14 |
| Instalador | sgconexos-setup-1.4.15.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a busca da janela de troca do Participante. O restante é o mesmo da 1.4.14.

---

## O que muda

### A troca do Participante só oferece pessoa física

A célula Participante já listava só pessoas físicas, mas a janela "Trocar participante" tinha uma busca própria, que trazia todos os cadastros. Isso acontecia pelo botão **Trocar participante…** da barra e pelo link "Trocar participante" da janela "Corrigir o nome no cadastro".

Agora a busca dessa janela só traz **pessoas físicas brasileiras e estrangeiras**, por qualquer caminho. O servidor também recusa pessoa jurídica como novo participante, com a mensagem "O participante precisa ser pessoa física".

A troca do **Contratado e/ou favorecido** não muda: continua aceitando todos os tipos de cadastro.

### O que continua igual

- Os conexos que já têm pessoa jurídica como participante continuam como estão.
- A planilha de atualização ainda pode trocar o Participante para uma pessoa jurídica.
- As regras de "conexos futuros" já criadas continuam valendo na regeração, mesmo que apontem para uma pessoa jurídica.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.15.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.15".

Se a instalação atual for de uma versão anterior à 1.4.13, valem também as orientações das notas da 1.4.13, como não excluir as linhas de origem dos rateios antigos antes de atualizar. As migrações dela rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.15".
- [ ] Na célula Participante, clicar em "Corrigir o nome" e depois no link "Trocar participante": a busca da janela só traz pessoas físicas.
- [ ] Selecionar um conexo e clicar em "Trocar participante…": a busca também só traz pessoas físicas.
- [ ] Selecionar um conexo e clicar em "Trocar contratado…": a busca continua trazendo pessoas jurídicas.

---

## Verificação feita antes da entrega

- O teste de ponta a ponta (`scripts/verificar-rateio-herdeiros-e2e.ts`) foi escrito antes da correção e reproduziu o defeito: a pessoa jurídica aparecia nos dois caminhos, e o servidor aceitava a troca. Depois da correção, ele foi aprovado, e a troca do Contratado continuou listando pessoa jurídica.
- Os verificadores da troca de participante e os testes automatizados foram aprovados.
- A atualização não foi exercitada num servidor real.
