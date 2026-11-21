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

/** A card's line (a Button while open) or a struck card's Text, by its words. */
const card = async (ui: any, text: RegExp) => (await ui.find({ type: 'Button', text })) ?? (await ui.find({ type: 'Text', text }))

async function start($: any, cwd = ROOT) {
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })
}

test('deltas: + adds cards with ids, - closes one, a malformed block is ignored', async ($, on) => {
  const { seen } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Should the cache key include the locale? | src/cache.ts', '+ Is retry needed on 429?')))
  await $.turn.complete(answer(block('- T1')))
  await $.turn.complete(answer(block('+ fine line', 'this line is junk')))
  await $.turn.complete(answer('```threads\n+ unclosed fence'))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await card(ui, /T2/))?.text).toContain('Is retry needed on 429?')
  expect(await card(ui, /fine line/)).toBeUndefined()
  expect(await card(ui, /unclosed/)).toBeUndefined()
  // T1 closed two turns ago: past its one struck turn, so gone.
  expect(await card(ui, /cache key/)).toBeUndefined()
  await ui.unmount()

  // The model reads the open cards beside the next prompt, the prompt itself unchanged.
  await $.prompt.submit({ text: 'next' } as any)
  expect(seen.contexts.at(-1)).toEqual(['Open threads (close one with `- T<n>` in a threads block): T2 = Is retry needed on 429?'])
})

test('a card the model closed shows struck for one turn, with undo', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Alpha question')))
  await $.turn.complete(answer(block('- T1')))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await card(ui, /Alpha question/))?.text).toContain('T1')
    expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'undo1' })
  expect(await ui.find({ type: 'Button', key: 'row1' })).toBeDefined()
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
  const { seen } = engine(on)
  await start($)
  const added = await $.command.run({ command: 't', args: 'Check the log rotation | ops/logrotate.conf', origin: { kind: 'user' }, presentation: {} } as any)
  expect(added.text).toBe('Thread T1 added: Check the log rotation (ops/logrotate.conf)')
  const opened = await $.command.run({ command: 't', args: '', origin: { kind: 'user' }, presentation: {} } as any)
  expect(opened.text).toBe('Threads pane opened.')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /ops\/logrotate.conf/ })).toBeUndefined()
  await ui.press({ key: 'row1' })
  expect((await ui.find({ type: 'Text', text: /ops\/logrotate.conf/ }))?.text).toContain('ops/logrotate.conf')
  for (const gone of ['here1', 'branch1', 'done1']) expect(await ui.find({ type: 'Button', key: gone })).toBeUndefined()
  await ui.unmount()
})

test('the pane shows at most 7 cards, newest first, each with its age in turns', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 9; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await card(ui, /Question 9/))?.text).toContain('now')
  expect((await card(ui, /Question 3/))?.text).toContain('6t')
  expect(await card(ui, /Question 2/)).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /more/ }))?.text).toBe('+2 more')
  await ui.unmount()
})

test('the store is keyed by project root', async ($, on) => {
  const other = { root: '/work/beta', turn: 4, cards: [{ id: 1, title: 'Beta only', openedAt: 1 }] }
  const store: Record<string, unknown> = { 'board:/work/beta': other }
  const { seen } = engine(on, store)
  await start($, ROOT)
  await $.command.run({ command: 't', args: 'Alpha only', origin: { kind: 'user' }, presentation: {} } as any)
  expect(store['board:/work/beta']).toEqual(other)
  expect(JSON.stringify(store[`board:${ROOT}`])).toContain('Alpha only')
  expect(seen.status).toBe('1 open')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await card(ui, /Beta only/)).toBeUndefined()
  await ui.unmount()
})

test('a card reloads from the store in a new session of the same project', async ($, on) => {
  engine(on, { [`board:${ROOT}`]: { root: ROOT, turn: 2, cards: [{ id: 4, title: 'Kept across sessions', openedAt: 1 }] } })
  await start($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await card(ui, /Kept across/))?.text).toContain('T4')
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
  expect((await card(ui, /cache deps/))?.text).toContain('T1')
  expect((await card(ui, /old runner/))?.text).toContain('T2')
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
  const opened = await $.tool.call({ tool: 'mcp__threads__open', title: 'Do we need a lock here?', file: 'src/lock.ts' } as any)
  expect(opened.text ?? JSON.stringify(opened)).toContain('Opened T1.')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await card(ui, /lock here/))?.text).toContain('now')

  const missing = await $.tool.call({ tool: 'mcp__threads__close', id: 'T9' } as any)
  expect(missing.text ?? JSON.stringify(missing)).toContain('No open thread T9.')
  await $.tool.call({ tool: 'mcp__threads__close', id: 'T1' } as any)
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
  // Struck through for the turn after this one, as a block's close is.
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeUndefined()
  await ui.unmount()
})

