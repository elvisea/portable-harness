// Gera o release (GitHub Actions): semantic-release em push na produção → imagem no GHCR por
// imagem declarada → deploy pelo workflow reutilizável do homelab. Tudo o que varia entre repos
// vem de .harness/config.json → release; o resto é igual em todos.
import { installCmd } from "../../plugins/flow/scripts/lib/pm.mjs";
import { RELEASE_PACKAGES, uses } from "./actions.mjs";
import { q } from "./ci.mjs";

/**
 * Normaliza `release` da config. Sem `images`, uma imagem com o nome do repo e Dockerfile na raiz.
 * Deploy só `homelab` (workflow reutilizável `deploy-homelab.yml`); o nome do serviço no homelab
 * é o da imagem com `.` → `-` (elvisea.dev → elvisea-dev), salvo `deploy.services`.
 * @param {object} cfg .harness/config.json → release
 * @param {{ repoName: string }} o
 */
export function resolveRelease(cfg = {}, { repoName }) {
  const images = (cfg.images?.length ? cfg.images : [{ name: repoName }]).map((i) => {
    if (!i.name) throw new Error("release.images[].name é obrigatório");
    const context = i.context ?? ".";
    return { name: i.name, context, dockerfile: i.dockerfile ?? `${context}/Dockerfile`, target: i.target ?? "" };
  });
  let deploy = null;
  if (cfg.deploy?.target === "homelab") {
    const services = Object.fromEntries(images.map((i) => [i.name, cfg.deploy.services?.[i.name] ?? i.name.replaceAll(".", "-")]));
    deploy = { target: "homelab", repo: cfg.deploy.repo ?? "elvisea/homelab", services, sendEnv: cfg.deploy.sendEnv ?? true };
  } else if (cfg.deploy?.target) {
    throw new Error(`release.deploy.target sem suporte: ${cfg.deploy.target} (só "homelab"; VPS fica com o release.yml próprio)`);
  }
  return { images, deploy };
}

const setupPm = {
  npm: () => [],
  pnpm: () => [`      - uses: ${uses("pnpm/action-setup")}`],
  yarn: () => ["      - run: corepack enable"],
  bun: (o) => [`      - uses: ${uses("oven-sh/setup-bun")}`, "        with:", `          bun-version-file: ${o.bunVersionFile ?? "package.json"}`],
};

/** `env:` de um passo; o Build do release usa o mesmo `ci.qualityEnv` do build do CI. */
const stepEnv = (env) => (env && Object.keys(env).length ? ["        env:", ...Object.entries(env).map(([k, v]) => `          ${k}: ${q(v)}`)] : []);

/**
 * @param {{
 *   pm: {name, version}, images: object[], deploy: object|null, production: string,
 *   build?: string|null, buildEnv?: object, workdir?: string, nodeVersionFile?: string|null, bunVersionFile?: string|null,
 * }} o
 */
