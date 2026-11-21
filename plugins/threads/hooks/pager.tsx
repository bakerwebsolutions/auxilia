// The pager, drawn by Claude Code itself inside the Threads pane: it holds every key while
// clicked into (Escape hands the keys back), so ←/→ turn pages, and it keeps its own text box.
// It never changes a thread itself: each act is posted to the hooks module, which answers by
// drawing it again with new props.
import type { ClientKeyEvent, ClientModule } from 'claude-code'

import type { PagerCard, PagerMsg, PagerProps } from '../types'

/** What the instance keeps for itself: which card is being typed into, its text and cursor. */
type Local = { typing: number | null; text: string; cur: number }

const SUBMIT = 0
// Key names that are not text; anything else that arrives is typed (a paste comes as one long key).
const NAMED = new Set(['up', 'down', 'left', 'right', 'return', 'tab', 'backspace', 'delete', 'pageup', 'pagedown', 'home', 'end', 'escape', 'insert'])

/** The text box's edit for one key: the new text and cursor, or null for a key that is not an edit. */
export function edit(text: string, cur: number, k: ClientKeyEvent): { text: string; cur: number } | null {
  const line0 = text.lastIndexOf('\n', cur - 1) + 1
  const lineEnd = text.indexOf('\n', cur) === -1 ? text.length : text.indexOf('\n', cur)
  if (k.ctrl) {
    if (k.key === 'a') return { text, cur: line0 }
    if (k.key === 'e') return { text, cur: lineEnd }
    if (k.key === 'u') return { text: text.slice(0, line0) + text.slice(cur), cur: line0 }
    if (k.key === 'k') return { text: text.slice(0, cur) + text.slice(lineEnd), cur }
    if (k.key === 'w') {
      const from = text.slice(0, cur).replace(/\S+\s*$|\s+$/, '').length
      return { text: text.slice(0, from) + text.slice(cur), cur: from }
    }
    if (k.key === 'j') return { text: text.slice(0, cur) + '\n' + text.slice(cur), cur: cur + 1 }
    return null
  }
  switch (k.key) {
    case 'left': return { text, cur: Math.max(0, cur - 1) }
    case 'right': return { text, cur: Math.min(text.length, cur + 1) }
    case 'home': return { text, cur: line0 }
    case 'end': return { text, cur: lineEnd }
    case 'backspace': return cur === 0 ? { text, cur } : { text: text.slice(0, cur - 1) + text.slice(cur), cur: cur - 1 }
    case 'delete': return { text: text.slice(0, cur) + text.slice(cur + 1), cur }
    case 'return': return k.shift || k.meta ? { text: text.slice(0, cur) + '\n' + text.slice(cur), cur: cur + 1 } : null
  }
  if (NAMED.has(k.key) || k.meta) return null
  const typed = k.key.replace(/\r\n?/g, '\n')
  return { text: text.slice(0, cur) + typed + text.slice(cur), cur: cur + typed.length }
}

/** Lines `text` wraps to in `w` cells. */
const linesOf = (text: string, w: number) => text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / Math.max(1, w))), 0)

