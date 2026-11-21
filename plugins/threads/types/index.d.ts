/** A message waiting out its undo window: what it says, how the pane names it, the cards whose drafts it sends. */
export type Pending = { text: string; what: string; cardIds: number[]; at: number }

/** One thread. Turns are counted on the main loop; `closedAt` keeps it struck for a turn. */
export type Card = {
  id: number
  title: string
  file?: string
  /** Claude's suggested answer, given when it opened the thread (or later with `= T<n>`). */
  rec?: string
  openedAt: number
  closedAt?: number
}

/** Everything for one project: mirrored to `$.store` under `board:<root>`. */
export type Board = { root: string; turn: number; cards: Card[] }

/** A card as the pager draws it. */
export type PagerCard = { id: number; title: string; file?: string; rec?: string; age: number; closed: boolean }

/** What the hooks module hands the pager: the cards shown, the drafts, the page, a send waiting. */
export type PagerProps = { cards: PagerCard[]; drafts: Record<string, string>; page: number; pending: string | null; hidden: number; bare: number }

/** One act the pager posts to the hooks module. */
export type PagerMsg =
  | { go: number }
  | { draft: { id: number; text: string } }
  | { answer: { id: number; text: string } }
  | { send: true }
  | { undoSend: true }
  | { suggest: true }
  | { reopen: number }
  | { fork: number }
  | { handoff: number }
  | { promote: number }

declare module 'claude-code' {
  interface PluginState {
    threads: { board: Shaped<Board | null>; briefed: boolean; drafts: Record<string, string>; pending: Pending | null; page: number | null }
  }
}
