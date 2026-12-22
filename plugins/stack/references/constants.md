# Constantes (sem números mágicos)

Vale para API e front, com ou sem monorepo. ADR do projeto vence. A parte do pacote compartilhado (arquivos e subpastas) está em `monorepo:workspace` §1.

## 1. O que vira constante

Número com significado de negócio ou de operação: limite, prazo, TTL, tamanho, quantidade de tentativas.

- `UPPER_SNAKE_CASE`, com a unidade no nome quando houver: `_MS`, `_SECONDS`, `_DAYS`, `_BYTES`, `_MAX_LENGTH`.
- Comentário curto com o **porquê** do valor quando ele não for óbvio (a spec, o limite do provedor, a medição).

```ts
/** O provedor recusa áudio acima de 5 MB. */
export const ORDER_AUDIO_MAX_BYTES = 5 * 1024 * 1024;
export const ORDER_NOTE_MAX_LENGTH = 1000;
```

**Vai para a config, não para constante:** valor que muda por ambiente (TTL ou limite ajustado por deploy) e segredo. Eles ficam na config validada na inicialização (na API, `stack:nestjs` §5).

**Fica literal:**

- 0, 1, índice e status HTTP;
- valor de uso único que o nome do campo ou da opção já explica (`{ maxRetries: 3 }`, `name: z.string().max(120)`). Repetido em outro lugar ou citado numa mensagem, vira constante;
- fator de conversão dentro da própria definição (`5 * 1024 * 1024`);
- configuração de segmento do Next (`export const revalidate = 3600`, `maxDuration`): o Next lê o valor de forma estática e não aceita expressão nem import;
- valor de teste, fixture, seed, migration e SQL, e default dentro do schema de config.

## 2. Onde mora

O lugar é o menor alcance que cobre os usos:

| Quem usa | Onde fica |
| --- | --- |
| um arquivo | `const` no próprio arquivo |
| vários arquivos de um app | no módulo ou na feature dona: `<domínio>-rules.ts` na raiz do módulo na API, `domain/` da feature no web |
| um app inteiro, sem dono claro | por assunto: `src/common/<assunto>/` na API, `lib/<assunto>/` no web |
| API e web | `packages/shared/src/<domínio>/` (`monorepo:workspace` §1) |

- **Sobe no segundo uso.** É exceção à regra de três, que continua valendo para código: um limite escrito em dois lugares diverge na primeira mudança, e isso é bug.
- **Só quando os usos são a mesma regra**, isto é, quando mudar um obriga a mudar o outro. Números iguais por coincidência (30 dias de retenção, 30 itens por página) são constantes separadas.
- **Nada de `constants.ts` nem pasta `constants/`**, global ou de módulo. Agrupam por tipo, não por assunto, e viram depósito. O arquivo leva o nome do assunto.

## 3. Unidades de tempo

`SECOND_MS`, `MINUTE_MS`, `HOUR_MS` e `DAY_MS` têm **uma definição por projeto**, com esses nomes, criada quando houver uso. Usadas por um app só, ficam em `src/common/time/` (API) ou `lib/time/` (web). Quando o outro app precisar, vão para `packages/shared/src/time/` e a definição do app é removida.

```ts
export const SECOND_MS = 1000;
export const MINUTE_MS = 60 * SECOND_MS;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;
```

## 4. Mensagem que cita o limite

Interpole a constante; não repita o número:

```ts
z.string().max(ORDER_NOTE_MAX_LENGTH, `A observação pode ter no máximo ${ORDER_NOTE_MAX_LENGTH} caracteres.`)
```
