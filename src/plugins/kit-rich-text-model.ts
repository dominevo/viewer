/**
 * kit-rich-text-model — the pure parser behind `KitRichText`.
 *
 * A notification body is plain text, a safe subset of HTML (`b strong i em u a br p ul ol li code`),
 * markdown (`**bold**`, `*italic*`, `` `code` ``, `[text](url)`, `- ` / `1. ` lists, blank line = new paragraph), or
 * a mix. The output is data — blocks of styled runs — never markup: the renderer draws `Text`, so nothing
 * here can inject HTML. Any other tag is dropped and its text kept; a link survives only with an
 * `http`, `https`, `mailto` or `tel` address.
 */

export interface KitRichRun {
  readonly text: string
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly code: boolean
  /** A safe absolute address, or `null` (no link). */
  readonly href: string | null
}

export type KitRichBlock =
  | { readonly kind: 'paragraph'; readonly runs: readonly KitRichRun[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly (readonly KitRichRun[])[] }

interface Style {
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly code: boolean
  readonly href: string | null
}

const PLAIN: Style = { bold: false, italic: false, underline: false, code: false, href: null }

const NAMED_ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole
  })
}

const SAFE_HREF = /^(https?:|mailto:|tel:)/i

/** The address when it is safe to open, else `null`. */
export function safeHref(raw: string): string | null {
  const value = decodeEntities(raw).trim()
  return SAFE_HREF.test(value) && !/[\u0000-\u001f\s]/.test(value) ? value : null
}

type Token =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'open'; readonly tag: string; readonly attrs: string }
  | { readonly kind: 'close'; readonly tag: string }

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let last = 0
  for (const match of input.matchAll(TAG)) {
    const at = match.index ?? 0
    if (at > last) tokens.push({ kind: 'text', text: input.slice(last, at) })
    const tag = (match[2] ?? '').toLowerCase()
    tokens.push(match[1] === '/' ? { kind: 'close', tag } : { kind: 'open', tag, attrs: match[3] ?? '' })
    last = at + match[0].length
  }
  if (last < input.length) tokens.push({ kind: 'text', text: input.slice(last) })
  return tokens
}

/** Markdown block lines become the same tags a body written in HTML would carry. */
function markdownBlocksToTags(input: string): string {
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  const close = (): void => {
    if (list !== null) out.push(`</${list}>`)
    list = null
  }
  for (const line of input.replace(/\r\n?/g, '\n').split('\n')) {
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line)
    const item = bullet ?? numbered
    if (item !== null) {
      const kind = bullet !== null ? 'ul' : 'ol'
      if (list !== kind) {
        close()
        out.push(`<${kind}>`)
        list = kind
      }
      out.push(`<li>${item[1] ?? ''}</li>`)
      continue
    }
    close()
    if (line.trim() === '') out.push('<p></p>')
    else if (heading !== null) out.push(`<p><b>${heading[1] ?? ''}</b></p>`)
    else out.push(`${line}\n`)
  }
  close()
  return out.join('')
}

const INLINE = /\[([^\]\n]+)\]\(([^)\s]+)\)|`([^`\n]+)`|\*\*(.+?)\*\*|\*([^*\n]+)\*/g

function pushRun(into: KitRichRun[], text: string, style: Style): void {
  if (text !== '') into.push({ text, ...style })
}

/** Inline markdown inside one text token, on top of the style the HTML around it set. */
function inlineRuns(text: string, style: Style, into: KitRichRun[]): void {
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0
    pushRun(into, decodeEntities(text.slice(last, at)), style)
    if (match[1] !== undefined) {
      const href = safeHref(match[2] ?? '')
      inlineRuns(match[1], href === null ? style : { ...style, href, underline: true }, into)
    } else if (match[3] !== undefined) pushRun(into, decodeEntities(match[3]), { ...style, code: true })
    else if (match[4] !== undefined) inlineRuns(match[4], { ...style, bold: true }, into)
    else if (match[5] !== undefined) inlineRuns(match[5], { ...style, italic: true }, into)
    last = at + match[0].length
  }
  pushRun(into, decodeEntities(text.slice(last)), style)
}

function trimRuns(runs: readonly KitRichRun[]): KitRichRun[] {
  const out = runs.map((run) => ({ ...run }))
  while (out.length > 0 && out[0] !== undefined && /^\s*$/.test(out[0].text)) out.shift()
  while (out.length > 0 && out[out.length - 1] !== undefined && /^\s*$/.test((out[out.length - 1] as KitRichRun).text)) out.pop()
  const first = out[0]
  if (first !== undefined) out[0] = { ...first, text: first.text.replace(/^\s+/, '') }
  const lastRun = out[out.length - 1]
  if (lastRun !== undefined) out[out.length - 1] = { ...lastRun, text: lastRun.text.replace(/\s+$/, '') }
  return out
}

interface ListFrame {
  readonly ordered: boolean
  readonly items: (readonly KitRichRun[])[]
}

/** Parse a notification body into blocks of styled runs. Never throws; an empty body is `[]`. */
export function parseKitRichText(input: string): readonly KitRichBlock[] {
  const blocks: KitRichBlock[] = []
  const lists: ListFrame[] = []
  let current: KitRichRun[] = []
  let bold = 0
  let italic = 0
  let underline = 0
  let code = 0
  const hrefs: (string | null)[] = []

  const flushParagraph = (): void => {
    const runs = trimRuns(current)
    current = []
    if (runs.length > 0) blocks.push({ kind: 'paragraph', runs })
  }
  const style = (): Style => ({
    bold: bold > 0,
    italic: italic > 0,
    underline: underline > 0 || hrefs.some((h) => h !== null),
    code: code > 0,
    href: [...hrefs].reverse().find((h) => h !== null) ?? null,
  })
  const adjust = (tag: string, delta: 1 | -1): boolean => {
    if (tag === 'b' || tag === 'strong') bold = Math.max(0, bold + delta)
    else if (tag === 'i' || tag === 'em') italic = Math.max(0, italic + delta)
    else if (tag === 'u') underline = Math.max(0, underline + delta)
    else if (tag === 'code') code = Math.max(0, code + delta)
    else return false
    return true
  }

  for (const token of tokenize(markdownBlocksToTags(input))) {
    if (token.kind === 'text') {
      inlineRuns(token.text, style(), current)
      continue
    }
    const { tag } = token
    if (token.kind === 'open') {
      if (tag === 'br') current.push({ text: '\n', ...style() })
      else if (tag === 'p') flushParagraph()
      else if (tag === 'ul' || tag === 'ol') {
        flushParagraph()
        lists.push({ ordered: tag === 'ol', items: [] })
      } else if (tag === 'li') {
        if (lists.length === 0) flushParagraph()
        else current = []
      } else if (tag === 'a') {
        const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(token.attrs)
        hrefs.push(href === null ? null : safeHref(href[1] ?? href[2] ?? href[3] ?? ''))
      } else adjust(tag, 1)
      continue
    }
    if (tag === 'p') flushParagraph()
    else if (tag === 'li') {
      const frame = lists[lists.length - 1]
      const runs = trimRuns(current)
      current = []
      if (frame !== undefined && runs.length > 0) frame.items.push(runs)
    } else if (tag === 'ul' || tag === 'ol') {
      const frame = lists.pop()
      if (frame !== undefined && frame.items.length > 0) blocks.push({ kind: 'list', ordered: frame.ordered, items: frame.items })
    } else if (tag === 'a') hrefs.pop()
    else adjust(tag, -1)
  }
  flushParagraph()
  return blocks
}
