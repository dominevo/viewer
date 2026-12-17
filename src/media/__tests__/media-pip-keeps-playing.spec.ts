import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * planning#1319 — react-native-video pauses the player on `applicationWillResignActive` unless
 * `playInBackground` or `playWhenInactive` is set, and iOS starts the automatic picture in picture
 * at that same moment: a paused player never opens the window. The player must keep playing on
 * resign-active whenever it is about to enter picture in picture on leave.
 */
describe('media player keeps playing into picture in picture', () => {
  const source = readFileSync(join(__dirname, '..', 'MediaPlayerScreen.tsx'), 'utf8')

  it('ties playWhenInactive to the same condition as enterPictureInPictureOnLeave', () => {
    const onLeave = /enterPictureInPictureOnLeave=\{([^}]+\))\}/.exec(source)?.[1]
    const inactive = /playWhenInactive=\{([^}]+\))\}/.exec(source)?.[1]
    expect(onLeave).toBeDefined()
    expect(inactive).toBe(onLeave)
  })
})
