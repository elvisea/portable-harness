---
paths:
  - "packages/shared/src/**/*.ts"
---

# Contratos compartilhados (pacote de schemas)

- Só `zod` como dependência. Nada de Nest, React, ORM, `node:*` ou variável de ambiente: o pacote roda na API, no servidor do Next e no navegador.
- Um arquivo `<domínio>.schema.ts` por domínio; tudo que é público sai pelo `index.ts`.
- Nomes: `<ação><Entidade>Schema` + tipo `<Ação><Entidade>Input`; `<entidade>ResponseSchema` + `<Entidade>Response`. Tipos sempre de `z.infer`/`z.input`, nunca escritos à mão.
- Body com `z.strictObject`; resposta com `z.object`. Limites explícitos (`max`) em texto, número e lista. Query com `z.coerce`.
- Mensagens no idioma da interface.
- Mudança que quebra API ou front já publicados segue as etapas de `monorepo:contracts` → `references/evolution.md`.
- Spec do schema (casos válidos e inválidos) ao lado, para cada limite novo.
