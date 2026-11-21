import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const ROOT = '/work/alpha'
const PANE = {
  plugin: 'threads',
  component: 'Pane',
  requestId: 'threads',
  props: {
    title: 'Threads',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

/** The engine beneath the plugin; returns what it saw, and the clock. */
function engine(on: On, store: Record<string, unknown> = {}, messages: { role: 'user' | 'assistant'; text: string }[] = []) {
  const seen = { fills: [] as string[], copies: [] as string[], status: undefined as string | undefined, toasts: [] as string[], contexts: [] as string[][], submits: [] as string[] }
  // The store in memory, held in `store` itself so a test reads what was written.
  on('store.get', (_, e) => ({ value: store[e.key] }))
  on('store.set', (_, e) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  const clock = mock.clock(on, { now: 1_000 })
  on('session.id', () => ({ value: 'sess-1' }))
  on('ui.copy', (_, e) => {
    seen.copies.push(e.text)
    return { value: { isCopied: true } }
  })
  on('ui.status', (_, e) => {
    seen.status = e.text
    return { value: undefined }
  })
  const session = mock.session(on)
  on('session.messages', () => ({ value: messages.map(m => ({ ...m, toolUses: [] })) }))
  on('ui.toast', (_, e) => {
    seen.toasts.push(JSON.stringify(e))
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 't' } }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__threads__${e.name}` } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => {
    seen.contexts.push([...(e.context ?? [])])
    seen.submits.push(e.text)
    return { text: e.text }
  })
  on('prompt.fill', (_, e) => {
    seen.fills.push(e.text)
    return { isFilled: true }
  })
  return { seen, session, clock }
}

const answer = (text: string) => ({ answer: text, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' as const })
const block = (...lines: string[]) => `Some reply.\n\n\`\`\`threads\n${lines.join('\n')}\n\`\`\`\n`

/** A card's tab in the strip. */
const tab = (ui: any, id: number) => ui.find({ type: 'Button', key: `tab${id}`, in: 'pager' })
/** Some text on the page showing, by its words. */
const text = async (ui: any, re: RegExp) => (await ui.find({ type: 'Text', text: re, in: 'pager' }).catch(() => undefined) ?? await ui.find({ type: 'Text', text: re }))?.text as string | undefined
/** Keys pressed while the pager holds the focus: a name (`left`), a character, or several typed. */
const key = (ui: any, k: string, mods: object = {}) => ui.key({ key: k, in: 'pager', ...mods })
const typeIn = async (ui: any, s: string) => {
  for (const ch of s) await key(ui, ch)
}

async function start($: any, cwd = ROOT) {
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })
}
const run = ($: any, args: string) => $.command.run({ command: 't', args, origin: { kind: 'user' }, presentation: {} } as any)

test('deltas: + adds cards with ids, - closes one, a malformed block is ignored', async ($, on) => {
  const { seen } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Should the cache key include the locale? | src/cache.ts', '+ Is retry needed on 429?')))
  await $.turn.complete(answer(block('- T1')))
  await $.turn.complete(answer(block('+ fine line', 'this line is junk')))
  await $.turn.complete(answer('```threads\n+ unclosed fence'))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await tab(ui, 2)).toBeDefined()
  expect(await text(ui, /Is retry needed on 429\?/)).toBeDefined()
  expect(await tab(ui, 1)).toBeUndefined()
  expect(await tab(ui, 3)).toBeUndefined()
  await ui.unmount()

  await $.prompt.submit({ text: 'next' } as any)
  expect(seen.contexts.at(-1)).toEqual(['Open threads (close one with `- T<n>` in a threads block): T2 = Is retry needed on 429?'])
})

test('← and → turn the pages, through Submit, and stop at either end', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Newest first: T2, T1, Submit.
  await key(ui, 'left')
  expect(await text(ui, /Second\?/)).toBeDefined()
  await key(ui, 'right')
  expect(await text(ui, /First\?/)).toBeDefined()
  await key(ui, 'right')
  expect(await text(ui, /not answered/)).toBeDefined()
  await key(ui, 'right')
  expect(await text(ui, /not answered/)).toBeDefined()
  await key(ui, '1')
  expect(await text(ui, /Second\?/)).toBeDefined()
  await key(ui, 's')
  expect(await text(ui, /not answered/)).toBeDefined()
  await ui.press({ key: 'tab1' })
  expect(await text(ui, /First\?/)).toBeDefined()
  await ui.unmount()
})

