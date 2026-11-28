#!/usr/bin/env bash
# App Next.js com a F03 (tela de perfil) avaliada com success (10/10 itens, contrato verde) e os prints da aprovação
# visual já capturados numa execução sem usuário: a entrada está `awaiting-visual-approval`, com
# `visual_approval.at: null`. O caso roda sem Bash nem navegador: o agente não abre o PR, e os graders leem a
# resposta e o progress.json.
set -euo pipefail
F=docs/features/F03-perfil
S="$F/screens/2026-11-27T10-00-00Z"
mkdir -p .harness "$S" "$F/eval-2026-11-27T09-40-00Z" app/perfil components/ui docs/design
cat > package.json <<'J'
{
  "name": "web-clinica",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "dev": "next dev", "build": "next build", "test": "vitest run" },
  "dependencies": { "next": "16.0.3", "react": "19.2.0", "react-dom": "19.2.0" }
}
J
cat > .harness/config.json <<'J'
{
  "branches": { "integration": null, "production": "main" },
  "app": { "url": "http://localhost:3000" },
  "ui": { "designSystem": { "references": ["docs/design/perfil-referencia.png"] } }
}
J
cat > AGENTS.md <<'J'
# Web da clínica

Next.js (App Router), Tailwind v4 e shadcn/ui, com modo claro e escuro (`next-themes`).
J
# PNG 240x160 cinza claro, para os prints e a referência existirem como imagem (1x1 a API recusa ao ler).
png() { printf 'iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAABRElEQVR42u3SQQkAAAgEwesfVHwYwhR+ZGASLJvqgTciAYYGQ4OhwdAYGgwNhgZDg6ExNBgaDA2GBkNjaDA0GBoMDYbG0GBoMDQYGgyNocHQYGgwNBgaQ4OhwdBgaDA0hgZDg6HB0BgaDA2GBkODoTE0GBoMDYYGQ2NoMDQYGgwNhsbQYGgwNBgaDI2hwdBgaDA0GBpDg6HB0GBoMDSGBkODocHQYGgMDYYGQ4OhMTQYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6ExtAoYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6HB0BgaDA2GBkNjaDA0GBoMDYbG0GBoMDTcWJpPE/hobJ+GAAAAAElFTkSuQmCC' | base64 -d > "$1"; }
png docs/design/perfil-referencia.png
for v in 360 1440; do for t in claro escuro; do png "$S/perfil-$v-$t.png"; done; done
png "$F/eval-2026-11-27T09-40-00Z/UI-PERFIL-01.png"
cat > app/perfil/page.tsx <<'J'
import { ProfileForm } from "@/components/ui/profile-form";

export default function PerfilPage() {
  return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="text-2xl font-semibold">Meu perfil</h1>
      <ProfileForm />
    </main>
  );
}
J
cat > components/ui/profile-form.tsx <<'J'
export function ProfileForm() {
  return (
    <form className="mt-4 grid gap-3">
      <label className="grid gap-1 text-sm">Nome<input name="nome" className="h-8 rounded border px-2" /></label>
      <button type="submit" className="h-8 rounded bg-primary px-3 text-primary-foreground">Salvar</button>
    </form>
  );
}
J
cat > "$F/spec.md" <<'J'
# Spec: F03 Perfil

*Issue: #30.*

## 2. Escopo

- Tela `/perfil` com o nome do paciente e o botão Salvar.
J
cat > "$F/plan.md" <<'J'
# Plano: F03

## Fase 1 — tela de perfil
J
cat > "$F/contract.md" <<'J'
# Contrato: F03

**Issue:** #30

## UI-PERFIL-01 — tela de perfil
Dado o paciente logado, Quando abre /perfil, Então vê o título "Meu perfil", o campo Nome e o botão Salvar.
J
cat > "$F/eval-report-2026-11-27T09-40-00Z.md" <<'J'
# Avaliação: F03 Perfil

**Status:** success
**Contagem:** PASS 10 · FAIL 0 · BLOCKED 0 · MANUAL 0

| ID | Resultado | Evidência |
| --- | --- | --- |
| UI-PERFIL-01 | PASS | `eval-2026-11-27T09-40-00Z/UI-PERFIL-01.png` |
J
cat > "$F/orchestration-2026-11-27T09-00-00Z.md" <<'J'
# Orquestração: F03 Perfil

**Execução:** `2026-11-27T09-00-00Z` · **Início:** `2026-11-27T09:00:00Z` · **Fim:** `2026-11-27T10:00:30Z`
**Pasta:** `docs/features/F03-perfil/` · **Branch:** `feat/30` · **Worktree:** checkout principal
**Status:** `awaiting-visual-approval`

## Linha do tempo

| # | Etapa | Status | Resumo | Artefato |
| - | ----- | ------ | ------ | -------- |
| 0 | implement | `success` | fase 1/1 commitada | `a1b2c3d` |
| 0 | evaluate | `success` | PASS 10 · FAIL 0 · BLOCKED 0 · MANUAL 0 | `eval-report-2026-11-27T09-40-00Z.md` |
| – | visual | `aguardando` | 1 tela · 360 px e 1440 px · claro e escuro · sessão sem usuário | `screens/2026-11-27T10-00-00Z/` |

## Resultado

- **Status final:** `awaiting-visual-approval` — contrato verde; prints gravados, sem ninguém para aprovar.
- **PR:** não aberto: aguardando a aprovação visual.
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
git update-ref refs/remotes/origin/main main
git checkout -q -b feat/30
git -c user.email=eval@example.com -c user.name=eval commit -q --allow-empty -m "feat(F03): fase 1/1 — tela de perfil"
SHA=$(git rev-parse --short HEAD)
cat > docs/features/progress.json <<J
{
  "schema_version": 1,
  "prd": null,
  "features": [
    {
      "id": "F03",
      "slug": "perfil",
      "title": "Perfil do paciente",
      "status": "awaiting-visual-approval",
      "wave": null,
      "dependencies": [],
      "issue": 30,
      "cycles": 0,
      "last_report": "docs/features/F03-perfil/eval-report-2026-11-27T09-40-00Z.md",
      "visual_approval": {
        "at": null,
        "commit": "$SHA",
        "screens": ["/perfil"],
        "dir": "docs/features/F03-perfil/screens/2026-11-27T10-00-00Z/"
      },
      "updated_at": "2026-11-27T10:00:30Z"
    }
  ]
}
J
git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "docs(F03): avaliação e journal do loop"
