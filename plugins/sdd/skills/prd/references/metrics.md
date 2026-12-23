# Métricas de produto: plano de medição

Referência do § 4 do PRD ("Objetivos e métricas") e da checagem de medição do `sdd:spec` (§ 2, "Medição"). O objetivo é o produto chegar à produção já medindo o que o PRD promete. Métrica que só tem nome e meta, sem fonte, fica para depois e não é medida.

## 1. Funil AARRR

Percorra as cinco etapas com a pessoa. Nem todo produto precisa de todas: etapa que não se aplica fica registrada como "não se aplica", com o motivo.

| Etapa | Pergunta | Exemplo de métrica |
| ----- | -------- | ------------------ |
| **Aquisição** | De onde o usuário vem e quantos chegam? | visitantes únicos por dia e por origem |
| **Ativação** | Qual é a primeira experiência de valor? | % dos cadastrados que concluem a primeira ação-chave em 7 dias |
| **Retenção** | O usuário volta? | % de ativos na semana 4 sobre os ativados na semana 0 |
| **Receita** | Quanto e quantos pagam? | conversão visitante → compra, receita por mês, ticket médio |
| **Referência** | O usuário traz outros? | cadastros vindos de link de indicação ou de compartilhamento |

### Eventos típicos por tipo de produto

| Tipo | Aquisição | Ativação | Retenção | Receita | Referência |
| ---- | --------- | -------- | -------- | ------- | ---------- |
| **Marketplace** | página de oferta vista, origem | primeiro anúncio publicado ou primeira compra | compra recorrente, anúncio renovado | pedido pago, comissão | anúncio compartilhado |
| **SaaS** | página de preço vista, cadastro iniciado | onboarding concluído, primeiro recurso usado | login semanal, uso do recurso principal | assinatura ativada, upgrade, cancelamento | convite enviado e aceito |
| **Conteúdo pago** | prévia ou amostra reproduzida, perfil visto | cadastro após a amostra | consumo recorrente, renovação | paywall visto → compra ou assinatura | link de conteúdo compartilhado |

## 2. Métrica de negócio × evento de topo de funil

Antes de criar um evento, veja se a métrica já sai do banco.

- **Métrica de negócio:** sai por consulta (SQL) das tabelas que o produto já tem: cadastros, pedidos, assinaturas, pagamentos, conteúdos publicados. Não pede código novo de captura, só a consulta e a tela do painel. Exemplo: receita do mês = soma dos pagamentos confirmados.
- **Evento de topo de funil:** o que acontece antes de existir um registro de negócio e que por isso nenhuma tabela guarda: página vista, impressão de um item, toque em CTA, paywall exibido, amostra reproduzida. Pede captura (beacon do cliente ou registro no servidor).

Regra prática: se a ação grava uma linha numa tabela de negócio, é métrica de negócio. Se não grava nada, é evento.

## 3. Lista fechada de eventos

- Os eventos formam um **enum** no contrato da API (ex.: um `z.enum([...])` no schema compartilhado, quando o projeto usa Zod). Nunca string livre: nome digitado errado vira uma métrica que ninguém consulta.
- Nome em inglês, `snake_case`, no formato objeto + ação no passado: `page_viewed`, `cta_clicked`, `paywall_viewed`, `sample_played`.
- Cada evento tem um conjunto fixo de propriedades: o id da entidade (ver § 6), a origem e a etapa. Propriedade nova é mudança de contrato.
- Evento novo entra pelo PRD ou pela spec da feature, nunca direto no código.

## 4. Privacidade sem cookie (LGPD)

Padrão para medir acesso sem banner de consentimento e sem dado pessoal. O projeto pode divergir (outro prazo de retenção, outro identificador), registrando o motivo num ADR:

