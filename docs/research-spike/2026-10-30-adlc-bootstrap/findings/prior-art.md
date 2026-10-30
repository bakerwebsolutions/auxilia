# Your earlier attempts

None of these is an "agent kit" by name, and a filename search of Auxilia found
none. The closest match to what you remembered is `ai/harness/templates`.

| Effort | What it is | Keep | Change |
|---|---|---|---|
| `games/incus/harness` + `bootstrap` skill | Shared game rules, templates, and a detect-then-act setup skill | Detection table, survey-before-writing for existing repos, incident-cited rules | Fix the pointer. Update the `AGENTS.md` template, which has no routing table or boundaries and assumes C# |
| `ai/harness` | Machine setup, supply-chain hook, project templates | Hook, audit script, trigger/bound rules, `settings.project.json`, "Deliberately not built" | Reverse `templates/AGENTS.md`, which makes `CLAUDE.md` the source of truth, and the README's advice to `ln -s CLAUDE.md AGENTS.md`. Add a remote |
| `ai/context-router` | `INDEX.md` router, `loadctx`, and a linter | The link linter idea: it belongs in `/adlc` detection | Don't standardise on a separate `INDEX.md` in every repo. The `AGENTS.md` table does that job, and a second router is a second thing to drift. Keep `INDEX.md` for doc-heavy repos such as seo-engine |
| `games/game-dev-agents/game-studio` | 10-persona studio and memory schema | The schema's rule and its evidence: copied facts go stale, so reference sources | Don't carry the personas into `/adlc`. Its own notes record persona memory missing the biggest decision in a project |
| `ai/auxilia` | Plugin marketplace for Claude and Codex | The home for `/adlc`; `orchestrate` and `research-spike` become steps it calls | Add its own `AGENTS.md`. Clean up branches first |

## Where each thing should live

| Concern | Home |
|---|---|
| `/adlc`, detection script, templates, profiles | `auxilia/plugins/adlc` |
| Rules for every Godot game | `incus/harness/rules/core.md` |
| Godot project creation | Incus `bootstrap`, called by the godot-incus profile |
| Rules for you, across all repos | `ai/harness/claude/CLAUDE.md` |
| Security hooks and permissions | `ai/harness` |
| Lab deploy | `lab-deployer`, called by the lab-app profile |

Two versions of `bootstrap` won't be needed: `~/.claude/skills/bootstrap` is
already a symlink into Incus.
