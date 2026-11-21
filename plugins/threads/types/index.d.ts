/** A branch agent working one thread (v1.1); `result` once its turn ends. */
export type Branch = { agentId: string; result?: string }

/** One thread. Turns are counted on the main loop; `closedAt` keeps it struck for a turn. */
export type Card = {
  id: number
  title: string
  file?: string
  openedAt: number
  closedAt?: number
  branch?: Branch
}

/** Everything for one project: mirrored to `$.store` under `board:<root>`. */
export type Board = { root: string; turn: number; cards: Card[] }

declare module 'claude-code' {
  interface PluginState {
    threads: { board: Shaped<Board | null>; briefed: boolean; drafts: Record<string, string> }
  }
}
