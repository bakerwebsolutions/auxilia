# Brief

## Question

How much have the repos in `business/`, `games/`, `home-server-apps/` and `ai/`
drifted, and which patterns should seed a skill that bootstraps a new repository
as the first part of an agent development lifecycle?

## Anchors

- `AGENTS.md` is the convention, `CLAUDE.md` points to it, and `AGENTS.md` is a
  context router. Hair of the Dog is the reference.
- The skill determines where a project stands, then runs the next step.
- Auxilia is the likely home.
- Microsoft and AWS tooling should be reviewed first.

## Workstreams

1. Repo audit, read-only: business; games; home-server + AI.
2. Prior art: `context-router`, `harness`, `game-dev-agents`, `incus/harness`,
   `bootstrap`, Auxilia.
3. External: Microsoft; AWS; `AGENTS.md`, Spec Kit and other kits.

## Method

Workstreams 1 and 3 ran on Haiku agents. Prior art, verification and synthesis
were done directly. The claims that drive the recommendations were then rechecked:
the pointer behaviour by test, git state from each repo, and the matrix by script.

## Out of scope

Building the skill, and changing any repo. The `~/Projects` folders not named in
the request weren't audited.
