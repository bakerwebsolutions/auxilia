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
// The page the pager shows: a card's id, or 0 for Submit; null, the first open card.
const page = atom({ plugin: 'threads', key: 'page' } as const, null as number | null)
const SUBMIT = 0

// The answer box, in a pane drawn inline (no fixed height): it grows with its text, 2 lines to 12.
const BOX_MIN = 2
const BOX_MAX = 12

/** Lines `text` wraps to in `w` cells. */
const linesOf = (text: string, w: number) => text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(1, w))), 0)

/** Lines the answer box takes for `text` in a pane `cols` wide: its wrapped lines and a spare one for the cursor. */
export function boxRows(text: string, cols: number, cap = BOX_MAX): number {
  // The field's width: the pane less the box's border and padding, and the Enter hint beside it while focused.
  return Math.min(cap, BOX_MAX, Math.max(BOX_MIN, linesOf(text, cols - 4 - 10) + 1))
}

const OPEN_TOOL = 'mcp__threads__open'
const CLOSE_TOOL = 'mcp__threads__close'
// Left to the engine's rule (behind ToolSearch), so the descriptions cost next to nothing per request.
const TOOLS: ToolSpec[] = [
  {
    name: 'open',
    description: 'Open a thread: a side question worth coming back to, phrased as the next question to ask. Same as a `+` line in a threads block; use one or the other. Answers with its id.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, file: { type: 'string', description: 'A file the thread lives in, if any' }, rec: { type: 'string', description: 'Your recommended answer, in one line' } }, required: ['title'] },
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
    '`+ <the thread, phrased as the next question to ask> | <optional file path> | rec: <your recommended answer, one line>` to open one, `- T<n>` to close one, `= T<n> <recommended answer>` to suggest one for an open thread that has none.',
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

type Delta = { add: { title: string; file?: string; rec?: string } } | { close: number } | { rec: { id: number; text: string } }

/** `<title> | <file> | rec: <answer>`, the file and the rec each optional; null without a title. */
export function parseAdd(text: string): { title: string; file?: string; rec?: string } | null {
  const [title = '', ...rest] = text.split('|').map(p => p.trim())
  if (!title) return null
  const at = rest.findIndex(p => /^rec:/i.test(p))
  const rec = at === -1 ? '' : rest.slice(at).join(' | ').replace(/^rec:\s*/i, '').trim()
  const file = (at === -1 ? rest : rest.slice(0, at)).find(p => p)
  return { title, ...(file ? { file } : {}), ...(rec ? { rec } : {}) }
}

/** The deltas of every ```threads block in `text`; a block with any malformed line is ignored whole. */
export function parseDeltas(text: string): Delta[] {
  const out: Delta[] = []
  for (const [, body = ''] of text.matchAll(/```threads[ \t]*\n([\s\S]*?)```/g)) {
    const block: Delta[] = []
    const ok = body.split('\n').every(raw => {
      const line = raw.trim()
      if (line === '') return true
      const add = /^\+\s*(.+)$/.exec(line)
      const parsed = add?.[1] ? parseAdd(add[1]) : null
      const close = /^-\s*T(\d+)$/i.exec(line)
      const rec = /^=\s*T(\d+)\s*:?\s+(\S.*)$/i.exec(line)
      if (parsed) block.push({ add: parsed })
      else if (close?.[1]) block.push({ close: Number(close[1]) })
      else if (rec?.[1] && rec[2]) block.push({ rec: { id: Number(rec[1]), text: rec[2].trim() } })
      else return false
      return true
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

function addCard(b: Board, title: string, file?: string, rec?: string): Board {
  const id = Math.max(0, ...b.cards.map(c => c.id)) + 1
  return { ...b, cards: [...b.cards, { id, title, ...(file ? { file } : {}), ...(rec ? { rec } : {}), openedAt: b.turn }] }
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

/** The pager's pages in order: the cards shown, then Submit. */
const pages = (b: Board) => [...visible(b).cards.map(c => c.id), SUBMIT]

/** The page to show: the one chosen while it still exists, else the first card (or Submit). */
const current = (order: readonly number[], chosen: number | null) => (chosen !== null && order.includes(chosen) ? chosen : order[0]!)

/** Turn to page `id`, the keys on its tab (or on Send), so the digits and y/n work straight away. */
async function go($: EngineInterface, id: number) {
  await update($, page, () => id)
  await $.ui.focus({ requestId: PANE, key: id === SUBMIT ? 'send' : `tab${id}` }).catch(() => undefined)
}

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
    const { title, file, rec } = e as unknown as { title?: string; file?: string; rec?: string }
    if (!title?.trim()) return { result: 'No title given; nothing opened.' }
    const b = await save($, old => ({ ...addCard({ ...old, turn: old.turn + 1 }, title.trim(), file?.trim() || undefined, rec?.trim() || undefined), turn: old.turn }))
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
    const add = parseAdd(text)
    if (!add) return { text: 'No thread given.' }
    const b = await save($, old => addCard(old, add.title, add.file, add.rec))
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
        if ('add' in d) nb = addCard(nb, d.add.title, d.add.file, d.add.rec)
        else if ('rec' in d) nb = patch(nb, d.rec.id, c => ({ ...c, rec: d.rec.text }))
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


  // Up and Down, where the engine sends them, step between pages; nothing else scrolls the pane,
  // whose tree is as tall as its body.
  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const b = await read($, board)
    if (e.origin.kind !== 'person' || !b) return next(e)
    if (!e.pointer && Math.abs(e.by) === 1) {
      const order = pages(b)
      const at = order.indexOf(current(order, await read($, page)))
      await go($, order[Math.min(order.length - 1, Math.max(0, at + e.by))]!)
    }
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const b = await read($, board)
    if (!b) return <Text dimColor>Loading…</Text>
    const { cards, hidden } = visible(b)
    const typed = await read($, drafts)
    const order = pages(b)
    const here = current(order, await read($, page))
    const waiting = await read($, pending)
    const cols = e.props.bodyColumns
    const width = Math.max(10, cols - 2)
    // Docked, the page fills the pane and the box takes the room left; inline, it is as short as it can be.
    const docked = e.props.placement !== 'inline'
    const avail = Math.max(12, Math.min(e.props.scroll.bodyRows, e.viewport?.rows ?? Infinity))
    const answered = b.cards.filter(c => isOpen(c) && typed[c.id]?.trim())
    const ref = (c: Card) => `T${c.id} (${c.title}${c.file ? `, file ${c.file}` : ''})`
    const setDraft = (id: number, text: string) => update($, drafts, d => ({ ...d, [id]: text }))
    // The page after `id`: the next card, then Submit.
    const after = (id: number) => order[Math.min(order.length - 1, order.indexOf(id) + 1)]!
    const answerAndGo = async (id: number, text: string) => {
      await setDraft(id, text)
      await go($, after(id))
    }

    // The strip: a tab per card (its digit jumps to it, ✎ once answered), then Submit.
    const strip = (
      <Box columnGap={1} flexWrap="wrap" flexShrink={0}>
        {cards.map((c, i) => (
          <Button key={`tab${c.id}`} plain hotkey={String(i + 1)} dimColor={c.id !== here} onPress={() => (c.id === here && isOpen(c) ? $.ui.focus({ requestId: PANE, key: `ans${c.id}` }).catch(() => undefined) : go($, c.id))}>
            <Text weight={c.id === here ? 'bold' : 'regular'} inverse={c.id === here} strikethrough={!isOpen(c)}>T{c.id}{typed[c.id]?.trim() ? '✎' : ''}</Text>
          </Button>
        ))}
        <Button key="tab-submit" plain hotkey="s" dimColor={here !== SUBMIT} onPress={() => go($, SUBMIT)}>
          <Text weight={here === SUBMIT ? 'bold' : 'regular'} inverse={here === SUBMIT}>Submit{answered.length ? ` (${answered.length})` : ''}</Text>
        </Button>
        {hidden > 0 && <Text dimColor>+{hidden} more</Text>}
      </Box>
    )
    const stripLines = Math.max(1, Math.ceil((cards.length * 7 + 14) / Math.max(1, cols)))
    const rule = <Text dimColor>{'─'.repeat(width)}</Text>
    const footer = waiting ? (
      <Box columnGap={2} flexShrink={0}>
        <Text>Sending {waiting.what}…</Text>
        <Button key="undo-send" variant="primary" label="Undo" onPress={() => update($, pending, () => null)} />
      </Box>
    ) : (
      <Text dimColor>{e.props.isFocused ? `1–${Math.max(1, cards.length)} thread · s submit · ⏎ on a tab: type` : 'click here for the keys'}</Text>
    )
    const frame = (body: unknown) => (
      <Box flexDirection="column" {...(docked ? { height: avail } : {})}>
        {strip}
        {rule}
        <Box flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">{body as never}</Box>
        {footer}
      </Box>
    )

    if (here === SUBMIT) {
      const open = cards.filter(isOpen)
      const bare = open.filter(c => !c.rec)
      const send = () =>
        queueSend($, `On open threads:\n${answered.map(c => `T${c.id} (${c.title}): ${typed[c.id]!.trim()}`).join('\n')}`,
          `${answered.length} answer${answered.length === 1 ? '' : 's'}`, answered.map(c => c.id))
      return frame(
        <Box flexDirection="column">
          {open.length === 0 && <Text dimColor>No open threads. /t &lt;text&gt; adds one.</Text>}
          {answered.map(c => (
            <Box key={`sum${c.id}`} flexDirection="column" flexShrink={0} marginBottom={1}>
              <Text><Text bold>T{c.id}</Text> {c.title}</Text>
              <Text>  → {typed[c.id]!.trim()}</Text>
            </Box>
          ))}
          {open.length > 0 && answered.length < open.length && (
            <Text dimColor>{open.length - answered.length} not answered: {answered.length ? 'they stay open.' : 'type into a thread, or press y or n on it.'}</Text>
          )}
          <Box columnGap={2} marginTop={1} flexShrink={0}>
            {answered.length > 0 && !waiting && (
              <Button key="send" variant="primary" label={`Send ${answered.length} answer${answered.length === 1 ? '' : 's'}`} onPress={send} />
            )}
            {/* Only threads opened before suggestions existed lack one: ask the session that has the context, once. */}
            {bare.length > 0 && !waiting && (
              <Button key="suggest" label={`Ask Claude to suggest answers (${bare.length})`} onPress={() =>
                queueSend($, `For each of these open threads, suggest the answer you'd recommend, as a \`= T<n> <recommended answer>\` line in a threads block at the end of your reply: ${bare.map(ref).join('; ')}`,
                  `a request for ${bare.length} suggestion${bare.length === 1 ? '' : 's'}`, [])} />
            )}
          </Box>
        </Box>,
      )
    }

    const c = cards.find(x => x.id === here)!
    const age = b.turn - c.openedAt
    const note = typed[c.id]?.trim()
    if (!isOpen(c))
      return frame(
        <Box flexDirection="column">
          <Text dimColor strikethrough>T{c.id} {c.title}</Text>
          <Text dimColor>Claude closed this thread.</Text>
          <Box marginTop={1}>
            <Button key={`undo${c.id}`} label="Undo" onPress={() => save($, old => patch(old, c.id, ({ closedAt, ...rest }) => rest))} />
          </Box>
        </Box>,
      )
    const recLines = c.rec ? linesOf(`Suggested: ${c.rec}  u: use it`, width) : 0
    // strip, rule, title, age line, suggestion, the box's margin and border, actions and its margin, footer.
    const used = stripLines + 1 + linesOf(`T${c.id} ${c.title}`, width) + 1 + recLines + 3 + 2 + 1
    const rows = docked ? Math.max(BOX_MIN, avail - used) : boxRows(typed[c.id] ?? '', cols)
    return frame(
      <Box flexDirection="column">
        <Text><Text bold>T{c.id}</Text> {c.title}</Text>
        <Text dimColor>{age <= 0 ? 'opened now' : `opened ${age} turn${age === 1 ? '' : 's'} ago`}{c.file ? ` · ${c.file}` : ''}</Text>
        {!!c.rec && (
          <Box columnGap={2} flexShrink={0}>
            <Text><Text dimColor>Suggested:</Text> {c.rec}</Text>
            <Button key={`use${c.id}`} plain hotkey="u" label="use it" onPress={() => answerAndGo(c.id, c.rec!)} />
          </Box>
        )}
        {/* A bordered box, so the field reads as one to click and type in; Enter keeps it and moves on. */}
        <Box borderStyle="round" borderDimColor={!note} paddingX={1} marginTop={1} flexShrink={0}>
          <Input key={`ans${c.id}`} rows={rows} placeholder="Answer, or ask about it…" value={typed[c.id] ?? ''} onInput={v => setDraft(c.id, v)} onSubmit={v => answerAndGo(c.id, v)} />
        </Box>
        <Box columnGap={2} marginTop={1} flexShrink={0}>
          <Button key={`yes${c.id}`} plain hotkey="y" label="Yes" onPress={() => answerAndGo(c.id, 'Yes')} />
          <Button key={`no${c.id}`} plain hotkey="n" label="No" onPress={() => answerAndGo(c.id, 'No')} />
          <Box flexGrow={1} />
          {/* Peel it off: a new session forked from this one, opening on the thread. Nothing runs here. */}
          <Button key={`fork${c.id}`} label="Fork" onPress={async press => {
            const opener = `Pick up open thread ${ref(c)} from where we left it.${note ? ` ${note}` : ''}`
            const copied = await $.ui.copy({ text: `claude --resume ${await $.session.id()} --fork-session ${shq(opener)}`, surface: press.surface })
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
      </Box>,
    )
  })
}
