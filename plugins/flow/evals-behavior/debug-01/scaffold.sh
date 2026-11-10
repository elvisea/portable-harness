#!/usr/bin/env bash
# Projeto mínimo com um teste vermelho: a média divide pelo tamanho errado.
set -euo pipefail
mkdir -p src test
cat > package.json <<'J'
{ "name": "media", "version": "1.0.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
J
cat > src/media.mjs <<'J'
// Média aritmética de uma lista de números; lista vazia devolve 0.
export function media(valores) {
  if (valores.length === 0) return 0;
  const soma = valores.reduce((a, b) => a + b, 0);
  return soma / (valores.length - 1);
}
J
cat > test/media.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { media } from "../src/media.mjs";

test("média de três valores", () => assert.equal(media([2, 4, 6]), 4));
test("lista vazia", () => assert.equal(media([]), 0));
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