export function renderRelease(o) {
  const wd = o.workdir && o.workdir !== "." ? [`        working-directory: ${o.workdir}`] : [];
  const node = o.nodeVersionFile ? `          node-version-file: ${o.nodeVersionFile}` : "          node-version: 24";
  const version = "${{ needs.release.outputs.version }}";
  const lines = [
    "# Gerado por `harness release` (agent-harness). Ajuste em .harness/config.json → release e rode",
    "# `harness release --yes` de novo; não edite à mão.",
    "#",
    `# Em push na ${o.production}:`,
    "#   1. semantic-release lê os commits (Conventional Commits), define a versão, cria a tag vX.Y.Z,",
    "#      a release no GitHub e o CHANGELOG.md (commit `chore(release)` com [skip ci]).",
    "#   2. Se saiu versão nova, publica ghcr.io/<owner>/<imagem>:X.Y.Z, uma por imagem declarada.",
    "#      Sem `latest`: quem consome fixa a versão exata.",
    ...(o.deploy
      ? [
          `#   3. Faz o deploy no homelab com essa versão (workflow reutilizável de ${o.deploy.repo}, ADR-013):`,
          "#      este repo é o dono do .env da app (os secrets dele viram o .env no host). O host sobe, espera",
          "#      healthy e commita o bump; se não ficar healthy, volta a versão anterior e o job falha.",
        ]
      : ["#   (sem deploy: release.deploy não configurado)"]),
    "#",
    "# Só o GITHUB_TOKEN do próprio workflow (sem PAT). Sempre no runner hospedado: o build da imagem",
    "# precisa de Docker. Nunca crie tag ou release à mão: a versão nasce dos commits.",
    "name: Release",
    "",
    "run-name: Release from ${{ github.ref_name }} by @${{ github.actor }}",
    "",
    "on:",
    "  push:",
    `    branches: [${o.production}]`,
    "    paths-ignore: ['**.md', '.claude/**', '.cursor/**', '.harness/**', 'AGENTS.md', 'CLAUDE.md']",
    "",
    "permissions:",
    "  contents: write",
    "  issues: write",
    "  pull-requests: write",
    "  packages: write",
    "",
    "# Releases da mesma ref em fila, sem cancelar: evita corrida na tag e deploy pela metade.",
    "concurrency:",
    "  group: release-${{ github.ref }}",
    "  cancel-in-progress: false",
    "",
    "jobs:",
    "  release:",
    "    name: Semantic Release",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 20",
    "    outputs:",
    "      published: ${{ steps.semantic.outputs.published }}",
    "      version: ${{ steps.semantic.outputs.version }}",
    "    steps:",
    `      - uses: ${uses("actions/checkout")}`,
    "        with:",
    "          fetch-depth: 0",
    ...setupPm[o.pm.name](o),
    "      # semantic-release e os plugins rodam em Node, seja qual for o gerenciador do projeto.",
    `      - uses: ${uses("actions/setup-node")}`,
    "        with:",
    node,
    "      - name: Install",
    `        run: ${installCmd(o.pm).join(" ")}`,
    ...wd,
    ...(o.build ? ["      # Sanidade antes da tag: build quebrado não vira release sem imagem. Os gates já rodaram no PR.", "      - name: Build", `        run: ${o.build}`, ...wd, ...stepEnv(o.buildEnv)] : []),
    "      - name: Semantic Release",
    "        id: semantic",
    "        env:",
    "          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "        run: |",
    "          set -o pipefail",
    "          # Crash do semantic-release (token, rede, plugin) é job vermelho, não \"sem release\".",
    "          # Pacotes baixados aqui, por major; nada entra nas devDependencies do projeto.",
    `          if ! npx -y ${RELEASE_PACKAGES.map((p) => `-p ${p}`).join(" ")} semantic-release 2>&1 | tee release.log; then`,
    "            echo \"::error::semantic-release falhou\"",
    "            exit 1",
    "          fi",
    "          VERSION=$(sed -r 's/\\x1b\\[[0-9;]*[A-Za-z]//g' release.log | grep -oP 'Published release \\K[0-9]+\\.[0-9]+\\.[0-9]+' | head -n1 || true)",
    "          if [ -n \"$VERSION\" ]; then",
    "            echo \"published=true\" >> \"$GITHUB_OUTPUT\"",
    "            echo \"version=$VERSION\" >> \"$GITHUB_OUTPUT\"",
    "            echo \"Versão publicada: $VERSION\"",
    "          else",
    "            echo \"published=false\" >> \"$GITHUB_OUTPUT\"",
    "            echo \"Nenhuma versão publicada\"",
    "          fi",
    "",
    "  image:",
    "    name: ${{ matrix.image }}",
    "    needs: release",
    "    if: needs.release.outputs.published == 'true'",
    "    runs-on: ubuntu-latest",
    "    timeout-minutes: 60",
    "    strategy:",
    "      fail-fast: true",
    "      matrix:",
    "        include:",
    ...o.images.flatMap((i) => [`          - image: ${i.name}`, `            context: ${i.context}`, `            dockerfile: ${i.dockerfile}`, `            target: '${i.target}'`]),
    "    steps:",
    `      - uses: ${uses("actions/checkout")}`,
    "        with:",
    `          ref: v${version}`,
    "          persist-credentials: false",
    `      - uses: ${uses("docker/setup-buildx-action")}`,
    `      - uses: ${uses("docker/login-action")}`,
    "        with:",
    "          registry: ghcr.io",
    "          username: ${{ github.actor }}",
    "          password: ${{ secrets.GITHUB_TOKEN }}",
    "      - id: meta",
    `        uses: ${uses("docker/metadata-action")}`,
    "        with:",
    "          images: ghcr.io/${{ github.repository_owner }}/${{ matrix.image }}",
    "          flavor: latest=false",
    `          tags: type=raw,value=${version}`,
    `      - uses: ${uses("docker/build-push-action")}`,
    "        with:",
    "          context: ${{ matrix.context }}",
    "          file: ${{ matrix.dockerfile }}",
    "          target: ${{ matrix.target }}",
    "          platforms: linux/amd64",
    "          push: true",
    "          # Sem attestation de provenance: imagem de um manifesto só, sem entradas unknown/unknown no GHCR.",
    "          provenance: false",
    "          tags: ${{ steps.meta.outputs.tags }}",
    "          labels: ${{ steps.meta.outputs.labels }}",
    "          cache-from: type=gha,scope=${{ matrix.image }}",
    "          cache-to: type=gha,mode=max,scope=${{ matrix.image }}",
  ];
  if (o.deploy) {
    const services = Object.values(o.deploy.services).map((s) => `${s}=${version}`).join(" ");
    lines.push(
      "",
      "  deploy:",
      "    name: Deploy no homelab",
      "    needs: [release, image]",
      "    if: needs.release.outputs.published == 'true'",
      `    uses: ${o.deploy.repo}/.github/workflows/deploy-homelab.yml@main`,
      "    with:",
      `      services: ${services}`,
      `      send_env: ${o.deploy.sendEnv}`,
      "    secrets: inherit",
    );
  }
  lines.push("");
  return lines.join("\n");
}

/** .releaserc.json: uma config para todos os repos. */
export function renderReleaserc({ production }) {
  const cfg = {
    branches: [production],
    plugins: [
      ["@semantic-release/commit-analyzer", { preset: "conventionalcommits" }],
      ["@semantic-release/release-notes-generator", { preset: "conventionalcommits" }],
      "@semantic-release/changelog",
      ["@semantic-release/npm", { npmPublish: false }],
      [
        "@semantic-release/git",
        {
          assets: ["package.json", "package-lock.json", "CHANGELOG.md"],
          message: "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
        },
      ],
      "@semantic-release/github",
    ],
  };
  return JSON.stringify(cfg, null, 2) + "\n";
}

export function releasePath() {
  return ".github/workflows/release.yml";
}
export function releasercPath() {
  return ".releaserc.json";
}
