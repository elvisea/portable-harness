# Gitleaks: varredura e triagem

## Rodar e listar

Na **pasta principal** (`$MAIN`), numa chamada só do Bash (cada chamada é um shell novo e o `$R` se perderia), com o relatório em JSON e os segredos mascarados. O container só entra quando não há binário local: com `||`, um achado dispararia o container à toa.

```bash
cd "$MAIN"
R="${TMPDIR:-/tmp}/gitleaks-$(date -u +%Y%m%dT%H%M%SZ).json"
if command -v gitleaks >/dev/null; then
  gitleaks detect --source . --no-banner --redact --report-format json --report-path "$R"
else
  docker run --rm -v "$PWD:/repo" -v "$(dirname "$R"):/out" zricethezav/gitleaks:v8.30.1 \
    detect --source /repo --no-banner --redact --report-format json --report-path "/out/$(basename "$R")"
fi
echo "exit=$? relatório=$R"
[ -s "$R" ] && node -e 'for (const f of require(process.argv[1])) console.log([f.RuleID, `${f.File}:${f.StartLine}`, f.Commit.slice(0, 8), f.Date.slice(0, 10), f.Fingerprint].join("  "))' "$R"
```

Exit `0`: nenhum achado. Exit `1`: **há achados**, que é o caso de fazer a triagem abaixo, não erro de execução. Outro código: falha do gitleaks ou do Docker (reporte o log).

A imagem é fixa (`v8.30.1`), como o resto do harness. Para subir de versão, confira a release no GitHub do gitleaks e troque a tag aqui. A partir do 8.19, `detect` está depreciado em favor de `gitleaks git`; ainda funciona no 8.30, e a troca vem junto com a próxima subida.

O relatório fica fora do repo e nunca é commitado. Mesmo com `--redact`, não cole o campo `Secret` nem o `Match` no chat ou no PR.

Para cada achado, leia o trecho no commit (`git show <commit>:<arquivo>`, só as linhas em volta de `StartLine`) e classifique.

## Triagem

| Achado | Classificação | O que fazer |
|---|---|---|
| Exemplo de documentação (Swagger, README, `.env.example`), fixture de teste, boilerplate de framework (ex.: badge do CircleCI no README do NestJS) | falso positivo | `Fingerprint` no `.gitleaksignore` (um por linha, com um comentário do motivo acima). Quando der, troque o exemplo por algo que não pareça segredo (`'senha-atual'` em vez de `'SenhaAtualForte12'`) |
| Qualquer outro caso: token, chave, senha ou URL com credencial de um serviço real, mesmo antiga ou "de teste" | **vazamento** | FALHA. A credencial precisa ser **rotacionada** no serviço. Reescrever o histórico só com decisão humana |

Em dúvida, é vazamento. O `.gitleaksignore` entra num PR próprio para a integração, nunca direto na branch da release.

## No relatório

- Nenhum achado: `OK`.
- Todos falsos positivos: `OK com ressalva — N achados, todos falsos positivos (regra, arquivo:linha)`, com o PR do `.gitleaksignore`. Não trava o OK da release.
- Algum vazamento: `FALHA`, com regra, arquivo:linha e commit, sem o valor.
