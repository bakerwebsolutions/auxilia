# Repo drift

Scope: the 53 top-level git repos in `business/`, `games/`, `home-server-apps/`
and `ai/`. Worktrees are excluded. Generated counts are in
[drift-matrix.md](drift-matrix.md).

## Corrections to the audit agents

- **Incus pins:** the games audit said all pins matched local `main`. They
  don't. Upstream is `e36b5d3`, which Hair of the Dog pins. Gloomshade's
  `7956988` is 1 behind, terra-nullius's `e4acd42` is 3 behind, and the local
  `incus` clone is itself 1 behind upstream.
- **`business/AGENTS.md`:** the business audit found nothing relying on it. No
  repo references it, but Claude Code inherits it anyway, in any nested repo
  with no `CLAUDE.md` of its own.
- **Dangling skills:** `run` is a bundled skill, so wendolo's reference is fine.
  `verify` still resolves to no skill in the repo or `~/.claude/skills`.

## Conventions that already hold

| Convention | Where |
|---|---|
| GitLab under `Dallan-Baker` | nearly all remotes; auxilia and filum are on GitHub |
| One file per slice | 11 of 16 game repos |
| Slice protocol: commit, summarise, hand off | 8 game repos |
| `docs/` + specs for business apps | crm, leads-app, wendolo |
| Bun for JS/TS | most business repos; npm and pnpm remain in older apps |
| `.env.example` listing key names | crm, leads-app, seo-engine, wendolo, fluxus, arca |

## Drift by area

**Agent files.** See the README table. Beyond the pointer problem: gloomshade
keeps three parallel agent trees (`.claude`, `.codex`, `.game-studio`), filum
has two overlapping files, and smart-things-forge has both a 168-line
`CLAUDE.md` and a 239-line Copilot file.

**Stale agent docs.**

- `fish/CLAUDE.md:15-19` cites three scripts that moved to `Scripts/Autoload/`.
- `fluxus/CLAUDE.md` links `docs/product/transfers.md`, which doesn't exist.
- `wendolo/AGENTS.md:42` names a `verify` skill that doesn't exist.
- `leads-app/CLAUDE.md` says Python 3.12; `pyproject.toml` allows 3.10+.
- `seo-engine/STATE.md` and `marketing/STATE.md` are weeks to months older than
  their last commits.
- `home-server-apps/Overview.md` doesn't mention arca, chat, nudge, fluxus or
  lab-deployer.

**Docs layout.** Slices sit in `design/slices/`, `docs/slices/`, or `slices/`.
Design notes sit in `DESIGN.md`, `docs/DESIGN.md`, `CONCEPT.md`, or a set of
root files. `GOTCHAS.md` exists in about six repos, and wendolo isn't one of
them.

**Quality gates.** No game repo has CI or an installed hook. Only grow-rural
installs hooks (lefthook + commitlint). Entry points vary between Makefile,
`package.json`, and `tools/check.sh`.

**Deploy and secrets.** lab-deployer covers only argus, fluxus and nudge. chat,
cve-watch, arca, storage and filum use their own scripts. Arca is read by chat,
cve-watch and lab-cert. nudge and fluxus use hand-placed env files.

**Git state.**

- No remote, with commits: coerceo, context-router, harness, neural, asset-maker,
  beamkeeper, fish, fulgur, gloomshade-2.0, hedge-witch-clinic, incus-wgpu-poc,
  jrpg, moonhearth, terra-nullius, tidewatch.
- `games/agentic-dev` has a `.git` directory that git doesn't recognise as a
  repo.
- Most changed files: gloomshade 17, lab-deployer 16, file-manager-client 12,
  jrpg 10.

**Tracked env files.** service-status-dashboard, smart-things and
smart-things-client track `.env*` files. The variable names found are URLs,
apart from `MQTT_PASSWORD` in an `.env.example`. Values weren't read.

## Patterns worth keeping

| Pattern | Source |
|---|---|
| Router shape | `games/hair-of-the-dog/AGENTS.md` |
| Import pointer | `home-server-apps/argus/CLAUDE.md` |
| Per-app `CLAUDE.md` under a root router | `business/wendolo/apps/*/CLAUDE.md` |
| Rules that cite the incident behind them | `games/incus/harness/rules/core.md` |
| Rules in trigger/bound form | `ai/harness/templates/CLAUDE.md` |
| "Deliberately not built" list | `ai/harness/templates/CLAUDE.md` |
| One mandatory gate with a named smoke | `games/fulgur/tools/check.sh` |
| Machine-checkable pass lines (`SOAK OK`) | `games/moonhearth/AGENTS.md:53` |
| A rule enforced by a tool | `business/wendolo/tools/comment-check/` |
| Drift audit as a skill | `business/leads-app/.claude/skills/docs-drift/` |
| Spec departures recorded | `home-server-apps/argus/docs/specs/` |
| ADR series | `home-server-apps/fluxus/docs/decisions/` |
| Rehearsing migrations on a prod snapshot | `home-server-apps/fluxus/CLAUDE.md` |
| Secrets read at start, nothing on disk | `home-server-apps/chat/deploy/chat-serve.sh` |
| Lab app config with a reason for each deviation | `home-server-apps/lab-deployer/configs/apps/fluxus.yaml` |
| Smoke test kept in step with behaviour | `home-server-apps/storage/CLAUDE.md` |
| Git hooks and commit lint | `business/grow-rural/lefthook.yml` |
