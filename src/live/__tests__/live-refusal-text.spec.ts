import { expect, it } from 'vitest'

import en from '../../../locales/en.json'
import { liveRefusalText } from '../live-refusal-text.js'

const text = (message: string): string => liveRefusalText((key) => `<${key}>`, message)

it('turns the hub’s words into a text that exists, and leaves a sentence alone', () => {
  expect(text('battery-asleep')).toBe('<v2.live.refused.asleep>')
  expect(text('command-unsupported')).toBe('<v2.live.refused.recorded>')
  expect(text('frozen')).toBe('<v2.live.trouble.frozen>')
  expect(text('Connection failed: 502')).toBe('Connection failed: 502')
  expect(text('constructor')).toBe('constructor')
  expect(['no-media-source', 'insecure-address', 'old-hub'].map(text)).toEqual([
    '<v2.live.refused.noMediaSource>',
    '<v2.live.refused.address>',
    '<v2.live.refused.oldHub>',
  ])
  expect(Object.keys(en.v2.live.refused).sort()).toEqual(['address', 'asleep', 'busy', 'camera', 'codec', 'noMediaSource', 'notFound', 'oldHub', 'recorded', 'scope'])
  expect(Object.keys(en.v2.live.trouble).sort()).toEqual(['decoder', 'frozen', 'lost', 'noAnswer', 'noPicture', 'switchedOff'])
  expect(text('switched-off')).toBe('<v2.live.trouble.switchedOff>')
})
