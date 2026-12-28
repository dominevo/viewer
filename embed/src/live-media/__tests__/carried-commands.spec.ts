import { expect, it } from 'vitest'
import { type CarriedCommand, isStray, withCommand } from '../carried-commands'

const heldAfter = (...asked: string[]): string[] =>
  asked
    .reduce<readonly CarriedCommand<null>[]>((held, what) => withCommand(held, { what, run: () => true }), [])
    .map(({ what }) => what)

it.each([
  ['a new recording replaces a clip, but not the speed', ['setRate', 'playClip', 'playRecorded'], ['setRate', 'playRecorded']],
  ['a move inside a clip needs the clip', ['playClip', 'seek'], ['playClip', 'seek']],
  ['a drag ends at its last place', ['seek', 'scrubStart', 'scrubCommit'], ['scrubCommit']],
  ['a move makes an older recording pointless', ['playRecorded', 'seek'], ['seek']],
  ['the last speed is the one that counts', ['playRecorded', 'setRate', 'setRate'], ['playRecorded', 'setRate']],
  ['back to live leaves nothing to do', ['setRate', 'playClip', 'seek', 'goLive'], []],
])('%s', (_name, asked, held) => {
  expect(heldAfter(...asked)).toEqual(held)
})

it('takes a still for a stray sample outside a drag only', () => {
  const drag = [{ what: 'scrubStart', run: () => true }]
  expect(isStray([], 'scrubTo')).toBe(true)
  expect(isStray(drag, 'scrubTo')).toBe(false)
  expect(isStray([], 'seek')).toBe(false)
})