test('answers typed into a few cards go in one message after the undo window; Send counts only those', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?', '+ Ship Friday?', '+ Keep the old API?')))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row1' })
  await ui.press({ key: 'row3' })
  await ui.input({ key: 'ans1', text: 'Postgres', kind: 'change' })
  await ui.input({ key: 'ans3', text: 'Why not keep it?' })
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 2 answers')
  await ui.press({ key: 'send' })
  expect((await ui.find({ type: 'Text', text: /Sending/ }))?.text).toBe('Sending 2 answers…')
  await clock.advance(4_000)
  expect(seen.submits).toEqual([])
  await clock.advance(1_000)
  expect(seen.submits).toEqual(['On open threads:\nT1 (Which DB?): Postgres\nT3 (Keep the old API?): Why not keep it?'])
  // Sent drafts are cleared; every card stays open for Claude to close.
  expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'fork1' })).toBeDefined()
  await ui.unmount()
})

test('Undo inside the window sends nothing and keeps the drafts', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'row1' })
  await ui.input({ key: 'ans1', text: 'Postgres', kind: 'change' })
  await ui.press({ key: 'send' })
  await ui.press({ key: 'undo-send' })
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 1 answer')
  await ui.unmount()
})

test('Fork copies a command that forks this session onto the thread; nothing is sent', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block("+ What's the retry policy? | src/retry.ts")))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row1' })
  await ui.input({ key: 'ans1', text: 'try backoff', kind: 'change' })
  await ui.press({ key: 'fork1' })
  expect(seen.copies).toEqual([`claude --resume sess-1 --fork-session 'Pick up open thread T1 (What'\\''s the retry policy?, file src/retry.ts) from where we left it. try backoff'`])
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  await ui.unmount()
})

test('Handoff asks for the handoff only when pressed, through the undo window', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Migrate the queue? | docs/queue.md')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row1' })
  await ui.press({ key: 'handoff1' })
  expect((await ui.find({ type: 'Text', text: /Sending/ }))?.text).toBe('Sending a handoff for T1…')
  await clock.advance(5_000)
  expect(seen.submits).toEqual(['Use the handoff skill to write a handoff for just open thread T1 (Migrate the queue?, file docs/queue.md), so a fresh session can pick it up cold, and copy it to the clipboard.'])
  await ui.unmount()
})

test('cards start as one line; the chevron line expands one, and a typed card shows ✎ when collapsed', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?')))
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Button', key: 'row2' }))?.text).toMatch(/^▸ T2 Second\?/)
    expect(await ui.find({ type: 'Input', key: 'ans2' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'fork2' })).toBeUndefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row2' })
  expect((await ui.find({ type: 'Button', key: 'row2' }))?.text).toMatch(/^▾ T2/)
  expect(await ui.find({ type: 'Button', key: 'fork2' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'fork1' })).toBeUndefined()
  await ui.input({ key: 'ans2', text: 'yes', kind: 'change' })
  await ui.press({ key: 'row2' })
  expect((await ui.find({ type: 'Button', key: 'row2' }))?.text).toContain('✎')
  expect(await ui.find({ type: 'Input', key: 'ans2' })).toBeUndefined()
  // The draft survives collapsing, so Send still counts it.
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 1 answer')
  await ui.unmount()
})

test('Enter on a collapsed row opens it with its box drawn', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'row1' })
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  await ui.unmount()
})

// The kit has no focus ring, so the current row is set by pressing it, as a click does.
test('y and n answer the current row and step to the next; a separator follows every row', async ($, on) => {
  const { seen } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?', '+ Third?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'yes' })).toBeUndefined()
  expect(await ui.findAll({ type: 'Text', text: /^─+$/ })).toHaveLength(3)
  // Newest first: T3, T2, T1.
  await ui.press({ key: 'row3' })
  await ui.press({ key: 'row3' })
  expect((await ui.find({ type: 'Button', key: 'yes' }))?.props.hotkey).toBe('y')
  expect((await ui.find({ type: 'Button', key: 'no' }))?.props.hotkey).toBe('n')
  await ui.press({ key: 'yes' })
  expect((await ui.find({ type: 'Button', key: 'no' }))?.text).toBe('no T2')
  await ui.press({ key: 'no' })
  expect((await ui.find({ type: 'Button', key: 'row3' }))?.text).toContain('✎')
  expect((await ui.find({ type: 'Button', key: 'row2' }))?.text).toContain('✎')
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 2 answers')
  await ui.unmount()
})

const scrollBy = ($: any, by: number, bodyRows: number, pointer?: object) =>
  $.ui.scroll({ component: 'Pane', requestId: 'threads', by, offset: 0, bodyRows, contentRows: bodyRows, origin: { kind: 'person' }, ...(pointer ? { pointer } : {}) })

test('Up and Down step between rows; the pane itself never scrolls', async ($, on) => {
  engine(on)
  let scrolled = 0
  on('ui.scroll', () => {
    scrolled += 1
    return {}
  })
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?', '+ Third?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Newest first: T3, T2, T1. Down from nothing lands on the first row.
  await scrollBy($, 1, 40)
  expect((await ui.find({ type: 'Button', key: 'no' }))?.text).toBe('no T3')
  for (let i = 0; i < 3; i++) await scrollBy($, 1, 40)
  expect((await ui.find({ type: 'Button', key: 'no' }))?.text).toBe('no T1')
  await scrollBy($, -1, 40)
  expect((await ui.find({ type: 'Button', key: 'no' }))?.text).toBe('no T2')
  await scrollBy($, 1, 40, { row: 3, column: 4 })
  await scrollBy($, 40, 40)
  expect(scrolled).toBe(0)
  await ui.unmount()
})

