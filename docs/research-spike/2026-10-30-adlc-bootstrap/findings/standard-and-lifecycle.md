# Proposed standard and lifecycle

This is a draft to react to. `/adlc` is a working name.

## Repo baseline

Every repo gets these at stand-up:

```text
AGENTS.md            the router, and the only source of rules
CLAUDE.md            @AGENTS.md, then Claude-only notes
README.md            what it is, for humans
GOTCHAS.md           silent traps, empty until one is found
tools/check.sh       the one gate; profile may swap in `make check`
.gitignore
.env.example         key names, if the project has secrets
design/slices/       one file per slice, README holds the status table
```

Added when needed, not up front: `docs/DESIGN.md` (decisions), `docs/IDEAS.md`,
`docs/decisions/` (ADRs), `docs/research-spike/`, `deploy/`.

`design/slices/` is the pick because Incus `core.md` already names it.

## Router template

```markdown
# <Project> — agent guide

<One line: what this is, and how settled it is.> This file is a router: find
what you're doing below and read what it points to.

## Commands

<Only commands that have been run and work.>

## Where to go

| To | Read |
|---|---|
| Work anywhere here | <shared rules, if any> |
| Find out how something works | <where the code explains itself> |
| Touch a pipeline or generated files | `GOTCHAS.md` |
| Check what's decided | `docs/DESIGN.md` |
| Build the next slice | `design/slices/README.md` |

## Code style

Match the file you're in. <A short real excerpt, once code exists.>

## Boundaries

**Always**
**Ask first**
**Never**

## Keeping this file a router

Before adding a line here, ask whether the code or a linked file could hold it.
If so, put it there. Keep this file under 100 lines. Add a rule when an agent
has actually gone wrong without it, not in case one might. When you move or
rename a file this table points to, fix the table in the same commit.
```

The template stays almost empty on purpose. Rules arrive when they're earned,
ideally with trigger, bound and the incident behind them.

`AGENTS.md` links aren't loaded automatically, which is what makes it a router.
For rules that must always load, such as Incus `core.md`, import them in
`CLAUDE.md`: `@incus/harness/rules/core.md`.

## Lifecycle

`/adlc` finds the first gate that fails, says so, and offers that stage's work.

| Stage | Work | Gate to leave | Detected by |
|---|---|---|---|
| 0 Idea | Capture the idea and pick a profile | Named, with a one-line pitch | Target exists |
| 1 Shape | Goal, non-goals, risks, research if needed | Go or kill, by you | `docs/DESIGN.md` has a decision |
| 2 Stand up | Baseline, stack, first passing gate | Gate passes, pushed to a remote | Baseline files, `tools/check.sh` exit 0, remote exists |
| 3 Build | Plan and build slices | A usable first version, by you | Slice table state |
| 4 Ship | Deploy, secrets, health check | Live and healthy | Profile's check, e.g. lab-deployer config and `/health` |
| 5 Run | Review, monitoring, traps | Ongoing | review-bot config, monitor present |

Each gate ends in Approve or Request Changes, so nothing advances without you.
Stages 3 to 5 repeat for each later piece of work.

Stage 2 is the first thing to build, as you said. It's also the part the audit
can test against 53 real repos.

## How `/adlc` behaves

| Call | Behaviour |
|---|---|
| `/adlc "an idea"` | No project yet: start at stage 0 and propose a name, directory and profile |
| `/adlc` in a new or partly set up repo | Report stage, evidence and next step, then offer it |
| `/adlc` in an established repo | Same, but survey and show a plan before writing anything |
| `/adlc check` | Report only, never writes. This is the drift audit |

Rules for it to follow:

- Propose the profile and let you confirm it.
- Every step is safe to rerun: it creates what's missing and leaves what exists.
- It never commits unrelated work and stages by explicit path.
- It never creates a remote without asking, because the account is your choice.
- Secrets go through the `arca-store` line for your terminal.

## Detection

`plugins/adlc/scripts/detect` reads the repo and prints JSON. No model is
involved, so it can have tests, and `/adlc check` can run across every repo.

```json
{
  "profile": "lab-app",
  "stage": 2,
  "failed_gate": "stand-up",
  "checks": {
    "agents_md": "pass",
    "claude_imports_agents": "fail: CLAUDE.md links instead of importing",
    "router_under_100_lines": "pass",
    "router_links_resolve": "pass",
    "check_passes": "not run",
    "remote_matches_project": "fail: no remote"
  }
}
```

There's no state file. Git and the repo already hold the answer, and a second
copy would go stale. The one exception to consider is a one-line
`profile:` declaration, if auto-detection proves unreliable.

## Profiles

| Profile | Detect | Adds | Ship via |
|---|---|---|---|
| godot-incus | `project.godot` | Incus submodule, core rules, review-bot config | Incus `bootstrap`, export presets |
| lab-app | Go or Bun service targeting the lab | `/health`, Arca wrapper, lab-deployer app config | `lab-deployer deploy <app>` |
| business-web | Astro, Nuxt or similar, client-facing | CI, hooks, brand-facts rule | Per project |
| tool | CLI, library, plugin | Tests and a release note | None, or a package |
| content | Markdown only | Router only; no `tools/check.sh` | None |

A lab app today needs a manual Pi Caddy edit for `*.lab` HTTPS. `/adlc` should
stop there and say so until lab-deployer can do it.

## Plugin layout

```text
plugins/adlc/
├── .claude-plugin/plugin.json
├── README.md
├── skills/adlc/
│   ├── SKILL.md              under 500 lines; routes to a stage
│   ├── stages/               one file per stage
│   ├── profiles/             one file per profile
│   └── templates/            AGENTS.md, CLAUDE.md, GOTCHAS.md, slices README
├── scripts/detect
└── tests/
```

`disable-model-invocation: true` keeps it out of normal sessions, so it runs
only when typed.

## Build order

1. Fix the facts first: the pointer in `bootstrap`, the Incus template, and the
   `ai/harness` templates.
2. Write `detect` and test it against the 53 repos. Hair of the Dog and argus
   should come out clean after step 1.
3. Build stage 2 for the tool and lab-app profiles, then wire in Incus
   `bootstrap`.
4. Use it on one real new project, then add stages 0 and 1.
5. Add stages 3 to 5, reusing the slice protocol, `orchestrate` and
   `lab-deployer`.

Bulk-migrating old repos isn't in this plan. Run `/adlc check`, fix what you're
actively working in, and leave the dormant ones.
