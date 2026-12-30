/** What a web view that was given one page takes to be that page again. */
import { expect, it } from 'vitest'

import { isSamePage } from '../same-page.js'

const LOCAL = 'file:///var/mobile/Containers/Data/My%20App/abc.html#mode=player'
const REMOTE = 'https://Hub.example.test:443/viewer/dominevo/embed/index.html?mode=player'

it.each([
  [LOCAL, LOCAL],
  [LOCAL, 'file:///var/mobile/Containers/Data/My%20App/abc.html'],
  [LOCAL, 'file:///var/mobile/Containers/Data/My App/abc.html#other'],
  [LOCAL, 'file:///private/var/mobile/Containers/Data/My%20App/abc.html#mode=player'],
  [REMOTE, REMOTE],
  [REMOTE, `${REMOTE}#x`],
  [REMOTE, 'https://hub.example.test/viewer/dominevo/embed/index.html?mode=player'],
  ['http://hub.example.test/a?mode=player', 'HTTP://hub.example.test:80/a?mode=player'],
])('given %s, %s is the page itself', (given, asked) => {
  expect(isSamePage(asked, given)).toBe(true)
})

it.each([
  [LOCAL, 'file:///var/mobile/Containers/Data/My%20App/other.html#mode=player'],
  [LOCAL, REMOTE],
  [REMOTE, 'https://hub.example.test.other.test/viewer/dominevo/embed/index.html?mode=player'],
  [REMOTE, 'https://hub.example.test:8443/viewer/dominevo/embed/index.html?mode=player'],
  [REMOTE, 'http://hub.example.test/viewer/dominevo/embed/index.html?mode=player'],
  [REMOTE, 'https://hub.example.test/viewer/dominevo/embed/other.html?mode=player'],
  [REMOTE, 'https://hub.example.test/viewer/dominevo/embed/index.html?mode=grid'],
  [REMOTE, 'about:blank'],
  [REMOTE, 'data:text/html,x'],
  // A broken escape is compared as written, and throws nothing.
  [REMOTE, 'https://hub.example.test/%E0%A4'],
])('given %s, %s is another', (given, asked) => {
  expect(isSamePage(asked, given)).toBe(false)
})
