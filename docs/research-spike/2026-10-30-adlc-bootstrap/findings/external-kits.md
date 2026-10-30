# External kits

Sources are in [../sources.md](../sources.md). Web research was done by cheaper
agents against primary pages. Claude Code's `AGENTS.md` behaviour was tested
directly. The rest was not rechecked.

## AWS

**AI-DLC (`awslabs/aidlc-workflows`)** is the closest thing to what you want. At
2.11.2 it has an `aidlc` CLI, five phases and 33 stages: Initialization,
Ideation, Inception, Construction, Operation. It supports Claude Code, Codex and
Kiro.

- It writes `aidlc/spaces/default/intents/<id>/aidlc-state.md` plus an audit
  folder for each piece of work.
- It proposes a scope, you confirm it, and it can default.
- It runs Reverse Engineering on brownfield repos after a workspace scan.
- It gates each stage with fixed choices: Approve or Request Changes.

33 stages is far too many for one person. Team Formation and Market Research
don't apply to most of what you build.

**Kiro** has a smaller flow: `requirements.md` → `design.md` → `tasks.md`, each
reviewed. Its steering files have inclusion modes (`always`, `fileMatch`,
`manual`, `auto`), and it always loads `AGENTS.md`.

Skip the AgentCore tooling. It's for shipping agents to AWS, not for setting up
repos, and the older Python Starter Toolkit is deprecated.

## Microsoft

No Microsoft product is called an agent kit, and the agents found no primary
page using "ADLC". There's little to copy for repo setup.

- **Lifecycle docs:** Microsoft Learn has discovery → experimentation → build →
  deploy → operational steady state. The Foundry page has nine steps. Neither
  defines gates or state detection.
- **Foundry:** the useful ideas are get-or-create on a stable ID, and evaluating
  before publishing.
- **VS Code:** it reads `AGENTS.md`, `CLAUDE.md`, and skills in `.claude/skills`,
  `.github/skills` and `.agents/skills`. Prompt files look like they're on the
  way out.
- **Amplifier:** experimental, with no documented lifecycle. Ignore it.

## Standards

**`AGENTS.md`** is plain Markdown with no required fields, and the closest file
wins. It gives no size limit. Stewardship sits with the Agentic AI Foundation
under the Linux Foundation.

| | Claude Code | Codex |
|---|---|---|
| Reads `AGENTS.md` | Only if no `CLAUDE.md` exists | Yes |
| Walks up to | Filesystem root | Git root |
| Size | Docs target under 200 lines | 32 KiB default cap |

So `business/AGENTS.md` can reach nested repos in Claude but, per its docs, not
in Codex.

**Agent Skills** (`SKILL.md`) is a shared format. Keep a skill under 500 lines,
with supporting files in `scripts/`, `references/` and `assets/`.

**ETH Zurich study** ([arXiv 2602.11988](https://arxiv.org/abs/2602.11988)):
LLM-written context files changed task success by -0.5 to -2 points and raised
cost by about 20%. Developer-written files gained 2.4 points, not statistically
significant, at up to 19% more cost. Its advice is to include only what the code
doesn't already show. One caveat: LLM-written files did help (+2.7 points) when
a repo had no other docs, which describes many of your repos, though Hair of the
Dog-style hand-written routers remain the better target.

## Spec kits

| Kit | Shape | Use |
|---|---|---|
| GitHub Spec Kit | constitution → specify → plan → tasks → implement → converge | The `assess` extension's go / needs-clarification / kill decision, and `[NEEDS CLARIFICATION]` markers |
| OpenSpec | propose → apply → archive, in `openspec/changes/<name>/` | The lightest of these. Archiving finished changes is a good habit |
| BMAD | Clarify → plan → build → learn, with a `bmad-help` next-step guide | The "what's next" idea only |
| GSD, Tessl | Not confirmed from primary pages | Skip |

## What to take

1. Propose a scope, confirm it, and have a default (AI-DLC).
2. Fixed human gates: Approve or Request Changes (AI-DLC, Kiro).
3. A go / kill decision before any scaffolding (Spec Kit).
4. Get-or-create steps, so rerunning is safe (Foundry).
5. A required evaluation before shipping (Foundry).
6. Explicit "needs clarification" markers instead of guessing (Spec Kit).

## What not to take

**Per-work-item state files.** AI-DLC relies on them, but they duplicate what git
and the repo already record, which is the failure your `game-studio` schema
documents. Derive the stage instead. See
[standard-and-lifecycle.md](standard-and-lifecycle.md).
