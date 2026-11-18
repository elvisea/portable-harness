---
name: debug
description: Depuração sistemática de um bug, teste falhando ou comportamento inesperado — reproduz, coleta evidência, isola, rastreia até a causa raiz, escreve um teste que falha e só então corrige, sem correção por tentativa e erro. Use quando pedirem para "depurar", "investigar esse bug", "por que esse teste falha", "isso funcionava ontem", e também para corrigir um teste quebrado ou um bug no trabalho local, mesmo com pressa ("o teste X quebrou, corrige", "é urgente, é só uma linha"), diante de teste instável (flaky), ou quando uma correção já falhou uma vez. NÃO use para erros de página no navegador (use qa:errors), para acompanhar ou corrigir a CI de um PR aberto (use flow:pr-watch, que remete aqui quando a causa não é óbvia), para corrigir itens reprovados de um eval-report (use sdd:fix) nem para lentidão (use qa:perf) nem para pane de servidor ou container fora do ar (use infra:incident).
argument-hint: "<sintoma, teste ou comando que falha>"
---

# Depuração sistemática

**Sem causa raiz, sem correção.** Mudar código para "ver se resolve" esconde o defeito, cria outros e gasta tentativas. Toda correção sai de uma causa demonstrada com evidência.

Pressa ou causa "óbvia" não pulam o passo 1: "é só uma linha" e "pode corrigir direto" pedem a correção, não dispensam rodar antes o comando que falha. Rodar leva segundos e confirma que a linha certa é a culpada; a primeira ferramenta a mexer no código vem **depois** dessa saída.

## 1. Reproduzir

1. Transforme o sintoma num **comando determinístico** que falha: `gates --only test`, `pm exec <runner> <arquivo> -t "<nome>"`, um `curl`, um script mínimo. Anote o comando e a saída exata.
2. Não reproduz? Não corrija. Colete mais dados (log, entrada exata, ambiente, versão, ordem dos testes) até reproduzir, ou relate ao usuário o que faltou.
3. Intermitente (flaky): rode em laço (`for i in $(seq 20); do <cmd> || break; done`) para medir a frequência, e varie ordem e paralelismo para achar a condição.

## 2. Coletar evidência

- Leia **a mensagem de erro inteira** e a stack trace até o primeiro quadro do projeto. A resposta costuma estar ali.
- **O que mudou:** `git log --oneline -15 -- <caminho>`, `git diff origin/<integração>...HEAD -- <caminho>` (a branch de `branches` no `.harness/config.json`), dependência atualizada (lockfile), config ou env (`.env.example`, nunca `.env*`).
- **Funcionava antes?** Ache um commit bom e use `git bisect run <comando do passo 1>` em vez de adivinhar.
- **Exemplo que funciona:** código parecido no projeto que não falha. Liste todas as diferenças, mesmo as que parecem irrelevantes.
- **Processo que morre sozinho** (saída 143 = SIGTERM, 137 = SIGKILL, segundos depois do Ready): antes de culpar o código ou outro worktree, veja se foi falta de memória. Rode `free -h` e `journalctl -k | grep -i 'killed process'` (OOM killer do kernel); se a máquina usa earlyoom, também `journalctl -u earlyoom --since -15min`. Conte quantos composes e devs estão no ar (`wt ls`, `docker ps`).
- Sistema com várias camadas (web → API → banco, job → fila): instrumente **cada fronteira** (o que entra, o que sai) numa execução só, para ver em qual camada o valor estraga.

## 3. Rastrear até a causa raiz

O ponto onde o erro estoura raramente é onde o defeito nasce. Siga o valor errado **para trás**: quem chamou com esse valor, de onde ele veio, até a origem. Corrija na origem, não no sintoma.

- ❌ `if (!user) return` no ponto que quebrou porque `user` chegou `undefined`.
- ✅ Descobrir por que `user` chegou `undefined` (o repository filtra pelo tenant errado) e corrigir ali.

Depois de corrigir na origem, uma validação nas fronteiras por onde o valor passa é bem-vinda quando torna o defeito impossível de voltar, mas não substitui a correção.

## 4. Testar uma hipótese por vez

1. Escreva a hipótese: "a causa é X porque Y (evidência)".
2. Faça **o menor experimento** que a confirme ou refute: um log, um assert, um valor fixo, sem corrigir ainda.
3. Refutada: descarte e volte ao passo 2 com o que aprendeu. Não empilhe uma segunda mudança sobre a primeira.
4. Remova a instrumentação temporária antes do commit.

## 5. Teste que falha, depois a correção

1. Escreva o **teste de regressão** que reproduz o defeito no nível certo (unitário onde a causa está; integração se a causa é a costura entre camadas) e **veja-o falhar pelo motivo esperado**. Falhou por outro motivo, ou passou: o teste não pega o defeito, ajuste antes de seguir.
2. Aplique **uma** correção, na causa raiz.
3. O teste passa, o comando do passo 1 deixa de falhar e `gates` fica verde.
4. Commit segundo o `/flow:commit` (`fix(<escopo>): …`), com o teste no mesmo commit. Chamada por um fluxo que define o próprio commit (`sdd:fix`, `sdd:implement`, `flow:pr-watch`): não faça commit aqui, deixe teste e correção na árvore e volte a ele.

Sem como testar automaticamente (infra, ambiente, script de deploy): registre a reprodução manual e o resultado antes e depois.

## 6. Quando parar

- **Três correções** que não resolveram, ou cada correção revela um problema novo em outro lugar: pare. Chamada por um fluxo com orçamento próprio de tentativas (`sdd:fix`, `sdd:implement`, `flow:pr-watch`), vale o desse fluxo: cada correção conta lá, não soma às três daqui. O problema provavelmente é de desenho, não de linha. Relate ao usuário as hipóteses testadas, a evidência e o que você acha que precisa mudar, antes de tentar a quarta.
- A causa está fora do repo (serviço externo, runner, dependência com bug): documente a evidência e proponha contorno ou issue upstream; não altere o código do projeto para esconder o problema.

## Teste instável (flaky)

- A causa típica é **tempo**: `sleep` fixo, ordem de execução, estado compartilhado entre testes, relógio real, porta ou arquivo disputado.
- Troque espera fixa por **espera por condição** (aguardar o evento, o elemento ou o estado, com timeout), isole o estado por teste e congele o relógio quando o teste depende de data.
- Retry automático e aumento de timeout **não** são correção: escondem a corrida.

## Sinais de que você saiu do método

- "Vou tentar mudar X para ver se resolve."
- Propor correção antes de ter rodado o comando que reproduz.
- Mexer em vários lugares de uma vez.
- "Deve ser cache / timing / ambiente" sem evidência.
- Corrigir o teste para combinar com o comportamento errado.

Voltou a um desses: retorne ao passo 1.

## Relatório

```
Bug: <sintoma em 1 linha>
Reprodução: <comando> → <saída que falhava>
Causa raiz: <arquivo:linha — o que estava errado e por quê>
Evidência: <log, bisect, diferença com o exemplo que funciona>
Correção: <o que mudou> · Teste: <arquivo do teste de regressão>
Gates: OK (ou o gate que falhou)
Hipóteses descartadas: <lista curta>
```

## Proibido

- Desligar teste, regra de lint ou type check, ou usar `@ts-ignore`, `any`, `.skip` e `continue-on-error` para "resolver" (regras do `/flow:gates`).
- Engolir a exceção (`catch {}`) ou devolver valor padrão no ponto do sintoma para o erro sumir.
- Imprimir ou ler `.env*` e segredos durante a investigação.
