# threads

A Claude Code mod that keeps the open threads of a long chat (the side questions and ideas you mean to come back to) as cards in a pane, so you can pick one back up in one click instead of scrolling for it. It makes no model calls of its own.

## How it works

- A constant system-prompt section asks the model to end a turn that opens or settles a thread with a fenced `threads` block of changes only: `+ <next question> | <optional file>` and `- T<n>`. The mod parses it at the end of each main-loop turn and assigns ids.
- Beside each prompt you send (never in it), Claude also reads the open cards with their ids, so it can close one with `- T<n>` even after a compaction. It's left out when nothing is open.
- Turned on in a chat already under way, where the system prompt can no longer change, the same instruction goes beside your first prompt, asking Claude to restate any threads that earlier replies listed and that are still open as `+` lines. It does this once per chat.
- `/t <text> [| file]` adds a card by hand. `/t` alone opens the **Threads** pane.
- The pane shows up to 7 cards, newest first, each as one line (`▸ T3 <thread> 2t`) so the list is easy to browse; click a line to expand that card, and a collapsed card holding an unsent answer shows ✎. An expanded card shows its file, a box to answer it or ask about it, and three buttons: **Fork** copies `claude --resume <this session> --fork-session '<the thread>'` to paste in a new terminal (nothing runs here); **Handoff** asks Claude, only when pressed, to write a handoff for just that thread with the handoff skill and copy it; **Promote** fills a prompt that records the thread in `docs/ideas/<slug>.md` and closes the card. A card Claude closed stays struck through for one turn with **undo**.
- A prompt that starts with an id (`T3 go, T5 later`) has each id expanded to its card's text, so it works after `/clear`.
- On the keyboard: give the pane the keys first (click inside it, `/t`, or ctrl+x tab), then ↑/↓ (or Tab/Shift+Tab) move between rows; the mouse wheel and page keys still scroll. Enter on a collapsed row opens it with the cursor in its box; on a row, `y` or `n` answers it Yes or No and steps to the next row, to be sent with the rest. A thin rule separates the rows.
- Type into as few cards as you like; a **Send N answers** button appears once any has text, in a rail along the pane's bottom that stays on screen while the list scrolls above it and sends just those, in one message as you (`T1 (Which DB?): Postgres`). Send and Handoff wait 5 seconds with an **Undo** before they go. Cards stay open for Claude to close what's settled.
- Claude can also open and close threads with two tools, `mcp__threads__open` and `mcp__threads__close`, which the mod answers itself with no permission prompt. They sit behind tool search, so they add next to nothing per request; the block still works.
- The status line shows `N open`.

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
