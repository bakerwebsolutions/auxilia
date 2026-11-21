# threads

A Claude Code mod that keeps the open threads of a long chat (the side questions and ideas you mean to come back to) as cards in a pane, so you can pick one back up in one click instead of scrolling for it. It makes no model calls of its own.

## How it works

- A constant system-prompt section asks the model to end a turn that opens or settles a thread with a fenced `threads` block of changes only: `+ <next question> | <optional file>` and `- T<n>`. The mod parses it at the end of each main-loop turn and assigns ids.
- Beside each prompt you send (never in it), Claude also reads the open cards with their ids, so it can close one with `- T<n>` even after a compaction. It's left out when nothing is open.
- Turned on in a chat already under way, where the system prompt can no longer change, the same instruction goes beside your first prompt, asking Claude to restate any threads that earlier replies listed and that are still open as `+` lines. It does this once per chat.
- `/t <text> [| file]` adds a card by hand. `/t` alone opens the **Threads** pane.
- The pane shows up to 7 cards, newest first, with each card's age in turns and its file. **Here** puts the card's text in the prompt box without sending it, **✓** closes the card, and **Promote** fills a prompt that records the thread in `docs/ideas/<slug>.md` and closes the card. A closed card stays struck through for one turn with **undo**.
- A prompt that starts with an id (`T3 go, T5 later`) has each id expanded to its card's text, so it works after `/clear`.
- Each open card has an answer field. Type into as few or as many as you like; a **Send N answers** button appears once any has text and sends just those, in one message as you (`T1 (Which DB?): Postgres`). The cards stay open for Claude to close what's settled.
- Claude can also open and close threads with two tools, `mcp__threads__open` and `mcp__threads__close`, which the mod answers itself with no permission prompt. They sit behind tool search, so they add next to nothing per request; the block still works.
- The status line shows `N open` (and `· 1 branch` while one runs).
- **Branch** (only on cards with a file) starts a fresh agent briefed with the card and "read <file> first", and switches the view to it. When it finishes, the card shows "result ready" and its button turns into **Promote**, which fills a prompt to record the result in the file. **View**/**Back** switches into and out of the branch.

Cards are kept per project in the plugin's store under `board:<project root>`.

## Install

```
/plugin install threads@auxilia
```

Or, without installing, for one session: `claude --plugin-dir <auxilia>/plugins/threads`.

Unlike the other plugins here, threads is a hooks module (`hooks/register.tsx`) on Claude Code's early-access plugin API, written against Claude Code 2.1.330. That API can change between releases.

## Check it

```sh
claude plugin validate plugins/threads
claude plugin test plugins/threads
```

Once the plugin has loaded in a session, `tsc -p plugins/threads` type-checks it (TypeScript 5.4 or newer) against the types the engine writes into `.claude-plugin/types/`.