const Pager: ClientModule<PagerProps, Local> = (p, s) => {
  const { Box, Text, Button } = s.elements
  const me = s.state ?? { typing: null, text: '', cur: 0 }
  const post = (m: PagerMsg) => s.post(m)
  const order = [...p.cards.map(c => c.id), SUBMIT]
  const here = order.includes(p.page) ? p.page : order[0]!
  const card = p.cards.find(c => c.id === here)
  const at = order.indexOf(here)
  const go = (id: number) => post({ go: id })
  const answered = p.cards.filter(c => !c.closed && p.drafts[c.id]?.trim())
  const startTyping = (c: PagerCard) => {
    const text = p.drafts[c.id] ?? ''
    s.setState({ typing: c.id, text, cur: text.length })
  }
  // The draft goes with every edit, so a pane redrawn or reloaded mid-answer keeps it.
  const setText = (id: number, text: string, cur: number) => {
    s.setState({ typing: id, text, cur })
    post({ draft: { id, text } })
  }

  s.onKey(k => {
    if (me.typing !== null) {
      const id = me.typing
      // Enter keeps the answer and turns the page; Tab, or ↑/↓, stops typing where it is.
      if (k.key === 'return' && !k.shift && !k.meta) {
        s.setState({ typing: null, text: '', cur: 0 })
        if (me.text.trim()) post({ answer: { id, text: me.text } })
        return
      }
      if (k.key === 'tab' || k.key === 'up' || k.key === 'down') return s.setState({ typing: null, text: '', cur: 0 })
      const next = edit(me.text, me.cur, k)
      if (next) setText(id, next.text, next.cur)
      return
    }
    if (k.ctrl || k.meta) return
    if (k.key === 'left' || k.key === 'right') return go(order[Math.min(order.length - 1, Math.max(0, at + (k.key === 'left' ? -1 : 1)))]!)
    if (/^[1-9]$/.test(k.key) && p.cards[Number(k.key) - 1]) return go(p.cards[Number(k.key) - 1]!.id)
    if (k.key === 's') return go(SUBMIT)
    if (p.pending && k.key === 'z') return post({ undoSend: true })
    if (here === SUBMIT) {
      if (k.key === 'return' && answered.length && !p.pending) post({ send: true })
      if (k.key === 'a' && p.bare && !p.pending) post({ suggest: true })
      return
    }
    if (!card) return
    if (card.closed) {
      if (k.key === 'z' || k.key === 'return') post({ reopen: card.id })
      return
    }
    if (k.key === 'return' || k.key === 'i' || k.key === 'tab') return startTyping(card)
    if (k.key === 'y') return post({ answer: { id: card.id, text: 'Yes' } })
    if (k.key === 'n') return post({ answer: { id: card.id, text: 'No' } })
    if (k.key === 'u' && card.rec) return post({ answer: { id: card.id, text: card.rec } })
    if (k.key === 'f') return post({ fork: card.id })
    if (k.key === 'h') return post({ handoff: card.id })
    if (k.key === 'p' && !card.file) return post({ promote: card.id })
  })

  const width = Math.max(10, (s.columns || 60) - 1)
  const rule = <Text dimColor>{'─'.repeat(width)}</Text>

  // The strip: a tab per card (✎ once answered), then Submit; the page showing in reverse.
  const strip = (
    <Box columnGap={1} flexWrap="wrap" flexShrink={0}>
      <Text dimColor>‹</Text>
      {p.cards.map((c, i) => (
        <Button key={`tab${c.id}`} plain dimColor={c.id !== here} onPress={() => go(c.id)}>
          <Text inverse={c.id === here} strikethrough={c.closed}>{i + 1}:T{c.id}{p.drafts[c.id]?.trim() ? '✎' : ''}</Text>
        </Button>
      ))}
      <Button key="tab-submit" plain dimColor={here !== SUBMIT} onPress={() => go(SUBMIT)}>
        <Text inverse={here === SUBMIT}>s:Submit{answered.length ? ` (${answered.length})` : ''}</Text>
      </Button>
      <Text dimColor>›</Text>
      {p.hidden > 0 && <Text dimColor>+{p.hidden} more</Text>}
    </Box>
  )
  const stripLines = Math.max(1, Math.ceil((p.cards.length * 7 + 16) / width))
  const hint = p.pending
    ? null
    : me.typing !== null
      ? '⏎ keep & next · shift+⏎ or ctrl+j new line · tab stop typing'
      : here === SUBMIT
        ? `←→ page · ⏎ send${p.bare ? ' · a ask for suggestions' : ''} · Esc leave`
        : card?.closed
          ? '←→ page · z undo · Esc leave'
          : `←→ page · ⏎ type · y/n${card?.rec ? ' · u use it' : ''} · f fork · h handoff${card?.file ? '' : ' · p promote'} · Esc leave`
  const footer = p.pending ? (
    <Box columnGap={2} flexShrink={0}>
      <Text>Sending {p.pending}…</Text>
      <Button key="undo-send" variant="primary" label="Undo (z)" onPress={() => post({ undoSend: true })} />
    </Box>
  ) : (
    <Text dimColor>{p.cards.length || here !== SUBMIT ? hint : 'Esc leave'}</Text>
  )
  const frame = (body: ReturnType<typeof Text>) => (
    <Box flexDirection="column" height={s.rows || undefined} width="100%">
      {strip}
      {rule}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">{body}</Box>
      {footer}
    </Box>
  )

  if (here === SUBMIT) {
    const open = p.cards.filter(c => !c.closed)
    return frame(
      <Box flexDirection="column">
        {open.length === 0 && <Text dimColor>No open threads. /t &lt;text&gt; adds one.</Text>}
        {answered.map(c => (
          <Box key={`sum${c.id}`} flexDirection="column" flexShrink={0} marginBottom={1}>
            <Text><Text bold>T{c.id}</Text> {c.title}</Text>
            <Text>  → {p.drafts[c.id]!.trim()}</Text>
          </Box>
        ))}
        {open.length > 0 && answered.length < open.length && (
          <Text dimColor>{open.length - answered.length} not answered: {answered.length ? 'they stay open.' : 'type into a thread, or press y or n on it.'}</Text>
        )}
        <Box columnGap={2} marginTop={1} flexShrink={0}>
          {answered.length > 0 && !p.pending && (
            <Button key="send" variant="primary" label={`Send ${answered.length} answer${answered.length === 1 ? '' : 's'} (⏎)`} onPress={() => post({ send: true })} />
          )}
          {p.bare > 0 && !p.pending && <Button key="suggest" label={`Ask Claude to suggest answers (${p.bare})`} onPress={() => post({ suggest: true })} />}
        </Box>
      </Box>,
    )
  }

  const c = card!
  if (c.closed)
    return frame(
      <Box flexDirection="column">
        <Text dimColor strikethrough>T{c.id} {c.title}</Text>
        <Text dimColor>Claude closed this thread.</Text>
        <Box marginTop={1}>
          <Button key={`undo${c.id}`} label="Undo (z)" onPress={() => post({ reopen: c.id })} />
        </Box>
      </Box>,
    )

  const isTyping = me.typing === c.id
  const text = isTyping ? me.text : (p.drafts[c.id] ?? '')
  // strip, rule, title, age line, suggestion, the box's margin and border, actions and its margin, footer.
  const used = stripLines + 1 + linesOf(`T${c.id} ${c.title}`, width) + 1 + (c.rec ? linesOf(`Suggested: ${c.rec}  u: use it`, width) : 0) + 3 + 2 + 1
  const boxRows = Math.max(2, (s.rows || 24) - used)
  const field = isTyping ? (
    <Text>
      {text.slice(0, me.cur)}
      <Text inverse>{text[me.cur] === undefined || text[me.cur] === '\n' ? ' ' : text[me.cur]}</Text>
      {text[me.cur] === '\n' ? '\n' : ''}
      {text.slice(me.cur + 1)}
    </Text>
  ) : text ? (
    <Text>{text}</Text>
  ) : (
    <Text dimColor>Press Enter to answer, or ask about it…</Text>
  )
  return frame(
    <Box flexDirection="column">
      <Text><Text bold>T{c.id}</Text> {c.title}</Text>
      <Text dimColor>{c.age <= 0 ? 'opened now' : `opened ${c.age} turn${c.age === 1 ? '' : 's'} ago`}{c.file ? ` · ${c.file}` : ''}</Text>
      {!!c.rec && (
        <Box columnGap={2} flexShrink={0}>
          <Text><Text dimColor>Suggested:</Text> {c.rec}</Text>
          <Button key={`use${c.id}`} plain label="u: use it" onPress={() => post({ answer: { id: c.id, text: c.rec! } })} />
        </Box>
      )}
      <Box key={`ans${c.id}`} borderStyle="round" borderDimColor={!isTyping} paddingX={1} marginTop={1} height={boxRows + 2} flexShrink={0} overflow="hidden">
        {field}
      </Box>
      <Box columnGap={2} marginTop={1} flexShrink={0}>
        <Button key={`yes${c.id}`} plain label="y: Yes" onPress={() => post({ answer: { id: c.id, text: 'Yes' } })} />
        <Button key={`no${c.id}`} plain label="n: No" onPress={() => post({ answer: { id: c.id, text: 'No' } })} />
        <Box flexGrow={1} />
        <Button key={`fork${c.id}`} label="Fork" onPress={() => post({ fork: c.id })} />
        <Button key={`handoff${c.id}`} label="Handoff" onPress={() => post({ handoff: c.id })} />
        {!c.file && <Button key={`promote${c.id}`} label="Promote" onPress={() => post({ promote: c.id })} />}
      </Box>
    </Box>,
  )
}

export default Pager
