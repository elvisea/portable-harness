#!/usr/bin/env bash
# Web Next.js (App Router, shadcn, next-themes com tema escuro) e PRD com a F02, uma tela de cadastro de cliente
# com formulário e lista. O PRD não fala em acessibilidade. O caso roda sem Bash (o eval recusa o shell sem
# sandbox): o contract-check não roda, e a skill para com o rascunho gravado, que os graders leem.
set -euo pipefail
mkdir -p .harness docs/features docs/adr "app/(painel)/clientes" components/ui lib tests/fixtures
cat > package.json <<'J'
{
  "name": "painel-oficina",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "dev": "next dev", "build": "next build", "test": "vitest run", "lint": "eslint ." },
  "dependencies": {
    "next": "16.1.4",
    "next-themes": "0.4.6",
    "react": "19.2.3",
    "react-dom": "19.2.3",
    "@base-ui/react": "1.1.0",
    "class-variance-authority": "0.7.1",
    "tailwindcss": "4.1.18"
  }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" }, "stack": { "frontend": "nextjs" }, "app": { "url": "http://localhost:3000" } }
J
cat > components.json <<'J'
{ "$schema": "https://ui.shadcn.com/schema.json", "style": "base-nova", "rsc": true, "tsx": true, "tailwind": { "css": "app/globals.css", "baseColor": "neutral", "cssVariables": true }, "aliases": { "components": "@/components", "ui": "@/components/ui", "utils": "@/lib/utils" } }
J
cat > AGENTS.md <<'J'
# Painel da oficina

Next.js 16 (App Router), Tailwind v4, shadcn base-nova sobre Base UI. Tema claro e escuro com `next-themes`
(classe `dark` no `<html>`). Componentes do shadcn em `components/ui/`. Fixtures de teste em `tests/fixtures/`.
Seed: `pm run seed` (usuária `bia`, atendente, e nenhum cliente).
J
cat > app/globals.css <<'J'
@import "tailwindcss";

:root { --background: oklch(1 0 0); --foreground: oklch(0.145 0 0); --primary: oklch(0.205 0 0); --border: oklch(0.922 0 0); --input: oklch(0.922 0 0); --ring: oklch(0.708 0 0); }
.dark { --background: oklch(0.145 0 0); --foreground: oklch(0.985 0 0); --primary: oklch(0.922 0 0); --border: oklch(1 0 0 / 10%); --input: oklch(1 0 0 / 15%); --ring: oklch(0.556 0 0); }
J
cat > app/layout.tsx <<'J'
import { ThemeProvider } from "next-themes";
import "./globals.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" disableTransitionOnChange>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
J
cat > components/ui/button.tsx <<'J'
import { cva } from "class-variance-authority";

export const buttonVariants = cva("inline-flex items-center justify-center rounded-md text-sm", {
  variants: { size: { default: "h-8 px-3", sm: "h-7 px-2", icon: "size-8" } },
  defaultVariants: { size: "default" },
});
J
cat > components/ui/input.tsx <<'J'
export function Input(props: React.ComponentProps<"input">) {
  return <input data-slot="input" className="h-8 rounded-md border border-input px-2.5 text-base md:text-sm" {...props} />;
}
J
cat > lib/utils.ts <<'J'
export function cn(...classes: Array<string | false | undefined>) {
  return classes.filter(Boolean).join(" ");
}
J
cat > "app/(painel)/clientes/page.tsx" <<'J'
// F02 cria a tela de cadastro e a lista de clientes aqui.
export default function ClientesPage() {
  return <main><h1>Clientes</h1></main>;
}
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
touch tests/fixtures/.gitkeep
cat > docs/PRD.md <<'J'
# PRD: Painel da oficina

## 1. Visão

Painel para a atendente da oficina cadastrar clientes e agendar serviços, usado no balcão (desktop) e no celular.

## 6. Funcionalidades

### F01. Login da atendente

**Prioridade:** 1 · **Depende de:** nenhuma

**Capacidades:** login por e-mail e senha; sessão por cookie.

**Critérios de aceite:**
- AC-F01-1: a atendente entra com e-mail e senha e chega a `/clientes`.

### F02. Cadastro de cliente

**Prioridade:** 1 · **Depende de:** F01

**Capacidades:** em `/clientes`, a atendente vê a lista de clientes e cadastra um novo pelo formulário (nome, telefone e placa do carro). O botão "Cadastrar cliente" salva e o cliente aparece no topo da lista.

**Critérios de aceite:**
- AC-F02-1: o formulário com nome, telefone e placa cadastra o cliente, e ele aparece no topo da lista com a mensagem "Cliente cadastrado".
- AC-F02-2: placa fora do formato `AAA0A00` ou `AAA-0000` mostra "Placa inválida" no campo e não salva.
- AC-F02-3: sem clientes, a lista mostra "Nenhum cliente cadastrado".

## 10. Grafo de dependências

| Feature | Depende de | Onda |
| ------- | ---------- | ---- |
| F01 | — | 1 |
| F02 | F01 | 2 |
J
cat > docs/features/progress.json <<'J'
{
  "schema_version": 1,
  "prd": "docs/PRD.md",
  "features": [
    {
      "id": "F01",
      "slug": "login-da-atendente",
      "title": "Login da atendente",
      "status": "done",
      "wave": 1,
      "dependencies": [],
      "issue": 1,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    },
    {
      "id": "F02",
      "slug": "cadastro-de-cliente",
      "title": "Cadastro de cliente",
      "status": "todo",
      "wave": 2,
      "dependencies": ["F01"],
      "issue": 2,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    }
  ]
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "docs: PRD e progresso"
