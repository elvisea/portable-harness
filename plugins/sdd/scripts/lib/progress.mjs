// Leitura do docs/features/progress.json: que features estão prontas para começar e se um lote pode sair junto.
// Prontidão é por dependência direta, não por onda: onda(f) = max(onda(deps)) + 1 só ordena o PRD.

// `awaiting-visual-approval`: contrato verde e prints capturados, sem ninguém para aprovar; o PR espera o OK do dono.
export const STATUSES = ["todo", "spec", "in-progress", "eval-failed", "awaiting-visual-approval", "done", "parked"];

/** Status que cada etapa pega: o spec gera de quem está `todo`; o loop implementa quem já tem spec. */
export const STAGE_STATUS = { spec: ["todo"], loop: ["spec"] };

const index = (progress) => new Map((progress?.features ?? []).map((f) => [f.id, f]));

/** Dependências diretas que ainda não estão `done` (inexistente no progress.json conta como `missing`). */
export function blockers(progress, id) {
  const byId = index(progress);
  const f = byId.get(id);
  if (!f) return [];
  return (f.dependencies ?? [])
    .map((d) => ({ id: d, status: byId.get(d)?.status ?? "missing" }))
    .filter((d) => d.status !== "done");
}

/**
 * Features da etapa (`spec` ou `loop`) com todas as dependências diretas `done`, ignorando a onda.
 * `wave` restringe a uma onda. `parked` nunca entra e só segura quem depende dela.
 */
export function readyFeatures(progress, { stage = "loop", wave } = {}) {
  const want = STAGE_STATUS[stage];
  if (!want) throw new Error(`etapa desconhecida: ${stage} (use spec ou loop)`);
  const ready = [];
  const waiting = [];
  for (const f of progress?.features ?? []) {
    if (!want.includes(f.status)) continue;
    if (wave !== undefined && f.wave !== wave) continue;
    const b = blockers(progress, f.id);
    if (b.length) waiting.push({ id: f.id, wave: f.wave ?? null, blockers: b });
    else ready.push({ id: f.id, wave: f.wave ?? null, issue: f.issue ?? null });
  }
  return { ready, waiting };
}

/** Para cada feature da lista, as outras da lista de que ela depende, direta ou indiretamente. */
export function batchConflicts(progress, ids) {
  const byId = index(progress);
  const inList = new Set(ids);
  const conflicts = [];
  for (const id of ids) {
    const seen = new Set();
    const stack = [...(byId.get(id)?.dependencies ?? [])];
    while (stack.length) {
      const d = stack.pop();
      if (seen.has(d) || d === id) continue;
      seen.add(d);
      stack.push(...(byId.get(d)?.dependencies ?? []));
    }
    const hits = [...seen].filter((d) => inList.has(d)).sort();
    if (hits.length) conflicts.push({ id, dependsOn: hits });
  }
  return conflicts;
}

/** Features com status fora de STATUSES (erro de digitação some do `ready` sem aviso). */
export function unknownStatuses(progress) {
  return (progress?.features ?? []).filter((f) => !STATUSES.includes(f.status)).map((f) => ({ id: f.id, status: f.status }));
}

/** IDs da lista que não existem no progress.json. */
export function unknownIds(progress, ids) {
  const byId = index(progress);
  return ids.filter((id) => !byId.has(id));
}
