# ADLC bootstrap: repo drift, prior art, and a proposed standard

Date: 2026-10-30. Status: research and proposal. Nothing outside this folder was
changed, and the skill is not built.

## Summary

- Your repos have no single convention yet. Of 53, 13 have an `AGENTS.md`, and
  only 2 load it the way the docs recommend.
- **The Hair of the Dog pointer doesn't do what it looks like it does.** A
  `CLAUDE.md` that links to `AGENTS.md` stops Claude Code loading `AGENTS.md`
  automatically. `@AGENTS.md` fixes it. See [the test](#the-pointer-test).
- Hair of the Dog is still the right shape for the router. Only its one-line
  pointer changes.
- You've started this at least five times. `/adlc` should merge those efforts,
  not add a sixth, and should live in Auxilia as a plugin.
- Your own `bootstrap` skill already has the core of `/adlc`: detect the case,
  say which, show a plan, then act. The big kits add gates and scope selection,
  and little else you need.
- Work the stage out from the repo. Don't keep a separate state file, because
  your own `game-studio` notes show how that goes stale.

## The pointer test

Fixtures: throwaway directories, Claude Code 2.1.314, `claude -p --model haiku`,
one codeword in `AGENTS.md`, one run each.

| Setup | Did Claude see `AGENTS.md`? |
|---|---|
| `CLAUDE.md` links to `AGENTS.md` (Hair of the Dog) | **No.** It reported only the instruction to go and read the file |
| `CLAUDE.md` is `@AGENTS.md` (argus) | Yes |
| `CLAUDE.md` is a symlink to `AGENTS.md` | Yes |
| `AGENTS.md` only, no `CLAUDE.md` | Yes |
| Parent has `AGENTS.md`, child repo has nothing | Yes, it inherits the parent |
| Parent has `AGENTS.md`, child has its own `CLAUDE.md` | **No.** The child hides the parent |

This matches the [Claude Code memory docs](https://code.claude.com/docs/en/memory).
An agent that follows the link still gets the rules, but that's one optional
tool call, not a guarantee. It's also the likeliest way for a boundary like
"Never hand-edit a generated sheet" to go unread.

The cause is written down: `bootstrap` step 4 says to use a link because "Claude
Code already reads `AGENTS.md`, and an import may load it twice." That's true
only when no `CLAUDE.md` exists. The skill then writes one.

Affected: hair-of-the-dog, gloomshade, terra-nullius, incus-wgpu-poc, the Incus
`CLAUDE.md` template, and `bootstrap` itself.

## What the audit found

Full table: [findings/drift-matrix.md](findings/drift-matrix.md). Detail:
[findings/repo-drift.md](findings/repo-drift.md).

| Agent files | Repos | Which |
|---|---|---|
| `AGENTS.md` + `@AGENTS.md` import | 2 | argus, wendolo |
| `AGENTS.md` + link pointer (doesn't load) | 4 | hair-of-the-dog, gloomshade, terra-nullius, incus-wgpu-poc |
| `AGENTS.md` + independent `CLAUDE.md` | 2 | RTS, leads-app |
| `AGENTS.md` only | 5 | moonhearth, beamkeeper, tidewatch, hedge-witch-clinic, gloomshade-2.0 |
| `CLAUDE.md` only | 5 | fluxus, filum, smart-things-forge, fish, storage |
| Copilot instructions only | 6 | lab-deployer, localnexus, and 4 others |
| Nothing | 29 | includes arca, chat, nudge, cve-watch, review-bot, auxilia |

Problems beyond agent files, worst first:

1. **RTS's `origin` is the terra-nullius repo.** RTS is 22 commits ahead of it
   with nothing pushed, and terra-nullius has no remote of its own.
2. **15 repos with commits have no remote, so no backup.** That includes
   `harness` and `context-router`, plus terra-nullius and moonhearth.
3. **lab-deployer is on `fluxus-migration`, with no upstream and 16 changed
   files.** New lab apps depend on this tool.
4. **Auxilia:** the local checkout sits on an old feature branch, `master` is
   behind `origin/master`, and the `orchestrate` 2.0.1 change isn't merged.
5. **`business/AGENTS.md` is out of date and reaches only some repos.** It still
   routes CRM work through leads-app, though crm retired on 2026-10-19. Repos
   with their own `CLAUDE.md`, including wendolo and leads-app, don't get it at
   all.
6. **Incus pins differ:** Hair of the Dog is current, gloomshade is 1 commit
   behind, and terra-nullius is 3 behind.
7. **Router size:** gloomshade (166), wendolo (145) and RTS (132) are over Hair
   of the Dog's 100-line limit.
8. **Gates exist but nothing enforces them.** No game repo has CI or a git hook.
   `tools/check.sh` calls itself a pre-commit gate in terra-nullius, with no
   hook installed.
9. **New lab apps go live inconsistently.** Only argus, fluxus and nudge are in
   lab-deployer, secrets are split between Arca and hand-placed env files, and
   the HTTPS route is still a manual Pi edit.

## Recommendations

Details and templates: [findings/standard-and-lifecycle.md](findings/standard-and-lifecycle.md).

1. **`AGENTS.md` is the only source of rules.** `CLAUDE.md` starts with
   `@AGENTS.md`, with Claude-only notes below it. Not a symlink: the docs say
   Edit and Write refuse to write through one.
2. **Keep Hair of the Dog's router shape,** with its 100-line limit: commands,
   "To → Read" table, code style by example, Always / Ask first / Never, and the
   rule for keeping it a router.
3. **Don't generate routers with a model.** An
   [ETH Zurich study](https://arxiv.org/abs/2602.11988) found LLM-written context
   files cost over 20% more in inference and didn't help. Developer-written ones
   gave no significant gain either. `/adlc` should write a skeleton holding only
   commands it has run, then add rules as they're earned.
4. **Build `/adlc` as `plugins/adlc` in Auxilia.** It already ships versioned
   plugins for Claude and Codex.
5. **Detect with a script, not a judgment call.** A small script reads the repo
   and reports the first gate that fails. It doubles as your drift audit.
6. **Use profiles for what differs:** godot-incus, lab-app, business-web, tool,
   content. Godot delegates to the existing Incus bootstrap.

## Open items

- Your message cut off at "There's also the…", so one source may be missing.
- "Agent kit" matches no product name. For AWS the likely match is AI-DLC. For
  Microsoft it's the Agents Toolkit, the `azd` starter, or the Agent Framework
  skills. Details: [findings/external-kits.md](findings/external-kits.md).
- This spike used only your four named folders. `listventure`, `AIOS`,
  `watson-engines` and other `~/Projects` folders aren't covered.
- The pointer test used one model and one run per setup, on Claude Code only.
  Codex stopping at the git root comes from its docs and wasn't tested.
- Most per-repo detail comes from cheaper audit agents. I rechecked the claims
  that drive these recommendations, and fixed two (see `repo-drift.md`). The
  rest wasn't rechecked.
