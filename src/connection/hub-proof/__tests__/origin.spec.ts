import { describe, expect, it } from 'vitest'
import { hubOrigin, type HubOriginRefusal } from '../origin.js'

/** What we answer must be what `URL.origin` answers: the hub compares with that. */
const SAME_AS_URL: readonly string[] = [
  'http://192.168.10.20:4480',
  'https://hub.example.com',
  'https://hub.example.com/',
  'https://hub.example.com/viewer/dominevo?a=1#b',
  'https://hub.example.com?a=1',
  'https://hub.example.com#a',
  'https://hub.example.com/#@other.example',
  'HTTPS://Hub.Example.COM',
  'https://hub.example.com:443',
  'https://hub.example.com:0443/',
  'http://hub.example.com:80',
  'http://hub.example.com:443',
  'https://hub.example.com:80',
  'https://hub.example.com:',
  'http://hub:65535',
  '  http://hub.local:4480  ',
  '\t\r\n http://hub.local:4480 \n',
  '\u0000\u001fhttp://hub.local:4480\u0000',
  'http://hub.local:4480/\u00a0',
  'http://hub.local.:4480',
  'http://192.168.10.20.',
  'http://my_hub:4480',
  'http://-hub-:4480',
  'https://xn--bcher-kva.example',
  'https://XN--BCHER-KVA.example',
  'https://[FD00:1234::20]:4443',
  'https://[fd00:1234:0:0:0:0:0:20]:443',
  'http://[0:0:0:0:0:0:0:0]',
  'http://[::1]:80',
  'http://[1::]',
  'http://[0001:0db8::00ff]',
  'http://[1:0:0:2:0:0:0:3]',
  'http://[1:0:0:2:0:0:3:4]',
  'http://[1:0:2:3:4:5:6:7]',
  'http://[1:2:3:4:5:6:7::]',
  'http://[::ffff:192.168.1.2]',
  'http://[64:ff9b::192.0.2.33]',
  'http://[1:2:3:4:5:6:1.2.3.4]',
]

const REFUSED: readonly (readonly [string, HubOriginRefusal])[] = [
  ['', 'not-an-address'],
  ['null', 'not-an-address'],
  ['hub.example.com', 'not-an-address'],
  ['hub.example.com:4443', 'not-an-address'],
  ['http:hub', 'not-an-address'],
  ['http:/hub', 'not-an-address'],
  ['http:\\\\hub', 'not-an-address'],
  ['ws://hub.example.com', 'scheme'],
  ['ftp://hub.example.com', 'scheme'],
  ['file:///etc/hosts', 'scheme'],
  ['https://user@hub.example.com', 'user-info'],
  ['https://user:word@hub.example.com', 'user-info'],
  ['https://@hub.example.com', 'user-info'],
  ['https://hub.example.com\\@other.example', 'host'],
  ['http://', 'host'],
  ['http:///hub', 'host'],
  ['http://:80', 'host'],
  ['http://hub example', 'host'],
  ['http://hub\t.example', 'host'],
  ['http://hub\n.example', 'host'],
  ['http://hub%2eexample', 'host'],
  ['https://b\u00fccher.example', 'host'],
  ['http://hub..example', 'host'],
  ['http://.example', 'host'],
  ['http://hub.local..', 'host'],
  [`http://${'a'.repeat(64)}.example`, 'host'],
  [`http://${'abcdefg.'.repeat(32)}example`, 'host'],
  ['http://192.168.1', 'host'],
  ['http://192.168.010.020', 'host'],
  ['http://0xc0.168.1.1', 'host'],
  ['http://hub.0x4', 'host'],
  ['http://192.168.1.256', 'host'],
  ['http://1.2.3.4.5', 'host'],
  ['http://3232235777', 'host'],
  ['http://[::1', 'host'],
  ['http://[]', 'host'],
  ['http://[fe80::1%25en0]', 'host'],
  ['http://[1:2:3:4:5:6:7]', 'host'],
  ['http://[1:2:3:4:5:6:7:8:9]', 'host'],
  ['http://[1:2:3:4:5:6:7:8::]', 'host'],
  ['http://[1::2::3]', 'host'],
  ['http://[:1:2:3:4:5:6:7]', 'host'],
  ['http://[12345::]', 'host'],
  ['http://[::1.2.3]', 'host'],
  ['http://[::1.2.3.400]', 'host'],
  ['http://[1.2.3.4::]', 'host'],
  ['http://[::1]x', 'host'],
  ['http://hub:65536', 'port'],
  ['http://hub:4a', 'port'],
  ['http://hub:80:80', 'port'],
  ['http://hub:-1', 'port'],
  ['http://hub: 80', 'port'],
  ['\u00a0http://hub', 'not-an-address'],
  ['\ufeffhttp://hub', 'not-an-address'],
  ['\u2028http://hub', 'not-an-address'],
  ['http://hub\u00a0', 'host'],
  ['http://hub\ufeff', 'host'],
  ['http://hub:80\u00a0', 'port'],
]

describe('hubOrigin', () => {
  it.each(SAME_AS_URL)('writes %j as URL.origin does', (address) => {
    expect(hubOrigin(address)).toEqual({ ok: true, origin: new URL(address).origin })
  })

  it.each(REFUSED)('refuses %j: %s', (address, reason) => {
    expect(hubOrigin(address)).toEqual({ ok: false, reason })
  })

  it.each(['\u00a0', '\ufeff', '\u2028'])('does not trim %j, as URL does not', (space) => {
    expect(() => new URL(`${space}http://hub`)).toThrow()
    expect(hubOrigin(`${space}http://hub`).ok).toBe(false)
  })

  it('leaves an origin as it is', () => {
    for (const address of SAME_AS_URL) {
      const origin = new URL(address).origin
      expect(hubOrigin(origin)).toEqual({ ok: true, origin })
    }
  })

  it('never answers another origin than URL, over many made-up addresses', () => {
    const pieces = ['http://', 'HTTPS://', 'a', 'B', '.', ':', '::', '0', '1', '443', '80', '[', ']', '/', '@', '-', 'fd00', '192.168.1.2', '%41', ' ', '\\', '?', '#', 'x']
    // A fixed sequence, so that a failure comes back on the next run.
    let state = 1711
    const pick = (count: number): number => {
      state = (state * 48271) % 2147483647
      return state % count
    }
    let answered = 0
    for (let i = 0; i < 60_000; i += 1) {
      const scheme = pieces[pick(2)] ?? ''
      const rest = Array.from({ length: 1 + pick(7) }, () => pieces[pick(pieces.length)] ?? '').join('')
      const bracket = pick(3) === 0 ? `[${rest.replace(/[[\]]/g, '')}]` : rest
      const ours = hubOrigin(scheme + bracket)
      if (!ours.ok) continue
      answered += 1
      expect(ours.origin, scheme + bracket).toBe(new URL(scheme + bracket).origin)
    }
    expect(answered).toBeGreaterThan(2_000)
  })
})
