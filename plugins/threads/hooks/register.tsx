import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ToolSpec } from 'claude-code'

import type { Board, Card, Pending } from '../types'

const PANE = 'threads'
const CAP = 7
// Change the tag when Board's fields change: an older stored shape reads as null.
const board = atom({ plugin: 'threads', key: 'board' } as const, null, { shape: 'board-1' })
const briefed = atom({ plugin: 'threads', key: 'briefed' } as const, false)
// Answers typed into cards and not yet sent, by card id.
const drafts = atom({ plugin: 'threads', key: 'drafts' } as const, {} as Record<string, string>)
// A message waiting out its undo window before it is sent as the person.
const pending = atom({ plugin: 'threads', key: 'pending' } as const, null as Pending | null)
const UNDO_MS = 5000
// Cards shown with their box and buttons; every other card is one line, to browse.
const expanded = atom({ plugin: 'threads', key: 'expanded' } as const, {} as Record<string, boolean>)
// The card whose row or controls hold the pane's focus ring, for the y and n keys.
const focused = atom({ plugin: 'threads', key: 'focused' } as const, null as number | null)
// The first card the docked list shows: the mod scrolls the list itself, so the rail stays put.
const first = atom({ plugin: 'threads', key: 'first' } as const, 0)
// The rail below the list: a rule, then the row of hints, y, n and Send.
const RAIL = 2
// The list's rows and columns as last drawn, for the scroll hook (whose bodyRows may be the room, not what shows).
let listRoom: number | null = null
let listCols = 60

/** What a card's height depends on: which cards are open, what is typed in them, the pane's width. */
type Layout = { opened: Record<string, boolean>; typed: Record<string, string>; cols: number; room: number }

// The answer box grows with its text, from 2 lines to 12; past that the text scrolls inside it.
const BOX_MIN = 2
const BOX_MAX = 12

/** Lines the answer box takes for `text` in a pane `cols` wide: its wrapped lines and a spare one for the cursor. */
export function boxRows(text: string, cols: number, cap = BOX_MAX): number {
  // The field's width: the pane less the box's border and padding, and the Enter hint beside it while focused.
  const w = Math.max(8, cols - 4 - 10)
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / w)), 0)
  return Math.min(cap, BOX_MAX, Math.max(BOX_MIN, lines + 1))
}

/** Rows a run of cards takes, as the pane draws them (row and rule; an open card's box and buttons). */
/** The answer box's lines for card `c`: grown to its text, but never so tall the card's buttons leave the list. */
function cardBox(c: Card, l: Layout): number {
  // Less one row for the "↑ N above" line that shows once the list has scrolled to it.
  return boxRows(l.typed[c.id] ?? '', l.cols, Math.max(BOX_MIN, l.room - CARD_FRAME - (c.file ? 1 : 0) - 1))
}
// An open card's rows besides its box's lines: its row, the box's border and a row above and below, buttons, rule.
const CARD_FRAME = 1 + 4 + 1 + 2

function rowsOf(cards: readonly Card[], l: Layout): number {
  const open = (c: Card) => CARD_FRAME + (c.file ? 1 : 0) + cardBox(c, l)
  return cards.reduce((n, c) => n + (c.closedAt !== undefined ? 1 : !l.opened[c.id] ? 2 : open(c)), 0)
}

/** The first card to show so that card `idx` is in a list of `room` rows, moving as little as possible. */
function keepInView(cards: readonly Card[], l: Layout, top: number, idx: number, room: number): number {
  if (idx < top) return idx
  let t = top
  while (t < idx && rowsOf(cards.slice(t, idx + 1), l) + (t > 0 ? 1 : 0) > room) t++
  return t
}

