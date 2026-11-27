# Fundamentos de teste (filtro do `stack:test-guide`)

Adaptado do `testing-fundamentals.md` do devfullcycle/mba-ia-greenfield-project. Princípios neutros de stack: o guia do projeto traduz cada um para o código real. O padrão de testes por camada do harness está no `stack:nestjs` (§8) e no `stack:nextjs` (§9) da `references/architecture.md` de cada um.

## Vale testar

- **Regra de negócio com ramificação:** condicionais, máquina de estados, permissão, cálculo.
- **Fronteira de segurança:** autenticação, autorização (dono do recurso, papel), rate limit, validação e sanitização de entrada.
- **Integridade de dados:** transformação, serialização, migration, fuso e datas, arredondamento.
- **Tratamento de erro:** serviço externo fora, banco indisponível, usuário sem permissão; o formato de erro do projeto.
- **Fluxos críticos:** login, envio de solicitação, upload, exportação (PDF/CSV), notificação.
- **Contrato com sistema externo:** consulta ao banco, mapeamento de campos, restrição única, formato de mensagem, requisição HTTP a terceiros. Mesmo sem ramificação, consulta ou mapeamento errado é bug que só teste de integração pega.
- **Configuração de biblioteca:** o que o projeto configura (JWT, cache, throttler, filas) é contrato; use a biblioteca real com configuração de teste, não um mock.
- **Montagem de módulo/DI:** import faltando ou provider errado só quebra em tempo de execução; um teste que compila o módulo pega.

## Não vale testar

- Comportamento do framework (roteamento, renderização, persistência do ORM), exceto o que codifica uma suposição sobre o sistema externo.
- Cada regra de validação: um teste por rota provando que a validação está ligada basta, salvo regra de segurança ou de negócio.
- **Teste espelho:** a asserção copia o valor que a implementação devolve.
- Cobertura duplicada entre camadas: cada teste pega um bug que nenhum outro pega. E2E de HTTP **não** substitui o teste de integração do service com o banco.
- **Teste de fiação:** só confere que um mock foi chamado com tais argumentos (exceção: compilação de módulo).
- Estrutura estática (campo existe, tipo do campo, valor inicial) e saída sem comportamento.
- Variações de entrada que passam pelo mesmo caminho.

## Mock saudável

- Mock na **fronteira significativa**, não dentro dela: o service que você escreveu é mockado no teste de quem o usa (ele tem os próprios testes); método privado nunca.
- Teste de sanidade: dá para descrever o comportamento observável que o teste prova sem citar o mock? Se não, é fiação.
- Muitos mocks para montar um teste: a unidade faz coisa demais, ou o teste deveria ser de integração.
- Função lenta e pura (bcrypt): não mocke; use custo menor.

## Cada camada responde uma pergunta

| Camada     | Pergunta                                     | Mock                                                                              |
| ---------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| Unitário   | a lógica está certa?                         | services próprios mockados; biblioteca configurada real; efeito colateral mockado |
| Integração | o contrato com o sistema externo está certo? | sistema real (container) ou fake; sem camada HTTP                                 |
| E2E (HTTP) | o contrato HTTP está certo?                  | stack HTTP real (supertest, `fetch` no route handler); sistemas reais ou fakes    |
| Navegador  | o usuário consegue fazer a tarefa?           | app de pé; só o essencial (o `qa:smoke` cobre a verificação visual)                 |

"E2E" aqui é teste de HTTP de ponta a ponta, não de navegador nem multi-serviço.

## Real ou fake na integração

| Sistema                  | Estratégia                  | Por quê                                 |
| ------------------------ | --------------------------- | --------------------------------------- |
| Banco (Postgres)         | real, em container ou na CI | rápido, controlável, a consulta importa |
| Fila / cache             | real em container           | o comportamento depende do broker       |
| E-mail (SMTP)            | fake (captura em memória)   | lento e com efeito colateral            |
| API de terceiros         | fake (servidor HTTP ou MSW) | custo, limite de taxa, instabilidade    |
| Armazenamento de arquivo | fake local ou emulador      | evita rede e custo                      |
| Provedor de IA (LLM)     | modelo falso injetado       | custo, chave, resposta variável         |

Provedor de IA: padrão em [ai-testing.md](ai-testing.md).

Regra: sobe em container em menos de 5 s, sem custo nem instabilidade → real; senão, fake que captura o comportamento observável.
