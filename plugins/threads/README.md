# threads

A Claude Code mod that keeps the open threads of a long chat (the side questions and ideas you mean to come back to) as cards in a pane, so you can pick one back up in one click instead of scrolling for it. It makes no model calls of its own.

## How it works

- A constant system-prompt section asks the model to end a turn that opens or settles a thread with a fenced `threads` block of changes only: `+ <next question> | <optional file> | rec: <its suggested answer>`, `- T<n>` to close one, and `= T<n> <suggested answer>` for an open thread that has none. The mod parses it at the end of each main-loop turn and assigns ids. The suggestion costs a line of output and no extra call: Claude writes it while it has the reasoning in hand.
- Beside each prompt you send (never in it), Claude also reads the open cards with their ids, so it can close one with `- T<n>` even after a compaction. It's left out when nothing is open.
- Turned on in a chat already under way, where the system prompt can no longer change, the same instruction goes beside your first prompt, asking Claude to restate any threads that earlier replies listed and that are still open as `+` lines. It does this once per chat.
- `/t <text> [| file]` adds a card by hand. `/t` alone opens the **Threads** pane.
- The pane is a pager, one thread at a time, like Claude's own questions: a strip along the top holds a tab per thread (up to 7, newest first; ✎ marks one you've answered) and a **Submit** tab last. A thread's page shows the question, its age and file, Claude's suggestion, a box to answer it or ask about it, and **Yes**, **No**, **Fork**, **Handoff** and **Promote**. **Fork** copies `claude --resume <this session> --fork-session '<the thread>'` to paste in a new terminal; **Handoff** asks Claude, only when pressed, to write a handoff for just that thread with the handoff skill; **Promote** fills a prompt that records the thread in `docs/ideas/<slug>.md` and closes the card. A thread Claude closed shows struck through for one turn with **Undo**.
- Answering a page (Yes, No, the suggestion, or Enter in the box) keeps the answer and turns to the next page. **Submit** lists what will go and sends just the answered threads in one message as you (`T1 (Which DB?): Postgres`), after a 5-second **Undo**; the rest stay open. Threads opened before suggestions existed get an **Ask Claude to suggest answers** button there, which sends one prompt for all of them.
- On the keyboard (click in the pane, `/t`, or ctrl+x tab first): `1`–`7` jump to a thread, `s` to Submit, `y`/`n` answer Yes/No, `u` uses the suggestion, and Enter on the current tab puts the cursor in the box. Up/Down turn the pages where the terminal sends them. A pane can't take ←/→: only Claude Code's own dialogs get those.
- A prompt that starts with an id (`T3 go, T5 later`) has each id expanded to its card's text, so it works after `/clear`.
- Claude can also open and close threads with two tools, `mcp__threads__open` (with an optional `rec`) and `mcp__threads__close`, which the mod answers itself with no permission prompt. They sit behind tool search, so they add next to nothing per request; the block still works.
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