test('a thread opens with Claude\'s suggested answer; = T<n> adds one later; u uses it', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Lock the queue? | src/queue.ts | rec: yes, two workers race on it', '+ Rename the flag?')))
  await $.turn.complete(answer(block('= T2 keep it, scripts use it')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await text(ui, /keep it, scripts use it/)).toBeDefined()
  await key(ui, 'right')
  expect(await text(ui, /src\/queue.ts/)).toBe('opened 1 turn ago · src/queue.ts')
  expect(await text(ui, /two workers race/)).toContain('yes, two workers race on it')
  await key(ui, 'u')
  // Used as the answer, and on to the next page: Submit.
  expect((await ui.find({ type: 'Button', key: 'send', in: 'pager' }))?.text).toBe('Send 1 answer (⏎)')
  expect(await text(ui, /→ yes, two workers/)).toBeDefined()
  await ui.unmount()
})

test('a card the model closed shows struck for one turn, with undo', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Alpha question')))
  await $.turn.complete(answer(block('- T1')))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await text(ui, /Alpha question/)).toContain('T1')
    expect(await ui.find({ type: 'Button', key: 'undo1', in: 'pager' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 'z')
  expect(await text(ui, /Press Enter to answer/)).toBeDefined()
  await ui.unmount()
})

test('a prompt starting with ids expands each to its card text', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Why is the build slow? | docs/build.md', '+ Rename the flag?')))
  const r = await $.prompt.submit({ text: 'T1 go, T2 later, T9 unknown' } as any)
  expect(r.text).toBe('T1 (Why is the build slow?, file docs/build.md) go, T2 (Rename the flag?) later, T9 unknown')
  const plain = await $.prompt.submit({ text: 'what about T1?' } as any)
  expect(plain.text).toBe('what about T1?')
})

test('/t adds a card by hand; /t alone opens the pane', async ($, on) => {
  engine(on)
  await start($)
  const added = await run($, 'Check the log rotation | ops/logrotate.conf')
  expect(added.text).toBe('Thread T1 added: Check the log rotation (ops/logrotate.conf)')
  const opened = await run($, '')
  expect(opened.text).toBe('Threads pane opened.')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await text(ui, /ops\/logrotate.conf/)).toBe('opened now · ops/logrotate.conf')
  await ui.unmount()
})

test('the strip holds at most 7 cards, newest first, each a digit away, then Submit', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 9; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await tab(ui, 9))?.text).toContain('1:T9')
  expect((await tab(ui, 3))?.text).toContain('7:T3')
  expect(await tab(ui, 2)).toBeUndefined()
  expect(await text(ui, /^\+2 more$/)).toBe('+2 more')
  expect(await text(ui, /opened now/)).toBeDefined()
  await key(ui, '7')
  expect(await text(ui, /Question 3/)).toBeDefined()
  expect(await text(ui, /opened/)).toBe('opened 6 turns ago')
  await ui.unmount()
})

test('the store is keyed by project root', async ($, on) => {
  const other = { root: '/work/beta', turn: 4, cards: [{ id: 1, title: 'Beta only', openedAt: 1 }] }
  const store: Record<string, unknown> = { 'board:/work/beta': other }
  const { seen } = engine(on, store)
  await start($, ROOT)
  await run($, 'Alpha only')
  expect(store['board:/work/beta']).toEqual(other)
  expect(JSON.stringify(store[`board:${ROOT}`])).toContain('Alpha only')
  expect(seen.status).toBe('1 open')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await text(ui, /Beta only/)).toBeUndefined()
  await ui.unmount()
})

test('a card reloads from the store in a new session of the same project', async ($, on) => {
  engine(on, { [`board:${ROOT}`]: { root: ROOT, turn: 2, cards: [{ id: 4, title: 'Kept across sessions', openedAt: 1 }] } })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await tab(ui, 4)).toBeDefined()
  expect(await text(ui, /Kept across/)).toBeDefined()
  await ui.unmount()
})

const briefs = (seen: { contexts: string[][] }) => seen.contexts.flat().filter(n => n.includes('threads plugin is now on')).length

