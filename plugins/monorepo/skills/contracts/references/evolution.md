# Evoluir um contrato

No monorepo, o compilador garante que **o código** dos dois lados concorda. O que ele não garante é a **produção**: API e front são imagens separadas, publicadas por workflows separados. Durante um deploy, e em qualquer rollback de um lado só, a API nova conversa com o front antigo (e vice-versa).

## Mudanças por risco

| Mudança | Request (front → API) | Response (API → front) |
| --- | --- | --- |
| Campo opcional novo | seguro | seguro (o front antigo descarta, porque a resposta é `z.object`) |
| Campo obrigatório novo | **quebra** o front antigo (400) | seguro para o front antigo |
| Remover campo | seguro se a API ignorar; **quebra** se o body for `z.strictObject` e o front antigo ainda mandar | **quebra** o front antigo que lê o campo |
| Renomear campo | **quebra** | **quebra** |
| Restringir (`max` menor, enum com menos valores) | **quebra** entrada que antes passava | seguro |
| Afrouxar (`max` maior, enum com mais valores) | seguro | **quebra** o front antigo se ele valida o enum na resposta |
| Mudar tipo (`number` → `string`) | **quebra** | **quebra** |

## Mudança que quebra, em etapas

1. **Expandir:** o contrato aceita o antigo e o novo (campo novo opcional; enum com os dois valores; o antigo marcado `/** @deprecated */`). A API lida com os dois.
2. **Publicar a API.**
3. **Migrar o front** para o formato novo e publicar.
4. **Contrair:** remover o antigo do contrato e da API, num PR separado, depois que o front novo estiver em produção.

Cada etapa é um PR; o PR da etapa 1 descreve o plano inteiro. Para mudança pequena, publicar API e front juntos é aceitável, mas diga no PR que há uma janela de incompatibilidade.

## Banco e contrato

Coluna nova no banco não é campo novo no contrato automaticamente: o `select` e o mapper (`stack:nestjs`) decidem o que sai. Migration destrutiva segue as etapas do `stack:nestjs` → `references/prisma.md`, alinhadas com as etapas acima.

## Revisão

No review de PR que toca o pacote de contratos, confira:

- a mudança está na tabela acima como segura, ou o PR traz o plano de etapas;
- os dois apps foram ajustados no mesmo PR (o `gates` na raiz garante que compilam);
- mensagens de validação novas no idioma da interface;
- spec do schema cobre o limite novo.