- **Visitante anônimo:** `visitor_hash = HMAC(sal_do_dia, ip + user_agent)`. O IP e o User-Agent entram só no cálculo e não são gravados.
- **Sal diário:** um sal aleatório por dia, guardado no banco e **apagado no dia seguinte**. Sem o sal, o hash de ontem não pode ser recalculado nem ligado ao de hoje: o visitante é único por dia, nunca rastreado entre dias.
- **Nada de dado identificável no evento:** sem IP, sem User-Agent, sem URL completa (só o caminho, sem query string, que pode trazer e-mail ou token). A origem vem de `utm_source` ou do domínio do referer, não do referer inteiro.
- **`user_id` só na área logada**, onde o usuário já aceitou os termos. Na área pública, só o `visitor_hash`.
- **Retenção:** evento bruto por 90 dias. Um job diário consolida os totais (por dia, evento, entidade e origem), e os totais ficam para sempre. Depois disso, um expurgo apaga o bruto vencido.
- **Descarte na entrada:** robô (User-Agent de crawler conhecido) e pré-carregamento (`Sec-Purpose: prefetch` ou `Purpose: prefetch`) não viram evento.
- **Beacon com limite por IP:** o endpoint que recebe eventos do cliente é público e precisa de rate limit por IP, aplicado em memória, sem gravar o IP. Sem o limite, qualquer script infla as métricas.

## 5. Ferramenta: eventos próprios × serviço externo

Só se aplica quando o plano tem ao menos um evento: produto em que todas as métricas saem de tabelas de negócio não precisa de ferramenta nem de ADR.

Decisão padrão: **eventos próprios no banco do projeto**. Registre a escolha num ADR (`sdd:adr`) no primeiro PRD que tiver evento.

| Critério | Eventos próprios no banco | GA4 | PostHog (nuvem) | Umami / Plausible |
| -------- | ------------------------- | --- | --------------- | ----------------- |
| Junta com dado de negócio (pedido, assinatura) | sim, por SQL | não, só exportando | parcial, enviando os dados | não |
| Cookie e banner de consentimento | não | sim | sim por padrão | não |
| Dado sai do país ou do controle do projeto | não | sim | sim | depende da hospedagem |
| Afetado por bloqueador de anúncio | pouco (mesmo domínio) | muito | muito | médio |
| Custo | o do banco | grátis com limites | por volume | por volume ou hospedagem |
| Painel pronto | não: o projeto constrói | sim | sim | sim |
| Funil, coorte, gravação de sessão | o projeto constrói o que precisar | sim | sim | básico |

Quando faz sentido outra opção: muitos eventos por segundo (o banco transacional não é o lugar), necessidade de gravação de sessão ou de testes A/B prontos, ou um time que vai explorar dados sem escrever SQL. Nesses casos, o ADR registra o motivo e como o dado de negócio vai se juntar ao evento.

## 6. Funil por entidade principal

- Identifique a **entidade principal** do produto, aquela em torno da qual o valor acontece: o anúncio num marketplace, o perfil ou o conteúdo num produto de conteúdo pago, o workspace num SaaS.
- Todo evento leva o id dessa entidade, para o funil ser calculado **por entidade** (qual anúncio converte, qual perfil vende) além do total.
- Mostre a **etapa de perda** à parte: o ponto em que a maioria desiste (paywall, formulário de pagamento, cadastro obrigatório). Exemplo: "paywall visto: 1.000 → compra: 40 (4%)", com as 960 desistências visíveis, e não só a conversão final.
- Se o dono da entidade (vendedor, criador) também precisa ver o funil dela, isso é uma tela a mais no plano, normalmente numa feature própria.

## 7. Plano de medição no PRD

O § 4 do PRD vira uma tabela em que toda métrica tem fonte e painel:

| Etapa | Métrica | Meta | Fonte | Painel |
| ----- | ------- | ---- | ----- | ------ |
| Aquisição | visitantes únicos/dia | 500 em 90 dias [hipótese] | evento `page_viewed` (F12) | admin: visão geral |
| Receita | conversão paywall → compra | 5% | evento `paywall_viewed` (F12) + tabela `orders` | admin: funil por entidade |
| Retenção | compradores que compram de novo em 30 dias | 20% | tabela `orders` | admin: retenção |

- **Fonte:** tabela de negócio que já existe ou é criada por uma feature do PRD, ou evento da lista fechada, com o ID da feature que o cria.
- **Painel:** a tela onde a métrica aparece e quem a vê (admin, dono da entidade).
- **Métrica sem fonte ou sem painel vira feature de medição** no próprio PRD: captura dos eventos (beacon, enum, privacidade do § 4, consolidação e expurgo) e telas do painel. Ela entra no grafo de dependências e no `progress.json` como qualquer outra feature. Direção comum: a captura (beacon, enum, consolidação) é dependência das telas do painel e das features que emitem eventos; métrica de negócio no painel depende da feature que cria a tabela.