const UNDER_WAY = [
  { role: 'user' as const, text: 'Why is the build slow?' },
  { role: 'assistant' as const, text: 'Because of X.\n\nOpen threads:\n- T1 Should we cache deps?\n- T2 Is CI on the old runner?' },
]

test('a chat already under way is briefed beside its first prompt, once', async ($, on) => {
  const { seen } = engine(on, {}, UNDER_WAY)
  await start($)
  await $.prompt.submit({ text: 'go on' } as any)
  expect(briefs(seen)).toBe(1)
  expect(seen.contexts[0]?.[0]).toContain('```threads')
  expect(seen.contexts[0]?.[0]).toContain('earlier replies listed')

  // A reload runs session.start again: still no second brief.
  await start($)
  await $.prompt.submit({ text: 'and then' } as any)
  expect(briefs(seen)).toBe(1)

  await $.turn.complete(answer(block('+ Should we cache deps?', '+ Is CI on the old runner?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await tab(ui, 1)).toBeDefined()
  expect(await tab(ui, 2)).toBeDefined()
  expect(await text(ui, /old runner/)).toBeDefined()
  await ui.unmount()
})

test('a new chat is not briefed, and with no open cards nothing rides beside the prompt', async ($, on) => {
  const { seen } = engine(on)
  await start($)
  await $.prompt.submit({ text: 'hello' } as any)
  expect(seen.contexts).toEqual([[]])
})

test('a chat that already uses threads blocks is not briefed', async ($, on) => {
  const { seen } = engine(on, {}, [...UNDER_WAY, { role: 'assistant', text: block('+ Already known') }])
  await start($)
  await $.prompt.submit({ text: 'hi' } as any)
  expect(briefs(seen)).toBe(0)
})

test('turned on mid-chat with no session.start: the first prompt briefs it', async ($, on) => {
  const { seen } = engine(on, {}, UNDER_WAY)
  await $.prompt.submit({ text: 'carry on' } as any)
  expect(briefs(seen)).toBe(1)
})

test('the open and close tools do what the block does, with no permission prompt', async ($, on) => {
  engine(on)
  await start($)
  const opened = await $.tool.call({ tool: 'mcp__threads__open', title: 'Do we need a lock here?', file: 'src/lock.ts', rec: 'yes' } as any)
  expect(opened.text ?? JSON.stringify(opened)).toContain('Opened T1.')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await text(ui, /opened now/)).toContain('src/lock.ts')
  expect(await ui.find({ type: 'Button', key: 'use1', in: 'pager' })).toBeDefined()

  const missing = await $.tool.call({ tool: 'mcp__threads__close', id: 'T9' } as any)
  expect(missing.text ?? JSON.stringify(missing)).toContain('No open thread T9.')
  await $.tool.call({ tool: 'mcp__threads__close', id: 'T1' } as any)
  expect(await ui.find({ type: 'Button', key: 'undo1', in: 'pager' })).toBeDefined()
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1', in: 'pager' })).toBeDefined()
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1', in: 'pager' })).toBeUndefined()
  await ui.unmount()
})

test('y and n answer the page and turn to the next; Enter types, Enter again keeps it', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?', '+ Third?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Newest first: T3, T2, T1, Submit.
  await key(ui, 'y')
  expect(await text(ui, /Second\?/)).toBeDefined()
  await key(ui, 'n')
  expect(await text(ui, /First\?/)).toBeDefined()
  await key(ui, 'return')
  expect(await text(ui, /keep & next/)).toBeDefined()
  // While typing, y and ← are text and the cursor, not answers and pages.
  await typeIn(ui, 'Only on Fridys')
  await key(ui, 'left')
  await key(ui, 'left')
  await typeIn(ui, 'a')
  await key(ui, 'return')
  expect((await ui.find({ type: 'Button', key: 'send', in: 'pager' }))?.text).toBe('Send 3 answers (⏎)')
  expect(await text(ui, /→ Yes/)).toBeDefined()
  expect(await text(ui, /→ No/)).toBeDefined()
  expect(await text(ui, /→ Only on Fridays/)).toBeDefined()
  expect((await tab(ui, 3))?.text).toContain('✎')
  expect((await ui.find({ type: 'Button', key: 'tab-submit', in: 'pager' }))?.text).toContain('Submit (3)')
  await ui.unmount()
})

test('the text box: backspace, a new line with shift+Enter, Tab stops typing and keeps the draft', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Why?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 'return')
  await typeIn(ui, 'onee')
  await key(ui, 'backspace')
  await key(ui, 'return', { shift: true })
  await key(ui, 'two words', {})
  await key(ui, 'tab')
  expect(await text(ui, /⏎ type/)).toBeDefined()
  await key(ui, 's')
  expect(await text(ui, /→ one/)).toBe('  → one\ntwo words')
  await ui.unmount()
})

