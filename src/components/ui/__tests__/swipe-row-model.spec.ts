import { describe, expect, it, vi } from 'vitest'
import { SWIPE_ACTION_WIDTH, checkSwipeActions, restsOpen, swipeAccessibility, swipeOffset, swipeOffered } from '../swipe-row-model.js'

const act = (id: string) => ({ id, label: id.toUpperCase(), onPress: vi.fn() })

describe('swipe row, the arithmetic', () => {
  const width = SWIPE_ACTION_WIDTH * 2

  it('follows the finger to the left and never passes the actions or the closed place', () => {
    expect(swipeOffset(0, -40, width)).toBe(-40)
    expect(swipeOffset(0, -9999, width)).toBe(-width)
    expect(swipeOffset(0, 60, width)).toBe(0)
    expect(swipeOffset(-width, 30, width)).toBe(30 - width)
  })

  it('rests open past half of the actions, or on a fling that way', () => {
    expect(restsOpen(-width * 0.6, 0, width)).toBe(true)
    expect(restsOpen(-width * 0.4, 0, width)).toBe(false)
    expect(restsOpen(-20, -900, width)).toBe(true)
    expect(restsOpen(-width * 0.9, 900, width)).toBe(false)
  })

  it('is offered on a device and in a narrow web window, not in a wide one', () => {
    expect(swipeOffered('ios', 1024)).toBe(true)
    expect(swipeOffered('android', 390)).toBe(true)
    expect(swipeOffered('web', 390)).toBe(true)
    expect(swipeOffered('web', 1440)).toBe(false)
  })

  it('takes one or two actions: a third throws in development and is dropped in production', () => {
    const three = ['a', 'b', 'c'].map(act)
    expect(() => checkSwipeActions(three, true)).toThrow(/at most 2/)
    expect(checkSwipeActions(three, false).map((a) => a.id)).toEqual(['a', 'b'])
  })
})

describe('swipeAccessibility', () => {
  it('names every action for a screen reader and runs the one it asks for', () => {
    const read = act('read')
    const remove = act('delete')
    const props = swipeAccessibility([read, remove])
    expect(props.accessibilityActions).toEqual([{ name: 'read', label: 'READ' }, { name: 'delete', label: 'DELETE' }])
    props.onAccessibilityAction({ nativeEvent: { actionName: 'delete' } })
    expect(remove.onPress).toHaveBeenCalledTimes(1)
    expect(read.onPress).not.toHaveBeenCalled()
    props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } })
    expect(remove.onPress).toHaveBeenCalledTimes(1)
  })
})
