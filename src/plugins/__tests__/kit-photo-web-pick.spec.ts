// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { webPhotoPickers } from '../kit-photo-pickers.js'

/** The input the browser was asked to open, answered with these files. */
function answering(files: readonly File[]): { readonly inputs: HTMLInputElement[] } {
  const inputs: HTMLInputElement[] = []
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
    inputs.push(this)
    Object.defineProperty(this, 'files', { value: files })
    this.dispatchEvent(new Event(files.length === 0 ? 'cancel' : 'change'))
  })
  return { inputs }
}
afterEach(() => vi.restoreAllMocks())

describe('a photo in a browser', () => {
  it('comes from its own chooser, which is asked for photos only and at once', async () => {
    const { inputs } = answering([new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' })])
    const pick = webPhotoPickers(false).pick('library', 4)
    // In the tap itself: a browser refuses one that waits.
    expect(inputs).toHaveLength(1)
    const picked = await pick
    expect(inputs[0]).toMatchObject({ type: 'file', accept: 'image/*', multiple: true })
    expect(inputs[0]?.hasAttribute('capture')).toBe(false)
    expect(picked).toMatchObject({ state: 'picked', photos: [{ size: 3 }] })
    expect(document.querySelector('input')).toBeNull()
  })

  it('and from the camera where the pointer is a finger', async () => {
    const { inputs } = answering([])
    expect(webPhotoPickers(false).offered).toEqual(['library'])
    expect(webPhotoPickers(true).offered).toEqual(['camera', 'library'])
    expect(await webPhotoPickers(true).pick('camera', 4)).toEqual({ state: 'picked', photos: [] })
    expect(inputs[0]?.getAttribute('capture')).toBe('environment')
    expect(inputs[0]?.multiple).toBe(false)
  })
})