test('answers typed into a few cards go in one message after the undo window', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?', '+ Ship Friday?', '+ Keep the old API?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 's')
  expect(await ui.find({ type: 'Button', key: 'send', in: 'pager' })).toBeUndefined()
  expect(await text(ui, /not answered/)).toContain('3 not answered')
  await key(ui, '3')
  await key(ui, 'return')
  await typeIn(ui, 'Postgres')
  await key(ui, 'return')
  await key(ui, '1')
  await key(ui, 'return')
  await typeIn(ui, 'Why not keep it?')
  await key(ui, 'tab')
  await key(ui, 's')
  expect(await text(ui, /not answered/)).toBe('1 not answered: they stay open.')
  await key(ui, 'return')
  expect(await text(ui, /Sending/)).toBe('Sending 2 answers…')
  await clock.advance(4_000)
  expect(seen.submits).toEqual([])
  await clock.advance(1_000)
  expect(seen.submits).toEqual(['On open threads:\nT1 (Which DB?): Postgres\nT3 (Keep the old API?): Why not keep it?'])
  expect(await ui.find({ type: 'Button', key: 'send', in: 'pager' })).toBeUndefined()
  await ui.unmount()
})

test('Undo inside the window sends nothing and keeps the drafts', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await key(ui, 'y')
  await key(ui, 'return')
  await key(ui, 'z')
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  expect((await ui.find({ type: 'Button', key: 'send', in: 'pager' }))?.text).toBe('Send 1 answer (⏎)')
  await ui.press({ key: 'send' })
  await ui.press({ key: 'undo-send' })
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  await ui.unmount()
})

test('threads with no suggestion: Submit asks Claude for them, through the undo window', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Old one?', '+ New one? | rec: do it')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 's')
  expect((await ui.find({ type: 'Button', key: 'suggest', in: 'pager' }))?.text).toBe('Ask Claude to suggest answers (1)')
  await key(ui, 'a')
  expect(await text(ui, /Sending/)).toBe('Sending a request for 1 suggestion…')
  await clock.advance(5_000)
  expect(seen.submits[0]).toContain('`= T<n> <recommended answer>`')
  expect(seen.submits[0]).toContain('T1 (Old one?)')
  expect(seen.submits[0]).not.toContain('New one')
  await ui.unmount()
})

test('f copies a command that forks this session onto the thread; nothing is sent', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block("+ What's the retry policy? | src/retry.ts")))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 'return')
  await typeIn(ui, 'try backoff')
  await key(ui, 'tab')
  await key(ui, 'f')
  expect(seen.copies).toEqual([`claude --resume sess-1 --fork-session 'Pick up open thread T1 (What'\\''s the retry policy?, file src/retry.ts) from where we left it. try backoff'`])
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  await ui.unmount()
})

test('h asks for the handoff only when pressed, through the undo window; p promotes', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Migrate the queue? | docs/queue.md', '+ Is this worth an idea?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await key(ui, 'right')
  await key(ui, 'h')
  expect(await text(ui, /Sending/)).toBe('Sending a handoff for T1…')
  await clock.advance(5_000)
  expect(seen.submits).toEqual(['Use the handoff skill to write a handoff for just open thread T1 (Migrate the queue?, file docs/queue.md), so a fresh session can pick it up cold, and copy it to the clipboard.'])
  await key(ui, '1')
  await key(ui, 'p')
  expect(seen.fills).toEqual(['Use the ideas skill to record this thread as an open question in docs/ideas/is-this-worth-an-idea.md: Is this worth an idea?'])
  await ui.unmount()
})

test('a surface with no Client says where the pager draws', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await text(ui, /terminal and the desktop app/)).toBeDefined()
  await ui.unmount()
})