const OPEN_TOOL = 'mcp__threads__open'
const CLOSE_TOOL = 'mcp__threads__close'
// Left to the engine's rule (behind ToolSearch), so the descriptions cost next to nothing per request.
const TOOLS: ToolSpec[] = [
  {
    name: 'open',
    description: 'Open a thread: a side question worth coming back to, phrased as the next question to ask. Same as a `+` line in a threads block; use one or the other. Answers with its id.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, file: { type: 'string', description: 'A file the thread lives in, if any' } }, required: ['title'] },
  },
  {
    name: 'close',
    description: 'Close an open thread by its id (T3), as listed beside the user\'s prompt. Same as a `- T<n>` line in a threads block.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'T<n>' } }, required: ['id'] },
  },
]

// Constant text, so the system prompt's cache holds from turn to turn.
const SECTION = {
  id: 'threads:deltas',
  scope: 'session',
  text: [
    'Open threads: when a turn opens a side question worth coming back to, or settles one already open, end the reply with a fenced ```threads block of changes only, one per line:',
    '`+ <the thread, phrased as the next question to ask> | <optional file path>` to open one, `- T<n>` to close one.',
    'Never repeat the whole list; ids are assigned for you and show up in prompts as T<n> (<text>). The mcp__threads__open and mcp__threads__close tools do the same.',
  ].join('\n'),
} as const

// The same instruction for a chat that was already under way when the mod loaded: its
// system prompt is fixed, so this rides beside the first prompt instead.
const BRIEF = [
  'The threads plugin is now on in this chat. ' + SECTION.text,
  'In your next reply, end with a threads block holding one `+` line for each thread that earlier replies listed and that is still open (an "Open threads" list, say); leave out any already settled.',
].join('\n')

/** BRIEF, for a chat that has messages but never had the section; once per session, else null. */
async function brief($: EngineInterface): Promise<string | null> {
  if ((await read($, briefed)) === true) return null
  await update($, briefed, () => true)
  const messages = await $.session.messages()
  const knows = messages.some(m => m.text.includes('```threads') || m.text.includes('threads plugin is now on'))
  return messages.length === 0 || knows ? null : BRIEF
}

/** The open cards as the model reads them beside a prompt, newest first; null with none open. */
export function openNote(cards: readonly Card[]): string | null {
  const open = cards.filter(c => c.closedAt === undefined).sort((x, y) => y.id - x.id).slice(0, 20)
  if (open.length === 0) return null
  return `Open threads (close one with \`- T<n>\` in a threads block): ${open.map(c => `T${c.id} = ${label(c)}`).join('; ')}`
}

type Delta = { add: { title: string; file?: string } } | { close: number }

/** The deltas of every ```threads block in `text`; a block with any malformed line is ignored whole. */
export function parseDeltas(text: string): Delta[] {
  const out: Delta[] = []
  for (const [, body = ''] of text.matchAll(/```threads[ \t]*\n([\s\S]*?)```/g)) {
    const block: Delta[] = []
    const ok = body.split('\n').every(raw => {
      const line = raw.trim()
      const add = /^\+\s*([^|]+?)\s*(?:\|\s*(\S.*?)\s*)?$/.exec(line)
      const close = /^-\s*T(\d+)$/i.exec(line)
      if (add?.[1]) block.push({ add: { title: add[1], ...(add[2] ? { file: add[2] } : {}) } })
      else if (close?.[1]) block.push({ close: Number(close[1]) })
      return line === '' || add !== null || close !== null
    })
    if (ok) out.push(...block)
  }
  return out
}

/** "T3 go, T5 later" -> each known id followed by its card's text. Only for prompts that start with an id. */
export function expandIds(text: string, cards: readonly Card[]): string {
  if (!/^\s*T\d+\b/i.test(text)) return text
  return text.replace(/\bT(\d+)\b/gi, (id, n) => {
    const card = cards.find(c => c.id === Number(n))
    return card ? `${id} (${card.title}${card.file ? `, file ${card.file}` : ''})` : id
  })
}

const label = (c: Card) => `${c.title}${c.file ? ` (${c.file})` : ''}`
const isOpen = (c: Card) => c.closedAt === undefined
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50)

