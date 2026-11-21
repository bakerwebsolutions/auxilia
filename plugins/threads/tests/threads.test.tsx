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
const tab = (ui: any, id: number) => ui.find({ type: 'Button', key: `tab${id}` })
/** Some text on the page showing, by its words. */
const text = async (ui: any, re: RegExp) => (await ui.find({ type: 'Text', text: re }))?.text as string | undefined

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
  // T1 closed two turns ago: past its one struck turn, so gone. Nothing else was added.
  expect(await tab(ui, 1)).toBeUndefined()
  expect(await tab(ui, 3)).toBeUndefined()
  await ui.unmount()

  await $.prompt.submit({ text: 'next' } as any)
  expect(seen.contexts.at(-1)).toEqual(['Open threads (close one with `- T<n>` in a threads block): T2 = Is retry needed on 429?'])
})

test('a thread opens with Claude\'s suggested answer; = T<n> adds one later; u uses it', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Lock the queue? | src/queue.ts | rec: yes, two workers race on it', '+ Rename the flag?')))
  await $.turn.complete(answer(block('= T2 keep it, scripts use it')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Newest first: T2's page.
  expect(await text(ui, /keep it, scripts use it/)).toBeDefined()
  await ui.press({ key: 'tab1' })
  expect(await text(ui, /src\/queue.ts/)).toContain('src/queue.ts')
  expect(await text(ui, /two workers race/)).toContain('yes, two workers race on it')
  expect((await ui.find({ type: 'Button', key: 'use1' }))?.props.hotkey).toBe('u')
  await ui.press({ key: 'use1' })
  // Used as the answer, and on to the next page: Submit.
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 1 answer')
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
    expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'undo1' })
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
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
  expect((await tab(ui, 9))?.props.hotkey).toBe('1')
  expect((await tab(ui, 3))?.props.hotkey).toBe('7')
  expect(await tab(ui, 2)).toBeUndefined()
  expect((await ui.find({ type: 'Button', key: 'tab-submit' }))?.props.hotkey).toBe('s')
  expect(await text(ui, /^\+2 more$/)).toBe('+2 more')
  expect(await text(ui, /Question 9/)).toBeDefined()
  expect(await text(ui, /opened now/)).toBeDefined()
  await ui.press({ key: 'tab3' })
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
  expect(await ui.find({ type: 'Text', text: /old runner/ })).toBeDefined()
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
  expect(await ui.find({ type: 'Button', key: 'use1' })).toBeDefined()

  const missing = await $.tool.call({ tool: 'mcp__threads__close', id: 'T9' } as any)
  expect(missing.text ?? JSON.stringify(missing)).toContain('No open thread T9.')
  await $.tool.call({ tool: 'mcp__threads__close', id: 'T1' } as any)
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeDefined()
  await $.turn.complete(answer('done'))
  expect(await ui.find({ type: 'Button', key: 'undo1' })).toBeUndefined()
  await ui.unmount()
})

test('y and n answer the page and turn to the next; Enter in the box does too; tabs mark the answered', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?', '+ Third?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // Newest first: T3, T2, T1, Submit.
  expect((await ui.find({ type: 'Button', key: 'yes3' }))?.props.hotkey).toBe('y')
  expect((await ui.find({ type: 'Button', key: 'no3' }))?.props.hotkey).toBe('n')
  await ui.press({ key: 'yes3' })
  expect(await ui.find({ type: 'Input', key: 'ans2' })).toBeDefined()
  await ui.press({ key: 'no2' })
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  await ui.input({ key: 'ans1', text: 'Only on Fridays' })
  // Past the last card: the Submit page, which lists what goes.
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 3 answers')
  expect(await text(ui, /→ Yes/)).toBeDefined()
  expect(await text(ui, /→ Only on Fridays/)).toBeDefined()
  expect((await tab(ui, 3))?.text).toContain('✎')
  expect((await ui.find({ type: 'Button', key: 'tab-submit' }))?.text).toContain('Submit (3)')
  await ui.unmount()
})

test('answers typed into a few cards go in one message after the undo window', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?', '+ Ship Friday?', '+ Keep the old API?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-submit' })
  expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
  expect(await text(ui, /not answered/)).toContain('3 not answered')
  await ui.press({ key: 'tab1' })
  await ui.input({ key: 'ans1', text: 'Postgres', kind: 'change' })
  await ui.press({ key: 'tab3' })
  await ui.input({ key: 'ans3', text: 'Why not keep it?', kind: 'change' })
  await ui.press({ key: 'tab-submit' })
  expect(await text(ui, /not answered/)).toBe('1 not answered: they stay open.')
  await ui.press({ key: 'send' })
  expect(await text(ui, /Sending/)).toBe('Sending 2 answers…')
  await clock.advance(4_000)
  expect(seen.submits).toEqual([])
  await clock.advance(1_000)
  expect(seen.submits).toEqual(['On open threads:\nT1 (Which DB?): Postgres\nT3 (Keep the old API?): Why not keep it?'])
  expect(await ui.find({ type: 'Button', key: 'send' })).toBeUndefined()
  await ui.press({ key: 'tab1' })
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  await ui.unmount()
})

