import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ToolSpec } from 'claude-code'

import type { Board, Card } from '../types'

const PANE = 'threads'
const CAP = 7
// Change the tag when Board's fields change: an older stored shape reads as null.
const board = atom({ plugin: 'threads', key: 'board' } as const, null, { shape: 'board-1' })
const briefed = atom({ plugin: 'threads', key: 'briefed' } as const, false)
// Answers typed into cards and not yet sent, by card id.
const drafts = atom({ plugin: 'threads', key: 'drafts' } as const, {} as Record<string, string>)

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
  const open = b.cards.filter(isOpen)
  const running = open.filter(c => c.branch && c.branch.result === undefined).length
  $.ui.status(open.length ? `${open.length} open${running ? ` · ${running} branch` : ''}` : undefined)
  return b
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 't', description: 'Threads: /t <text> adds a card, /t alone opens the pane', argumentHint: '[thread | file]' })
    await Promise.all(TOOLS.map(tool => $.tool.register(tool).catch(() => undefined)))
    const stored = (await $.store.get(`board:${e.cwd}`)) as Board | undefined
    await update($, board, old => (old?.root === e.cwd ? old : stored ?? { root: e.cwd, turn: 0, cards: [] }))
    await save($, b => b)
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
    if (e.agentId) {
      const result = e.answer.slice(0, 8000)
      const b = await read($, board)
      if (b?.cards.some(c => c.branch?.agentId === e.agentId)) {
        await save($, old => ({ ...old, cards: old.cards.map(c => (c.branch?.agentId === e.agentId ? { ...c, branch: { agentId: e.agentId!, result } } : c)) }))
        $.ui.toast('A thread branch has a result ready')
      }
      return next(e)
    }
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

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    const b = await read($, board)
    if (!b) return <Text dimColor>Loading…</Text>
    const { cards, hidden } = visible(b)
    const viewing = e.props.view?.agentId
    const close = (id: number) => save($, old => patch(old, id, c => ({ ...c, closedAt: old.turn })))
    const fill = (text: string) => $.prompt.fill({ text, mode: 'insert' })
    const typed = await read($, drafts)
    const answered = b.cards.filter(c => isOpen(c) && typed[c.id]?.trim())
    const setDraft = (id: number, text: string) => update($, drafts, d => ({ ...d, [id]: text }))
    // Only the cards with an answer go; the rest stay as they are. Cards stay open: Claude closes what's settled.
    const send = async () => {
      const lines = answered.map(c => `T${c.id} (${c.title}): ${typed[c.id]!.trim()}`)
      await $.prompt.submit({ text: `My answers on open threads:\n${lines.join('\n')}`, asUser: true })
      await update($, drafts, d => Object.fromEntries(Object.entries(d).filter(([id]) => !answered.some(c => String(c.id) === id))))
    }
    return (
      <Box flexDirection="column">
        {answered.length > 0 && (
          <Box marginBottom={1}>
            <Button key="send" variant="primary" label={`Send ${answered.length} answer${answered.length === 1 ? '' : 's'}`} onPress={send} />
          </Box>
        )}
        {cards.length === 0 && <Text dimColor>No open threads. /t &lt;text&gt; adds one.</Text>}
        {cards.map(c => {
          const age = b.turn - c.openedAt
          const done = c.branch?.result !== undefined
          if (!isOpen(c))
            return (
              <Box key={`c${c.id}`}>
                <Text dimColor strikethrough>T{c.id} {c.title} </Text>
                <Button key={`undo${c.id}`} label="undo" onPress={() => save($, old => patch(old, c.id, ({ closedAt, ...rest }) => rest))} />
              </Box>
            )
          return (
            <Box key={`c${c.id}`} flexDirection="column" marginBottom={2}>
              <Text>
                <Text bold>T{c.id}</Text> {c.title} <Text dimColor>{age <= 0 ? 'now' : `${age}t`}{done ? ' · result ready' : c.branch ? ' · branch running' : ''}</Text>
              </Text>
              {c.file && <Text dimColor>{c.file}</Text>}
              {/* A bordered box, so the field reads as one to click and type in, not as text. */}
              <Box borderStyle="round" borderDimColor={!typed[c.id]} paddingX={1} marginY={1}>
                <Input key={`ans${c.id}`} placeholder="Type an answer…" value={typed[c.id] ?? ''} onInput={v => setDraft(c.id, v)} onSubmit={v => setDraft(c.id, v)} />
              </Box>
              <Box columnGap={2}>
                <Button key={`here${c.id}`} label="Here" onPress={() => fill(label(c))} />
                {!c.file && (
                  <Button key={`promote${c.id}`} label="Promote" onPress={async () => {
                    await fill(`Use the ideas skill to record this thread as an open question in docs/ideas/${slug(c.title)}.md: ${c.title}`)
                    await close(c.id)
                  }} />
                )}
                {c.file && done && (
                  <Button key={`promote${c.id}`} label="Promote" variant="primary" onPress={async () => {
                    await fill(`Record this result of the branch on "${c.title}" in ${c.file}:\n\n${c.branch!.result}`)
                    await close(c.id)
                  }} />
                )}
                {c.file && !c.branch && (
                  <Button key={`branch${c.id}`} label="Branch" onPress={async () => {
                    const { agentId } = await $.agent.spawn({
                      description: `Thread T${c.id}`,
                      prompt: `Read ${c.file} first. Then work on this open thread, and end with a short result fit to record in that file:\n\n${c.title}`,
                    })
                    if (!agentId) return
                    await save($, old => patch(old, c.id, x => ({ ...x, branch: { agentId } })))
                    const shown = await $.ui.view({ agentId })
                    if (shown.deny) $.ui.toast(`Branch T${c.id} started; switch to it from the tasks list (${shown.deny})`)
                  }} />
                )}
                {c.branch && (
                  <Button key={`view${c.id}`} label={viewing === c.branch.agentId ? 'Back' : 'View'} onPress={() => $.ui.view(viewing === c.branch!.agentId ? {} : { agentId: c.branch!.agentId })} />
                )}
                <Button key={`done${c.id}`} label="✓" onPress={() => close(c.id)} />
              </Box>
            </Box>
          )
        })}
        {hidden > 0 && <Text dimColor>+{hidden} more</Text>}
      </Box>
    )
  })
}