/** Open cards newest first, then the ones closed this turn, CAP in all. */
export function visible(b: Board): { cards: Card[]; hidden: number } {
  const open = b.cards.filter(isOpen).sort((x, y) => y.id - x.id)
  const shut = b.cards.filter(c => !isOpen(c)).sort((x, y) => y.id - x.id)
  const all = [...open, ...shut]
  return { cards: all.slice(0, CAP), hidden: Math.max(0, all.length - CAP) }
}

function addCard(b: Board, title: string, file?: string): Board {
  const id = Math.max(0, ...b.cards.map(c => c.id)) + 1
  return { ...b, cards: [...b.cards, { id, title, ...(file ? { file } : {}), openedAt: b.turn }] }
}

const patch = (b: Board, id: number, fn: (c: Card) => Card): Board => ({
  ...b,
  cards: b.cards.map(c => (c.id === id ? fn(c) : c)),
})

/** Write the board to `$.state`, mirror it to `$.store` and refresh the status line. */
async function save($: EngineInterface, fn: (b: Board) => Board): Promise<Board | null> {
  const b = await update($, board, old => (old ? fn(old) : old))
  if (!b) return b
  await $.store.set(`board:${b.root}`, b)
  const open = b.cards.filter(isOpen).length
  $.ui.status(open ? `${open} open` : undefined)
  return b
}

/** Send `p` after the undo window, unless Undo cleared it or another took its place. */
function arm($: EngineInterface, p: Pending, ms: number) {
  $.clock.after(Math.max(0, ms), async () => {
    if ((await read($, pending))?.at !== p.at) return
    await update($, pending, () => null)
    await $.prompt.submit({ text: p.text, asUser: true })
    if (p.cardIds.length) await update($, drafts, d => Object.fromEntries(Object.entries(d).filter(([id]) => !p.cardIds.includes(Number(id)))))
  })
}

async function queueSend($: EngineInterface, text: string, what: string, cardIds: number[]) {
  const p: Pending = { text, what, cardIds, at: await $.clock.now() }
  await update($, pending, () => p)
  arm($, p, UNDO_MS)
}

