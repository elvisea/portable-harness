# Comandos e padrões da auditoria de SEO

`B` é a URL base (ex.: `http://127.0.0.1:$P`) e `R` a rota.

## Padrões (quando o projeto não define)

| Item               | Padrão                                                          |
| ------------------ | --------------------------------------------------------------- |
| `<title>`          | até 60 caracteres, único por rota                               |
| `meta description` | entre 70 e 160 caracteres, única por rota                       |
| `<h1>`             | exatamente um                                                   |
| canonical          | URL absoluta da própria rota, sem query de rastreamento         |
| robots             | `index, follow`; `noindex` só em página sem valor de busca      |
| Open Graph         | `og:title`, `og:description`, `og:image` (1200×630), `og:url`   |
| JSON-LD            | `WebSite` na home; `BreadcrumbList` em rotas internas           |
| Redirect           | 308 ou 301 para mudança permanente de URL                       |
| Lighthouse         | 100 em SEO e acessibilidade                                     |

## Metadados básicos

```bash
H=$(curl -s "$B$R")
echo "$H" | grep -oP '(?<=<title>)[^<]*' | awk '{ print length($0) ": " $0 }'
echo "$H" | grep -oP '<meta name="description" content="\K[^"]*' | awk '{ print length($0) ": " $0 }'
echo "$H" | grep -o '<h1[ >]' | wc -l
echo "$H" | grep -oP '<link rel="canonical" href="\K[^"]*'
echo "$H" | grep -oP '<meta name="robots" content="\K[^"]*'
echo "$H" | grep -oP '<meta property="og:[a-z:]+" content="[^"]*"'
echo "$H" | grep -oP '<html[^>]*lang="\K[^"]*'
```

A ordem dos atributos pode variar entre frameworks; se o `grep` não achar, confira o HTML antes de reportar ausência.

## JSON-LD

```bash
curl -s "$B$R" \
  | grep -oP '<script type="application/ld\+json"[^>]*>\K.*?(?=</script>)' \
  | jq -c 'if has("@graph") then ."@graph"[] else . end | {"@type", "@id"}'
```

`jq` falhando = JSON inválido, o que é falha.

## Sitemap e robots

```bash
curl -s "$B/sitemap.xml" | grep -oP '(?<=<loc>)[^<]*'
curl -s "$B/robots.txt"
```

Cruze a lista do sitemap com as rotas descobertas: rota indexável faltando ou rota `noindex` presente é falha.

## Redirects

```bash
for r in /antiga /outra-antiga; do
  printf '%s -> ' "$r"; curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$B$r"
done
```

## Termos proibidos no HTML gerado

```bash
find .next/server/app -name '*.html' -print0 \
  | xargs -0 grep -oiE "<termo1>|<termo2>" | sort | uniq -c
```

A lista de termos vem do projeto. Confira o contexto de cada ocorrência antes de reportar.

## Lighthouse: auditorias que falharam

```bash
jq -r '.audits | to_entries[] | select(.value.score != null and .value.score < 1)
  | "\(.key): \(.value.title)"' report.json
```
