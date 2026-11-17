# Versão 1.4.20

## Resumo

| Item | Valor |
|---|---|
| Versão | 1.4.20 |
| Data | 17 de novembro de 2026 |
| Substitui | 1.4.19 |
| Instalador | sgconexos-setup-1.4.20.exe |
| Migração de banco | Não. |
| Recálculo depois da atualização | Não. Nenhum valor gravado ou calculado muda. |
| Assinatura digital | Não. O Windows exibirá o aviso do SmartScreen. |

A soma de verificação SHA-256 do instalador está publicada na página da versão, junto com o arquivo.

Esta versão troca o logotipo do sistema pelo logotipo **Conexus**. O funcionamento é o mesmo da 1.4.19.

---

## O que muda

### O logotipo Conexus

O logotipo antigo ("Conexos") dá lugar ao Conexus em todos os pontos em que aparecia, e em dois em que não havia logotipo.

| Onde | Como fica |
|---|---|
| Menu lateral | O símbolo e a palavra "CONEXUS" em branco. Com o menu recolhido, só o símbolo. |
| Aba do navegador | O símbolo, no lugar do ícone antigo. |
| Tela de login | O logotipo Conexus completo, com a assinatura "Gestão de Direitos Conexos", acima do formulário. O logotipo da Record continua no painel azul. |
| Documentos em PDF | O símbolo e a palavra "CONEXUS" na faixa do cabeçalho, nos documentos gerados a partir desta versão. |
| Instalador | O ícone do arquivo e as imagens do assistente de instalação, que não tinham logotipo. |

O logotipo é legível nos temas claro e escuro. O menu lateral é escuro nos dois temas e usa a versão de letras brancas; a tela de login e o instalador, de fundo branco, usam a de letras azul-marinho.

### O que não muda

- O nome do sistema nos textos continua "Sistema de Gestão de Conexos": no título da aba, nos documentos e nas telas.
- O serviço do Windows e a pasta de instalação continuam "SGConexos".
- Os documentos em PDF já publicados continuam com o logotipo antigo.

---

## O que acontece com os dados na atualização

- Nenhuma tabela muda e nenhum valor gravado é alterado.
- A configuração da instalação (.env) é mantida como está.

---

## Como atualizar

1. Copie o arquivo sgconexos-setup-1.4.20.exe para o servidor.
2. **Confirme que nenhuma importação está em andamento** (Administração › Importação: "Nenhuma importação em andamento").
3. Execute o instalador como administrador. O Windows exibirá o aviso do SmartScreen, porque o arquivo não é assinado. Escolha "Mais informações" e depois "Executar assim mesmo".
4. Deixe marcado "Atualizar a instalação existente" e siga o assistente.
5. Confirme, ao final, que o rodapé do sistema exibe "Versão 1.4.20".

Se a instalação atual for de uma versão anterior à 1.4.19, valem também as orientações das notas das versões intermediárias. As migrações delas rodam nesta atualização.

**Janela recomendada:** fora do horário de uso, porque o serviço fica indisponível durante a troca, que leva poucos minutos.

---

## O que conferir depois de atualizar

- [ ] O rodapé mostra "Versão 1.4.20".
- [ ] A tela de login mostra o logotipo Conexus acima do formulário e o da Record no painel azul.
- [ ] O menu lateral mostra o logotipo Conexus; recolhido (Ctrl+B), só o símbolo.
- [ ] A aba do navegador mostra o símbolo novo. Se aparecer o ícone antigo, é a cópia guardada pelo navegador: Ctrl+F5 atualiza.

---

## Verificação feita antes da entrega

- No ambiente de desenvolvimento, a tela de login e o menu lateral foram conferidos com o logotipo novo: menu aberto e recolhido, nos temas claro e escuro.
- Os testes automatizados foram aprovados.
- O instalador foi compilado com o ícone e as imagens novas. O assistente não foi aberto para conferir as imagens na tela.
- A atualização não foi exercitada num servidor real.
