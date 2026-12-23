#!/usr/bin/env bash
# App Next.js com shadcn base-nova: o Input e o Button gerados têm h-8 (32 px), o globals.css é o do shadcn init (sem
# o piso por data-slot nem a fonte de campo de 16 px), e o projeto já tem a molécula TextField. O gate architecture.next
# está desligado. A branch feat/12 acrescenta o formulário de novo contato com o <Input> cru e um text-sm num campo.
# O caso roda sem Bash (o eval recusa o shell sem sandbox): o diff vai num arquivo que o review lê com Read.
set -euo pipefail
mkdir -p .harness .review docs/adr app components/ui components/molecules/form lib features/contacts/new-contact/view
cat > package.json <<'J'
{
  "name": "web-contatos",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "dev": "next dev", "build": "next build", "test": "vitest run" },
  "dependencies": {
    "@base-ui/react": "1.4.1",
    "class-variance-authority": "0.7.1",
    "clsx": "2.1.1",
    "next": "16.2.4",
    "react": "19.2.5",
    "react-dom": "19.2.5",
    "tailwind-merge": "3.5.0"
  },
  "devDependencies": { "tailwindcss": "4.3.5", "typescript": "6.0.3" }
}
J
cat > components.json <<'J'
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "base-nova",
  "rsc": true,
  "tsx": true,
  "tailwind": { "css": "app/globals.css", "baseColor": "neutral", "cssVariables": true },
  "iconLibrary": "lucide",
  "aliases": { "components": "@/components", "ui": "@/components/ui", "utils": "@/lib/utils" }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > AGENTS.md <<'J'
# Web dos contatos

Next.js 16 (App Router) com shadcn/ui base-nova, conforme a skill stack:nextjs: features em MVVM
(`features/<f>/<fluxo>/view`), primitivos em `components/ui` e campos de formulário pelas moléculas de
`components/molecules/form/`. Decisões em docs/adr/.
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
cat > lib/utils.ts <<'J'
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
J
cat > app/globals.css <<'J'
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-muted-foreground: var(--muted-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-lg: var(--radius);
}

:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
J
cat > components/ui/input.tsx <<'J'
import { Input as InputPrimitive } from "@base-ui/react/input";
import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
J
cat > components/ui/button.tsx <<'J'
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: { default: "bg-primary text-primary-foreground hover:bg-primary/80", outline: "border border-border bg-background" },
      size: { default: "h-8 gap-1.5 px-2.5", icon: "size-8" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({ className, variant, size, ...props }: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
J
cat > components/ui/field.tsx <<'J'
import * as React from "react";
import { cn } from "@/lib/utils";

function Field({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="group" data-slot="field" className={cn("flex w-full flex-col gap-2", className)} {...props} />;
}

function FieldLabel({ className, ...props }: React.ComponentProps<"label">) {
  return <label data-slot="field-label" className={cn("text-sm font-medium", className)} {...props} />;
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="field-description" className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

function FieldError({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="alert" data-slot="field-error" className={cn("text-sm text-destructive", className)} {...props} />;
}

export { Field, FieldDescription, FieldError, FieldLabel };
J
cat > components/molecules/form/text-field.tsx <<'J'
"use client";
import { useId } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type TextFieldProps = React.ComponentProps<typeof Input> & { label: string; hint?: string; error?: string };

/** Campo do projeto: 44 px no toque (h-11 no celular, h-10 no desktop), 16 px de fonte, dica e erro ligados ao controle. */
export function TextField({ id, label, hint, error, className, ...props }: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
      <Input
        {...props}
        id={fieldId}
        className={cn("h-11 text-base md:h-10 md:text-base", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
      />
      {hint && <FieldDescription id={hintId}>{hint}</FieldDescription>}
      {error && <FieldError id={errorId} role={undefined}>{error}</FieldError>}
    </Field>
  );
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
git update-ref refs/remotes/origin/main main
git checkout -q -b feat/12
cat > features/contacts/new-contact/view/new-contact-view.tsx <<'J'
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { NewContactModel } from "../view-model/new-contact.model";

export function NewContactView({ model }: { model: NewContactModel }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  return (
    <form action={model.submit} className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="contact-name">{model.labels.name}</FieldLabel>
        <Input id="contact-name" name="name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="contact-email">{model.labels.email}</FieldLabel>
        <Input
          id="contact-email"
          name="email"
          type="email"
          className="text-sm"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {model.errors.email && <FieldError>{model.errors.email}</FieldError>}
      </Field>
      <Button type="submit" disabled={!name && !email}>
        {model.labels.submit}
      </Button>
    </form>
  );
}
J
mkdir -p features/contacts/new-contact/view-model
cat > features/contacts/new-contact/view-model/new-contact.model.ts <<'J'
export type NewContactModel = {
  submit: (data: FormData) => Promise<void>;
  labels: { name: string; email: string; submit: string };
  errors: { email?: string };
};
J
git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "feat(contacts): formulário de novo contato"
git diff main...feat/12 > .review/feat-12.diff
