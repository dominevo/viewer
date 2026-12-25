import { describe, expect, it } from 'vitest'
import { linkForPerson, openableLink } from '../pdf-links.js'
import { parsePageMessage } from '../pdf-messages.js'

const said = (value: unknown) => parsePageMessage(JSON.stringify(value))

describe('links in a PDF', () => {
  it('lets a plain web address through, normalised', () => {
    expect(openableLink('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(openableLink('HTTP://Example.com')).toBe('http://example.com/')
  })

  it('refuses a host longer than a name can be: it is shown whole, and would push the answer off the screen', () => {
    const host = (length: number): string => `${'a.'.repeat(length)}`.slice(0, length - 1) + 'b'
    expect(openableLink(`https://${host(253)}/`)).toBe(`https://${host(253)}/`)
    expect(openableLink(`https://${host(254)}/`)).toBeNull()
  })

  it.each([
    'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'tel:123', 'mailto:a@example.com', 'app.dominevo.viewer://x', 'intent://x#Intent;end',
    ' https://example.com', '//example.com', 'example.com', '', 'https://', 'https://user:pw@example.com/', 'https://bank.example@evil.example/',
    `https://example.com/${'a'.repeat(3000)}`, 7, null, undefined, { href: 'https://example.com' },
  ])('refuses %s', (raw) => {
    expect(openableLink(raw)).toBeNull()
  })
})

describe('what the page may say', () => {
  it('reads each message it knows', () => {
    expect(said({ t: 'hello' })).toEqual({ t: 'hello' })
    expect(said({ t: 'got', bytes: 12 })).toEqual({ t: 'got', bytes: 12 })
    expect(said({ t: 'opened', pages: 200 })).toEqual({ t: 'opened', pages: 200 })
    expect(said({ t: 'view', page: 3, canZoomIn: true, canZoomOut: false })).toEqual({ t: 'view', page: 3, canZoomIn: true, canZoomOut: false })
    expect(said({ t: 'failed', why: 'password' })).toEqual({ t: 'failed', why: 'password' })
    expect(said({ t: 'link', url: 'https://example.com/' })).toEqual({ t: 'link', url: 'https://example.com/' })
  })

  it('drops fields it did not ask for', () => {
    expect(said({ t: 'hello', token: 'x' })).toEqual({ t: 'hello' })
  })

  it.each([
    { t: 'opened', pages: 0 }, { t: 'opened', pages: 1.5 }, { t: 'opened', pages: 1e9 }, { t: 'opened', pages: '4' }, { t: 'opened' },
    { t: 'view', page: 1, canZoomIn: 'yes', canZoomOut: true }, { t: 'view', page: -1, canZoomIn: true, canZoomOut: true },
    { t: 'failed', why: '<b>x</b>' }, { t: 'failed', why: 'toString' }, { t: 'got', bytes: -1 },
    { t: 'link', url: 'javascript:alert(1)' }, { t: 'eval', code: '1' }, {}, [], null, 4, 'hello',
  ])('ignores %j', (value) => {
    expect(said(value)).toBeNull()
  })

  it('ignores what is not JSON text, and a flood', () => {
    expect(parsePageMessage('{')).toBeNull()
    expect(parsePageMessage({ t: 'hello' })).toBeNull()
    expect(parsePageMessage(JSON.stringify({ t: 'hello', pad: 'x'.repeat(9000) }))).toBeNull()
  })
})

describe('a link as the person reads it', () => {
  it.each([
    ['https://example.com/', 'https://example.com'],
    ['http://example.com:8080/a?b=1#c', 'http://example.com:8080\n/a?b=1#c'],
  ])('%s', (url, text) => expect(linkForPerson(url)).toBe(text))

  it('never cuts the host, always cuts a long rest', () => {
    const host = `${'a'.repeat(60)}.${'b'.repeat(60)}.example.com`
    const [first, rest] = linkForPerson(`https://${host}/${'x'.repeat(1800)}`).split('\n')
    expect(first).toBe(`https://${host}`)
    expect(rest?.endsWith('…')).toBe(true)
    expect(rest?.length).toBeLessThanOrEqual(121)
  })
})
