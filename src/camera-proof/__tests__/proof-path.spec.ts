import { describe, expect, it } from 'vitest'

import { cameraOfPath, pathOfCamera } from '../proof-path.js'

describe('the address the camera page bundle opens on', () => {
  it.each([
    { deviceId: 12, atMs: null, carried: false },
    { deviceId: 12, atMs: 1_700_000_000_000, carried: true },
  ])('comes back as it was given: %o', (camera) => expect(cameraOfPath(pathOfCamera(camera))).toEqual(camera))

  it('names no camera for anything else', () => {
    for (const path of ['/', '/camera/', '/camera/abc', '/camera/12/more', '/events?id=12']) expect(cameraOfPath(path)).toBeNull()
  })
})