test('Undo inside the window sends nothing and keeps the drafts', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Which DB?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.input({ key: 'ans1', text: 'Postgres' })
  await ui.press({ key: 'send' })
  await ui.press({ key: 'undo-send' })
  await clock.advance(10_000)
  expect(seen.submits).toEqual([])
  expect((await ui.find({ type: 'Button', key: 'send' }))?.text).toBe('Send 1 answer')
  await ui.unmount()
})

test('threads with no suggestion: Submit asks Claude for them, through the undo window', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Old one?', '+ New one? | rec: do it')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'tab-submit' })
  expect((await ui.find({ type: 'Button', key: 'suggest' }))?.text).toBe('Ask Claude to suggest answers (1)')
  await ui.press({ key: 'suggest' })
  expect(await text(ui, /Sending/)).toBe('Sending a request for 1 suggestion…')
  await clock.advance(5_000)
  expect(seen.submits[0]).toContain('`= T<n> <recommended answer>`')
  expect(seen.submits[0]).toContain('T1 (Old one?)')
  expect(seen.submits[0]).not.toContain('New one')
  await ui.unmount()
})

test('Fork copies a command that forks this session onto the thread; nothing is sent', async ($, on) => {
  const { seen, clock } = engine(on)
  await start($)
  await $.turn.complete(answer(block("+ What's the retry policy? | src/retry.ts")))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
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
  await ui.press({ key: 'handoff1' })
  expect(await text(ui, /Sending/)).toBe('Sending a handoff for T1…')
  await clock.advance(5_000)
  expect(seen.submits).toEqual(['Use the handoff skill to write a handoff for just open thread T1 (Migrate the queue?, file docs/queue.md), so a fresh session can pick it up cold, and copy it to the clipboard.'])
  await ui.unmount()
})

const scrollBy = ($: any, by: number, bodyRows: number, pointer?: object) =>
  $.ui.scroll({ component: 'Pane', requestId: 'threads', by, offset: 0, bodyRows, contentRows: bodyRows, origin: { kind: 'person' }, ...(pointer ? { pointer } : {}) })

test('Up and Down turn the pages; the pane itself never scrolls', async ($, on) => {
  engine(on)
  let scrolled = 0
  on('ui.scroll', () => {
    scrolled += 1
    return {}
  })
  await start($)
  await $.turn.complete(answer(block('+ First?', '+ Second?')))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await scrollBy($, 1, 40)
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  await scrollBy($, 1, 40)
  await scrollBy($, 1, 40)
  expect(await ui.find({ type: 'Button', key: 'tab-submit' })).toBeDefined()
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeUndefined()
  await scrollBy($, -1, 40)
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  await scrollBy($, 1, 40, { row: 3, column: 4 })
  await scrollBy($, 40, 40)
  expect(await ui.find({ type: 'Input', key: 'ans1' })).toBeDefined()
  expect(scrolled).toBe(0)
  await ui.unmount()
})

test('docked, the answer box takes the room the page leaves, inside what shows', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Question 1')))
  const rows = async (mount: object) => {
    const ui = await $.ui.mount({ ...mount, surface: 'terminal' } as any)
    const r = (await ui.find({ type: 'Input', key: 'ans1' }))?.props.rows
    await ui.unmount()
    return r
  }
  // 20 rows less 10 for the strip, rule, title, age, the box's margin and border, buttons and the footer.
  expect(await rows({ ...PANE, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 20 } } })).toBe(10)
  // The room says 60 rows; the pane measured 14.
  expect(await rows({ ...PANE, viewport: { columns: 60, rows: 14 }, props: { ...PANE.props, scroll: { offset: 0, bodyRows: 60 } } })).toBe(4)
})

test('inline, the answer box grows with its text, up to 12 lines', async ($, on) => {
  engine(on)
  await start($)
  await $.turn.complete(answer(block('+ Question 1')))
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, placement: 'inline' }, surface: 'terminal' } as any)
  const rows = async () => (await ui.find({ type: 'Input', key: 'ans1' }))?.props.rows
  // 60 columns: the field is 60 - 4 - 10 = 46 wide.
  expect(await rows()).toBe(2)
  await ui.input({ key: 'ans1', text: 'x'.repeat(47), kind: 'change' })
  expect(await rows()).toBe(3)
  await ui.input({ key: 'ans1', text: 'x'.repeat(46 * 30), kind: 'change' })
  expect(await rows()).toBe(12)
  await ui.unmount()
})
