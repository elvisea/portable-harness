---
name: perf
description: Auditoria de performance de uma página com chrome-devtools-mcp — performance trace com Core Web Vitals (LCP, CLS, INP/TBT), insights (LCP breakdown, render-blocking, layout shift, long tasks, third parties), requisições mais pesadas, bundle de cliente e recomendações para Next.js, em mobile e desktop. Use quando pedirem para "auditar performance", "medir LCP/Core Web Vitals", "rodar lighthouse de performance" ou "ver por que a página está lenta". NÃO use para erros de console (use qa:errors), SEO e acessibilidade (use qa:seo) nem para regressão visual (use qa:smoke).
argument-hint: "<rota ou URL> [--mobile | --desktop] [--base <url>] [--remote]"
---

# Auditoria de performance

Mede, não estima. **Não altera código.** Ferramentas: MCP `chrome-devtools` (`mcp__chrome-devtools__*`).

## Alvo

- **Sempre o build de produção** local, numa porta livre, como em [../smoke/references/target.md](../smoke/references/target.md) § 2. O dev server não é representativo: diga isso se o usuário insistir em medir o dev.
- **`--remote`** ou URL absoluta: mede o ambiente dado (staging ou produção). É legítimo e dá números realistas, mas só leitura.
- **Rota:** a de `$ARGUMENTS`. Sem rota, pergunte; como sugestão, `/` e as rotas tocadas pelo diff.
- **Cenário:** por padrão, mobile **e** desktop. Os limites valem principalmente no mobile.
- Rota autenticada exige sessão no Chrome do MCP; sem ela você mede a tela de login.

## Passos

1. `new_page` na URL e `emulate` do cenário:
   - **mobile:** `viewport` `400x860x2,mobile,touch`, `cpuThrottlingRate` 4, `networkConditions` `Fast 4G`;
   - **desktop:** `1280x900x1`, sem limitação.
2. **Trace:** `performance_start_trace` com `reload: true` (carga fria) e depois `performance_stop_trace`. Para cada insight relevante (LCP breakdown, render-blocking, layout shift, long tasks, third parties, document latency), `performance_analyze_insight`.
3. **Interação (INP):** se a página tem interação principal (menu, filtro, formulário), grave um segundo trace sem reload, faça a interação com `click`/`fill` e analise as long tasks.
4. **Rede:** `list_network_requests` e ordene por tamanho e duração. Destaque fontes, imagens (formato, dimensão vs. exibida), JS de cliente, CSS e chamadas de API lentas (com `get_network_request` para ver cache e compressão).
5. **Bundle de cliente:** liste os componentes com `"use client"` que a rota carrega e o que importam (Grep). Suspeitos comuns: ícones importados em bloco, bibliotecas de markdown, highlight, gráficos e datas no cliente, provider global marcado como cliente sem necessidade.
6. **Opcional:** `lighthouse_audit` para cruzar o score. A fonte de verdade das métricas é o trace.
7. Feche a aba e encerre o servidor que você subiu.

## Relatório

**Veredito por cenário**, com o valor medido e o limite:

| Métrica | Bom       | Ruim      |
| ------- | --------- | --------- |
| LCP     | ≤ 2,5 s   | > 4 s     |
| CLS     | ≤ 0,1     | > 0,25    |
| INP     | ≤ 200 ms  | > 500 ms  |
| TBT     | ≤ 200 ms  | > 600 ms  |

Entre os dois limites, "precisa melhorar".

Depois:

- **Principais gargalos** (3 a 5), por impacto, cada um com a evidência (insight, requisição, arquivo) e a causa.
- **Recomendações** acionáveis no contexto do projeto. Para Next.js, confira a doc da versão instalada (skill `stack:nextjs`):
  - `next/image` com `sizes` e `priority` só no elemento LCP;
  - fontes via `next/font` com `display` adequado;
  - menos `"use client"`; empurre o limite do cliente para as folhas;
  - `dynamic()` para o que não aparece acima da dobra;
  - cache e revalidação de dados no servidor em vez de fetch no cliente;
  - CSS e JS não usados.

Só números do que foi medido. Não prometa ganho que não mediu.

## Notas

- Repita a medição se o resultado variar muito entre execuções; informe a mediana.
- Em app estático (prerender), LCP alto costuma ser imagem do hero ou fonte bloqueante, não servidor.
- Para comparar antes e depois, rode no mesmo cenário e na mesma máquina, e mostre as duas medidas.
