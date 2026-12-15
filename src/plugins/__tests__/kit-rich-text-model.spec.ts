import { describe, expect, it } from 'vitest'

import { decodeEntities, parseKitRichText, safeHref, type KitRichBlock, type KitRichRun } from '../kit-rich-text-model.js'

const texts = (runs: readonly KitRichRun[]): string => runs.map((r) => r.text).join('')
const paragraph = (block: KitRichBlock | undefined): readonly KitRichRun[] => {
  expect(block?.kind).toBe('paragraph')
  return block?.kind === 'paragraph' ? block.runs : []
}

describe('parseKitRichText', () => {
  it('keeps plain text as one paragraph and an empty body as no blocks', () => {
    expect(parseKitRichText('')).toEqual([])
    expect(parseKitRichText('   \n ')).toEqual([])
    const blocks = parseKitRichText('Person at the door')
    expect(blocks).toHaveLength(1)
    expect(texts(paragraph(blocks[0]))).toBe('Person at the door')
  })

  it('styles b / strong, i / em, u and code runs, nested ones included', () => {
    const runs = paragraph(parseKitRichText('a <b>bold <i>both</i></b> <u>under</u> <code>x=1</code>')[0])
    const by = (text: string): KitRichRun | undefined => runs.find((r) => r.text === text)
    expect(by('bold ')).toMatchObject({ bold: true, italic: false })
    expect(by('both')).toMatchObject({ bold: true, italic: true })
    expect(by('under')).toMatchObject({ underline: true })
    expect(by('x=1')).toMatchObject({ code: true })
    expect(by('a ')).toMatchObject({ bold: false, underline: false, code: false })
  })

  it('turns br into a line break and p into paragraphs', () => {
    expect(texts(paragraph(parseKitRichText('one<br>two<br/>three')[0]))).toBe('one\ntwo\nthree')
    const blocks = parseKitRichText('<p>first</p><p>second</p>')
    expect(blocks.map((b) => (b.kind === 'paragraph' ? texts(b.runs) : ''))).toEqual(['first', 'second'])
  })

  it('reads ul and ol lists into ordered and unordered blocks', () => {
    const blocks = parseKitRichText('<ul><li>a</li><li>b <b>c</b></li></ul><ol><li>x</li></ol>')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ kind: 'list', ordered: false })
    expect(blocks[1]).toMatchObject({ kind: 'list', ordered: true })
    const first = blocks[0]
    expect(first?.kind === 'list' ? first.items.map(texts) : []).toEqual(['a', 'b c'])
  })

  it('opens a link only for http, https, mailto and tel; any other address keeps its text without a link', () => {
    const ok = paragraph(parseKitRichText('<a href="https://example.test/x?a=1&amp;b=2">go</a>')[0])
    expect(ok[0]).toMatchObject({ text: 'go', href: 'https://example.test/x?a=1&b=2', underline: true })
    for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', '//evil.test', 'java\nscript:alert(1)', '/relative']) {
      const runs = paragraph(parseKitRichText(`<a href="${bad}">click</a>`)[0])
      expect(runs[0]).toMatchObject({ text: 'click', href: null })
    }
    expect(paragraph(parseKitRichText('<a>no href</a>')[0])[0]).toMatchObject({ href: null })
    expect(safeHref('mailto:a@b.test')).toBe('mailto:a@b.test')
    expect(safeHref('tel:+391234')).toBe('tel:+391234')
  })

  it('drops an unknown tag to its text and never keeps markup (script, img, style, event handlers)', () => {
    const blocks = parseKitRichText('<div onclick="x()">hi <script>alert(1)</script><img src=x onerror=y> <span>there</span></div>')
    const all = blocks.map((b) => (b.kind === 'paragraph' ? texts(b.runs) : '')).join('|')
    expect(all).toBe('hi alert(1) there')
    expect(all).not.toContain('<')
    for (const block of blocks) for (const run of block.kind === 'paragraph' ? block.runs : []) expect(run.href).toBeNull()
  })

  it('decodes entities once, so an escaped tag stays text', () => {
    expect(texts(paragraph(parseKitRichText('Tom &amp; Jerry &lt;b&gt;not bold&lt;/b&gt; &#65;&#x42;')[0]))).toBe('Tom & Jerry <b>not bold</b> AB')
    expect(paragraph(parseKitRichText('&lt;b&gt;x&lt;/b&gt;')[0])[0]).toMatchObject({ bold: false })
    expect(decodeEntities('&unknown; &#0;')).toBe('&unknown; &#0;')
  })

  it('reads markdown inline: bold, italic, code and links', () => {
    const runs = paragraph(parseKitRichText('**bold** and *it* and `c` and [site](https://example.test) and [bad](javascript:x)')[0])
    expect(runs.find((r) => r.text === 'bold')).toMatchObject({ bold: true })
    expect(runs.find((r) => r.text === 'it')).toMatchObject({ italic: true })
    expect(runs.find((r) => r.text === 'c')).toMatchObject({ code: true })
    expect(runs.find((r) => r.text === 'site')).toMatchObject({ href: 'https://example.test' })
    expect(runs.find((r) => r.text === 'bad')).toMatchObject({ href: null })
    expect(texts(runs)).not.toContain('javascript')
  })

  it('reads markdown blocks: lists, headings and blank-line paragraphs', () => {
    const blocks = parseKitRichText('# Title\nintro line\n\n- one\n- two\n\n1. first\n2. second')
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'paragraph', 'list', 'list'])
    expect(paragraph(blocks[0])[0]).toMatchObject({ text: 'Title', bold: true })
    expect(blocks[2]).toMatchObject({ kind: 'list', ordered: false })
    expect(blocks[3]).toMatchObject({ kind: 'list', ordered: true })
  })

  it('does not treat a lone asterisk or an unclosed tag as markup and never throws', () => {
    expect(texts(paragraph(parseKitRichText('2 * 3 = 6')[0]))).toBe('2 * 3 = 6')
    expect(texts(paragraph(parseKitRichText('<b>open only')[0]))).toBe('open only')
    expect(() => parseKitRichText('<<<>>> <a href=">')).not.toThrow()
  })
})