test('in a short pane the list scrolls by cards under a rail that keeps Send in view', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 7; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  const SHORT = { ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 8 } } }
  const ui = await $.ui.mount({ ...SHORT, surface: 'terminal' })
  // 8 rows: 2 for the rail, 6 for the list, 3 cards of a row and a rule.
  expect(await ui.find({ type: 'Text', text: /↓ more/ })).toBeDefined()
  await ui.press({ key: 'row7' })
  await ui.input({ key: 'ans7', text: 'yes', kind: 'change' })
  await ui.press({ key: 'row7' })
  // Down to T1, the seventh row: the list moves, the rail stays.
  for (let i = 0; i < 7; i++) await scrollBy($, 1, 8)
  expect((await ui.find({ type: 'Button', key: 'no' }))?.text).toBe('no T1')
  expect((await ui.find({ type: 'Text', text: /above/ }))?.text).toMatch(/↑ \d+ above/)
  expect(await ui.find({ type: 'Button', key: 'row1' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'row7' })).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 1 answer')
  // The wheel moves the list back up a card at a time.
  for (let i = 0; i < 10; i++) await scrollBy($, -1, 8, { row: 1, column: 1 })
  expect(await ui.find({ type: 'Button', key: 'row7' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /above/ })).toBeUndefined()
  await ui.unmount()
})

test('the rail always draws, and fits what shows when bodyRows is more than that', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 7; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  // The room says 60 rows; the pane measured 10.
  const ui = await $.ui.mount({ ...PANE, viewport: { columns: 60, rows: 10 }, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 60 } }, surface: 'terminal' } as any)
  expect((await ui.find({ type: 'Text', text: /^━+$/ }))).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /click here for the keys/ }))?.text).toBe('↓ more · click here for the keys')
  await ui.unmount()
  const focusedUi = await $.ui.mount({ ...PANE, props: { ...PANE.props, isFocused: true }, surface: 'desktop' })
  expect((await focusedUi.find({ type: 'Text', text: /move/ }))?.text).toBe('↑↓ move · ⏎ type · y/n answer')
  await focusedUi.unmount()
})

test('opening a card low in a short list scrolls it fully into view, box and buttons', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 5; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  const SHORT = { ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 16 } } }
  const ui = await $.ui.mount({ ...SHORT, surface: 'terminal' })
  // 14 rows of list: all five rows fit collapsed (10); T1 open needs 11 of its own.
  expect(await ui.find({ type: 'Text', text: /above/ })).toBeUndefined()
  await ui.press({ key: 'row1' })
  expect((await ui.find({ type: 'Input', key: 'ans1' }))?.props.rows).toBe(2)
  expect((await ui.find({ type: 'Text', text: /above/ }))?.text).toMatch(/↑ \d above/)
  expect(await ui.find({ type: 'Text', text: /↓ more/ })).toBeUndefined()
  await ui.unmount()
})

test('the answer box grows with its text, up to 12 lines, and the card stays in view', async ($, on) => {
  engine(on)
  await start($)
  for (let i = 1; i <= 3; i++) await $.turn.complete(answer(block(`+ Question ${i}`)))
  // 60 columns: the field is 60 - 4 - 10 = 46 wide.
  const SHORT = { ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 20 } } }
  const ui = await $.ui.mount({ ...SHORT, surface: 'terminal' })
  await ui.press({ key: 'row1' })
  const rows = async () => (await ui.find({ type: 'Input', key: 'ans1' }))?.props.rows
  expect(await rows()).toBe(2)
  await ui.input({ key: 'ans1', text: 'x'.repeat(46), kind: 'change' })
  expect(await rows()).toBe(2)
  await ui.input({ key: 'ans1', text: 'x'.repeat(47), kind: 'change' })
  expect(await rows()).toBe(3)
  await ui.input({ key: 'ans1', text: 'one\ntwo\nthree', kind: 'change' })
  expect(await rows()).toBe(4)
  await ui.input({ key: 'ans1', text: 'x'.repeat(46 * 30), kind: 'change' })
  // 18 list rows: the box stops at 18 - 8 - 1 = 9 lines, so the card (17 rows) and the "above" line show whole.
  expect(await rows()).toBe(9)
  expect((await ui.find({ type: 'Text', text: /above/ }))?.text).toMatch(/↑ \d above/)
  expect(await ui.find({ type: 'Text', text: /↓ more/ })).toBeUndefined()
  await ui.unmount()
  // In a tall pane it stops at 12 lines, and the rest scrolls inside the box.
  const tall = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await tall.find({ type: 'Input', key: 'ans1' }))?.props.rows).toBe(12)
  await tall.unmount()
})