/** One shell word, single-quoted. */
const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 't', description: 'Threads: /t <text> adds a card, /t alone opens the pane', argumentHint: '[thread | file]' })
    await Promise.all(TOOLS.map(tool => $.tool.register(tool).catch(() => undefined)))
    const stored = (await $.store.get(`board:${e.cwd}`)) as Board | undefined
    await update($, board, old => (old?.root === e.cwd ? old : stored ?? { root: e.cwd, turn: 0, cards: [] }))
    await save($, b => b)
    // A reload stops timers: re-arm a send still waiting out its window.
    const waiting = await read($, pending)
    if (waiting) arm($, waiting, waiting.at + UNDO_MS - (await $.clock.now()))
    return next(e)
  })

  // Answered here, ahead of the permission check: no prompt for either. A change made
  // mid-turn dates to the turn's end, as the block's do.
  on('tool.call', { tool: OPEN_TOOL }, async ($, e) => {
    const { title, file } = e as unknown as { title?: string; file?: string }
    if (!title?.trim()) return { result: 'No title given; nothing opened.' }
    const b = await save($, old => ({ ...addCard({ ...old, turn: old.turn + 1 }, title.trim(), file?.trim() || undefined), turn: old.turn }))
    return { result: `Opened T${b?.cards.at(-1)?.id}.` }
  })

  on('tool.call', { tool: CLOSE_TOOL }, async ($, e) => {
    const id = Number(String((e as unknown as { id?: string }).id ?? '').replace(/^T/i, ''))
    const card = (await read($, board))?.cards.find(c => c.id === id && isOpen(c))
    if (!card) return { result: `No open thread T${id}.` }
    await save($, old => patch(old, id, c => ({ ...c, closedAt: old.turn + 1 })))
    return { result: `Closed T${id}.` }
  })

  on('prompt.compose', async ($, e, next) => {
    const { sections } = await next(e)
    return { sections: [...sections.filter(s => s.id !== SECTION.id), SECTION] }
  })

  on('command.run', { command: 't' }, async ($, e) => {
    const text = e.args.trim()
    if (!text) {
      await $.ui.open({ id: PANE, title: 'Threads', focus: true })
      return { text: 'Threads pane opened.' }
    }
    const [title = '', file] = text.split('|').map(s => s.trim())
    const b = await save($, old => addCard(old, title, file || undefined))
    const card = b?.cards.at(-1)
    return { text: card ? `Thread T${card.id} added: ${label(card)}` : 'No board yet.' }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) return next(e)
    const deltas = parseDeltas(e.answer)
    await save($, old => {
      // A card closed last turn has had its one turn struck through: drop it.
      let nb: Board = { ...old, turn: old.turn + 1, cards: old.cards.filter(c => isOpen(c) || c.closedAt! > old.turn) }
      for (const d of deltas) {
        if ('add' in d) nb = addCard(nb, d.add.title, d.add.file)
        else nb = patch(nb, d.close, c => (isOpen(c) ? { ...c, closedAt: nb.turn } : c))
      }
      return nb
    })
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta) return next(e)
    const b = await read($, board)
    const text = b ? expandIds(e.text, b.cards) : e.text
    // Beside the prompt, never in it: the model always knows the ids, even after a compaction.
    const notes = [await brief($), b && openNote(b.cards)].filter((n): n is string => !!n)
    if (text === e.text && notes.length === 0) return next(e)
    return next({ ...e, text, ...(notes.length ? { context: [...(e.context ?? []), ...notes] } : {}) })
  }).catch(($, e, next) => next(e)) // never hold a prompt back over a card lookup

  // Follow the ring: `row3`, `ans3`, `fork3`... all mean card 3; any other element, none.
  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const r = await next(e)
    const id = /^(?:row|ans|fork|handoff|promote)(\d+)$/.exec(e.element ?? '')?.[1]
    await update($, focused, () => (id ? Number(id) : null))
    return r
  })

  // A docked pane's arrows scroll it. Up and Down instead step between rows, as in a list;
  // the wheel (it carries a pointer) and the page keys (more than a row) still scroll.
  // The pane never scrolls (its tree is as tall as its body); the list scrolls by cards instead.
  // Up and Down step between rows, keeping the row in view; the wheel and page keys move the list.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const b = await read($, board)
    if (e.origin.kind !== 'person' || !b) return next(e)
    const cards = visible(b).cards
    const opened = await read($, expanded)
    const room = listRoom ?? e.bodyRows - RAIL
    const top = Math.min(await read($, first), Math.max(0, cards.length - 1))
    if (!e.pointer && Math.abs(e.by) === 1) {
      const rows = cards.filter(isOpen).map(c => c.id)
      if (rows.length === 0) return {}
      const at = rows.indexOf((await read($, focused)) ?? -1)
      const to = rows[at === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, at + e.by))]!
      await update($, focused, () => to)
      const layout = { opened, typed: await read($, drafts), cols: listCols, room }
      await update($, first, () => keepInView(cards, layout, top, cards.findIndex(c => c.id === to), room))
      await $.ui.focus({ requestId: PANE, key: `row${to}` }).catch(() => undefined)
      return {}
    }
    const step = Math.sign(e.by) * Math.max(1, Math.round(Math.abs(e.by) / 3))
    await update($, first, () => Math.min(Math.max(0, cards.length - 1), Math.max(0, top + step)))
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const b = await read($, board)
    if (!b) return <Text dimColor>Loading…</Text>
    const { cards, hidden } = visible(b)
    const typed = await read($, drafts)
    const opened = await read($, expanded)
    // Enter (or a click) on a collapsed row opens it with the cursor in its box; on an open one, closes it.
    const toggle = async (id: number) => {
      const isOpening = !opened[id]
      await update($, expanded, x => ({ ...x, [id]: isOpening }))
      await update($, focused, () => id)
      // Scroll just enough that the whole open card, box and buttons, shows above the rail.
      if (isOpening) await update($, first, () => keepInView(cards, { ...layout, opened: { ...opened, [id]: true } }, top, cards.findIndex(c => c.id === id), room))
      if (isOpening) await $.ui.focus({ requestId: PANE, key: `ans${id}` }).catch(() => undefined)
    }
    const here = await read($, focused)
    const width = Math.max(10, e.props.bodyColumns - 2)
    // The tree is never taller than what shows (bodyRows is the room, which can be more than that),
    // so the pane never scrolls: the list clips above a rail that stays on screen.
    const docked = e.props.placement !== 'inline'
    const avail = Math.max(RAIL + 3, Math.min(e.props.scroll.bodyRows, e.viewport?.rows ?? Infinity))
    listCols = e.props.bodyColumns
    const layout: Layout = { opened, typed, cols: e.props.bodyColumns, room: Number.MAX_SAFE_INTEGER }
    const listNeeds = rowsOf(cards, layout) + (hidden > 0 ? 1 : 0) + (cards.length === 0 ? 1 : 0)
    // Docked, it fills the pane, so the rail sits at the bottom; inline, it is as short as it can be.
    const height = docked ? avail : Math.min(avail, listNeeds + RAIL)
    const room = height - RAIL
    layout.room = room
    listRoom = room
    const top = Math.min(await read($, first), Math.max(0, cards.length - 1))
    const shown = cards.slice(top)
    const below = rowsOf(shown, layout) + (top > 0 ? 1 : 0) + (hidden > 0 ? 1 : 0) > room
    const hint = e.props.isFocused ? '↑↓ move · ⏎ type · y/n answer' : 'click here for the keys'
    const waiting = await read($, pending)
    const answered = b.cards.filter(c => isOpen(c) && typed[c.id]?.trim())
    // As the box grows with the text, keep the whole card (its buttons too) above the rail.
    const setDraft = async (id: number, text: string) => {
      const next = await update($, drafts, d => ({ ...d, [id]: text }))
      const idx = cards.findIndex(c => c.id === id)
      if (idx >= 0) await update($, first, t => keepInView(cards, { ...layout, typed: next }, Math.min(t, idx), idx, room))
    }
    const ref = (c: Card) => `T${c.id} (${c.title}${c.file ? `, file ${c.file}` : ''})`
    // Only the cards with text go, in one message; the rest stay as they are, and every card stays open.
    const send = () =>
      queueSend($, `On open threads:\n${answered.map(c => `T${c.id} (${c.title}): ${typed[c.id]!.trim()}`).join('\n')}`,
        `${answered.length} answer${answered.length === 1 ? '' : 's'}`, answered.map(c => c.id))
    // y / n on a focused row: answer it and step to the next open row, to be sent with the rest.
    const openIds = cards.filter(isOpen).map(c => c.id)
    const quick = async (id: number, text: string) => {
      await setDraft(id, text)
      const after = openIds[openIds.indexOf(id) + 1]
      await update($, focused, () => after ?? id)
      if (after !== undefined) await $.ui.focus({ requestId: PANE, key: `row${after}` }).catch(() => undefined)
    }
    const target = here !== null && openIds.includes(here) ? here : null
    return (
      <Box flexDirection="column" height={height}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">
        {top > 0 && <Text dimColor>↑ {top} above</Text>}
        {cards.length === 0 && <Text dimColor>No open threads. /t &lt;text&gt; adds one.</Text>}
        {shown.map(c => {
          const age = b.turn - c.openedAt
          const note = typed[c.id]?.trim()
          if (!isOpen(c))
            return (
              <Box key={`c${c.id}`} flexShrink={0}>
                <Text dimColor strikethrough>T{c.id} {c.title} </Text>
                <Button key={`undo${c.id}`} label="undo" onPress={() => save($, old => patch(old, c.id, ({ closedAt, ...rest }) => rest))} />
              </Box>
            )
          const isOpenHere = opened[c.id] === true
          // The whole line is the toggle; ✎ marks a card holding an answer not yet sent.
          const row = (
            <Button key={`row${c.id}`} plain onPress={() => toggle(c.id)}>
              {isOpenHere ? '▾' : '▸'} <Text bold>T{c.id}</Text> {c.title} <Text dimColor>{age <= 0 ? 'now' : `${age}t`}{note ? ' ✎' : ''}</Text>
            </Button>
          )
          const rule = <Text dimColor>{'─'.repeat(width)}</Text>
          if (!isOpenHere)
            return (
              <Box key={`c${c.id}`} flexDirection="column" flexShrink={0}>
                {row}
                {rule}
              </Box>
            )
          return (
            <Box key={`c${c.id}`} flexDirection="column" flexShrink={0}>
              {row}
              {c.file && <Text dimColor>  {c.file}</Text>}
              {/* A bordered box, so the field reads as one to click and type in, not as text. */}
              <Box borderStyle="round" borderDimColor={!typed[c.id]} paddingX={1} marginY={1} flexShrink={0}>
                <Input key={`ans${c.id}`} rows={cardBox(c, layout)} placeholder="Answer, or ask about it…" value={typed[c.id] ?? ''} onInput={v => setDraft(c.id, v)} onSubmit={v => setDraft(c.id, v)} />
              </Box>
              <Box columnGap={2}>
                {/* Peel it off: a new session forked from this one, opening on the thread. Nothing runs here. */}
                <Button key={`fork${c.id}`} label="Fork" onPress={async press => {
                  const first = `Pick up open thread ${ref(c)} from where we left it.${note ? ` ${note}` : ''}`
                  const copied = await $.ui.copy({ text: `claude --resume ${await $.session.id()} --fork-session ${shq(first)}`, surface: press.surface })
                  $.ui.toast(copied.isCopied ? `Fork command for T${c.id} copied: paste it in a new terminal` : `Couldn't copy the fork command (${copied.reason})`)
                }} />
                {/* Written only when pressed, by the session that has the context, through the handoff skill. */}
                <Button key={`handoff${c.id}`} label="Handoff" onPress={() =>
                  queueSend($, `Use the handoff skill to write a handoff for just open thread ${ref(c)}, so a fresh session can pick it up cold, and copy it to the clipboard.${note ? ` My note on it: ${note}` : ''}`,
                    `a handoff for T${c.id}`, note ? [c.id] : [])} />
                {!c.file && (
                  <Button key={`promote${c.id}`} label="Promote" onPress={async () => {
                    await $.prompt.fill({ text: `Use the ideas skill to record this thread as an open question in docs/ideas/${slug(c.title)}.md: ${c.title}`, mode: 'insert' })
                    await save($, old => patch(old, c.id, x => ({ ...x, closedAt: old.turn })))
                  }} />
                )}
              </Box>
              <Box marginTop={1}>{rule}</Box>
            </Box>
          )
        })}
        {hidden > 0 && <Text dimColor>+{hidden} more</Text>}
        </Box>
        {/* The rail: always drawn and on screen below the list, Send in its bottom right corner. */}
        <Box flexShrink={0} height={RAIL} flexDirection="column">
          <Text dimColor>{'━'.repeat(width)}</Text>
          <Box columnGap={2}>
          <Text dimColor>{below ? '↓ more · ' : ''}{hint}</Text>
          <Box flexGrow={1} />
          {target !== null && !waiting && (
            <>
              <Button key="yes" hotkey="y" label={`yes T${target}`} onPress={() => quick(target, 'Yes')} />
              <Button key="no" hotkey="n" label={`no T${target}`} onPress={() => quick(target, 'No')} />
            </>
          )}
          {waiting ? (
            <Box columnGap={2}>
              <Text>Sending {waiting.what}…</Text>
              <Button key="undo-send" variant="primary" label="Undo" onPress={() => update($, pending, () => null)} />
            </Box>
          ) : answered.length > 0 && (
            <Box>
              <Button key="send" variant="primary" label={`Send ${answered.length} answer${answered.length === 1 ? '' : 's'}`} onPress={send} />
            </Box>
          )}
          </Box>
        </Box>
      </Box>
    )
  })
}
