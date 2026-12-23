// Actions do GitHub e pacotes que os workflows gerados (`harness ci`, `harness release`) usam,
// pinados num lugar só. Actions por SHA (supply chain): bump aqui e regenere nos repos. O
// Dependabot de cada repo também bumpa os pins do arquivo gerado; `keepNewerPins` garante que
// regenerar nunca volta um pin para versão menor que a do arquivo atual.

/** nome → [sha, versão]. Verificar com `gh api repos/<nome>/commits/<versão> --jq .sha`. */
export const ACTIONS = {
  "actions/checkout": ["3d3c42e5aac5ba805825da76410c181273ba90b1", "v7.0.1"],
  "actions/setup-node": ["949feb2413d6458794dcd2491c4babbbce0c15c1", "v7.1.0"],
  // Nunca pela tag: `pnpm/action-setup@v6` instala o bootstrap `@pnpm/exe`, que pede `libatomic.so.1`
  // e quebra no runner self-hosted (imagem actions-runner). Pelo SHA da v6.1.0 funciona.
  "pnpm/action-setup": ["ea17c68df8912ef543352723c149a84f56e3d413", "v6.1.0"],
  "oven-sh/setup-bun": ["0c5077e51419868618aeaa5fe8019c62421857d6", "v2.2.0"],
  "aquasecurity/trivy-action": ["ed142fd0673e97e23eac54620cfb913e5ce36c25", "v0.36.0"],
  "docker/setup-buildx-action": ["f87e5991a6d7451dcb8d9637bfbc97413f497069", "v4.4.1"],
  "docker/login-action": ["dbcb813823bdd20940b903addbd779551569679f", "v4.6.0"],
  "docker/metadata-action": ["dc802804100637a589fabce1cb79ff13a1411302", "v6.2.0"],
  "docker/build-push-action": ["c3c9e263c25d99ce0380d002d59b67737d91b0dc", "v7.4.0"],
  "actions/create-github-app-token": ["f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc", "v3.4.0"],
};

/** `uses:` pinado: `owner/repo@<sha> # vX.Y.Z`. */
export function uses(name) {
  const pin = ACTIONS[name];
  if (!pin) throw new Error(`action sem pin na tabela: ${name}`);
  return `${name}@${pin[0]} # ${pin[1]}`;
}

/**
 * semantic-release e plugins que o job de release baixa (`npx -p`), por major. Não entram nas
 * devDependencies do projeto (arrastam o `npm` e deps vulneráveis para a árvore do CI).
 * `conventional-changelog-conventionalcommits` é o preset do commit-analyzer.
 */
export const RELEASE_PACKAGES = [
  "semantic-release@25",
  "@semantic-release/changelog@7",
  "@semantic-release/git@11",
  "conventional-changelog-conventionalcommits@9",
];

/**
 * Ferramentas do CI de repo de infraestrutura (`harness ci` sem package.json), pinadas. Python num venv
 * (funciona no hospedado e no self-hosted com python3-venv); gitleaks pela imagem oficial.
 */
export const INFRA_TOOLS = {
  pip: ["ansible-core==2.22.0", "ansible-lint==26.11.0", "actionlint-py==1.7.12.25", "shellcheck-py==0.11.0.1"],
  gitleaksImage: "zricethezav/gitleaks:v8.30.1",
};

const PIN_RE = /uses: ([\w.-]+\/[\w.-]+)@([0-9a-f]{40}) # v?(\d+)\.(\d+)\.(\d+)/g;

/**
 * Mantém no conteúdo gerado os pins do arquivo atual que forem mais novos (Dependabot já bumpou).
 * Compara pela versão do comentário; sem comentário ou sem SHA, o pin atual é ignorado.
 */
export function keepNewerPins(existing, rendered) {
  if (!existing) return rendered;
  const cur = new Map();
  for (const m of existing.matchAll(PIN_RE)) cur.set(m[1], { sha: m[2], ver: m.slice(3, 6).map(Number) });
  const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  return rendered.replace(PIN_RE, (full, name, _sha, ...v) => {
    const c = cur.get(name);
    if (!c || cmp(c.ver, v.slice(0, 3).map(Number)) <= 0) return full;
    return `uses: ${name}@${c.sha} # v${c.ver.join(".")}`;
  });
}
