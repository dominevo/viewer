/**
 * @vitest-environment jsdom
 *
 * The drop zone's state is a depth counter (child elements fire enter/leave pairs), and only drags
 * carrying files count.
 */
import { describe, expect, it, vi } from 'vitest'

import { DROP_ZONE_IDLE, attachDropZone, isDragOver, reduceDropZone, type DropZoneAction } from '../kit-drop-zone-model.js'

describe('reduceDropZone', () => {
  it('stays active while the pointer crosses children (enter, enter, leave) and ends on the last leave', () => {
    const run = (actions: DropZoneAction[]) => actions.reduce(reduceDropZone, DROP_ZONE_IDLE)
    expect(isDragOver(run(['enter', 'enter', 'leave']))).toBe(true)
    expect(isDragOver(run(['enter', 'enter', 'leave', 'leave']))).toBe(false)
  })
  it('a drop clears it, and a stray leave never goes negative', () => {
    const actions: DropZoneAction[] = ['enter', 'enter', 'drop']
    expect(isDragOver(actions.reduce(reduceDropZone, DROP_ZONE_IDLE))).toBe(false)
    expect(reduceDropZone(DROP_ZONE_IDLE, 'leave').depth).toBe(0)
  })
})

function dragEvent(type: string, types: string[], files: File[] = []): Event {
  const event = new Event(type, { cancelable: true, bubbles: true })
  Object.defineProperty(event, 'dataTransfer', { value: { types, files } })
  return event
}

describe('attachDropZone', () => {
  it('lights up and delivers files for a file drag, preventing the browser default on over and drop', () => {
    const el = document.createElement('div')
    const onAction = vi.fn()
    const onFiles = vi.fn()
    attachDropZone(el, { onAction, onFiles })
    const file = new File(['x'], 'x.txt')
    el.dispatchEvent(dragEvent('dragenter', ['Files']))
    const over = dragEvent('dragover', ['Files'])
    el.dispatchEvent(over)
    const drop = dragEvent('drop', ['Files'], [file])
    el.dispatchEvent(drop)
    expect(onAction.mock.calls).toEqual([['enter'], ['drop']])
    expect(onFiles).toHaveBeenCalledWith([file])
    expect(over.defaultPrevented).toBe(true)
    expect(drop.defaultPrevented).toBe(true)
  })

  it('ignores a drag that is not files (a text selection) and stops listening after cleanup', () => {
    const el = document.createElement('div')
    const onAction = vi.fn()
    const onFiles = vi.fn()
    const detach = attachDropZone(el, { onAction, onFiles })
    const text = dragEvent('dragover', ['text/plain'])
    el.dispatchEvent(dragEvent('dragenter', ['text/plain']))
    el.dispatchEvent(text)
    el.dispatchEvent(dragEvent('drop', ['text/plain']))
    expect(onAction).not.toHaveBeenCalled()
    expect(text.defaultPrevented).toBe(false)
    detach()
    el.dispatchEvent(dragEvent('dragenter', ['Files']))
    expect(onAction).not.toHaveBeenCalled()
    expect(onFiles).not.toHaveBeenCalled()
  })
})
