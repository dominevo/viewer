import { describe, expect, it } from 'vitest'
import { openableLink } from '../pdf-links.js'
import { parsePageMessage } from '../pdf-messages.js'

const said = (value: unknown) => parsePageMessage(JSON.stringify(value))

describe('links in a PDF', () => {
  it('lets a plain web address through, normalised', () => {
    expect(openableLink('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(openableLink('HTTP://Example.com')).toBe('http://example.com/')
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
