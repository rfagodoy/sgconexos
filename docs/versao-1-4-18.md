# Versão 1.4.18

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.18 |
| Data | 10 de novembro de 2026 |
| Substitui | 1.4.17 |
| Instalador | sgconexos-setup-1.4.18.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão corrige a navegação pelas setas na grade de Conexos quando há colunas fixadas separadas por outras colunas. O restante é o mesmo da 1.4.17.

---

## O que muda

### As setas acompanham o cursor entre Obra e Participante

As colunas **ID**, **Obra** e **Participante** ficam fixadas à esquerda, mas entre Obra e Participante há várias colunas comuns. Ao andar com as setas por essas colunas do meio, a grade não acompanhava o cursor: ele saía da tela pela direita, ou a grade voltava para o começo. Só depois de passar do Participante a navegação ficava normal.

A causa estava na rolagem automática para a célula ativa. Ela tratava o Participante como se já estivesse grudado na borda esquerda, cobrindo a área visível, quando ele ainda estava na posição normal, mais à direita. Ao chegar no próprio Participante, a grade também não rolava até ele.

Agora a rolagem considera só as colunas fixadas que vêm **antes** da célula ativa, e rola até a coluna fixada quando ela ainda não está à vista. A navegação fica fluida em qualquer trecho, com as setas, Shift+setas (seleção), Tab e Home/End.

### O que continua igual

- A aparência da grade e a ordem das colunas.
- As colunas fixadas continuam as mesmas, e as colunas do meio continuam passando por baixo do Participante quando a grade rola além dele.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.18.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.18".

Se a instalação atual for de uma versão anterior à 1.4.17, a migração 047 dela roda nesta atualização. Se for anterior à 1.4.13, valem também as orientações das notas da 1.4.13.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.18".
- [ ] Na grade de Conexos, clicar numa célula logo depois da Obra e andar com a seta para a direita até depois do Participante: a grade acompanha o cursor o tempo todo.
- [ ] Voltar com a seta para a esquerda: a grade também acompanha.

---

## Verificação feita antes da entrega

- Um teste no navegador (`scripts/verificar-navegacao-fixas-e2e.ts`) anda com as setas da coluna logo depois da Obra até quatro colunas depois do Participante, passando por 32 colunas, e volta. A cada passo, confere que a célula ativa está inteira à vista, sem coluna fixada por cima.
  - Com o código da 1.4.17, o teste falhou nos dois sentidos, reproduzindo o defeito.
  - Com a correção, foi aprovado nos dois sentidos.
- Os testes automatizados foram aprovados.
- A atualização não foi exercitada num servidor real.
