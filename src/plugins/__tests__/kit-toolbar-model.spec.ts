import { describe, expect, it } from 'vitest'

import { MAX_VISIBLE_TOOLBAR_ACTIONS, splitToolbarActions } from '../kit-toolbar-model.js'

const a = (id: string, icon = id, over: { overflow?: boolean } = {}) => ({ id, icon, label: id, onPress: () => undefined, ...over })

describe('splitToolbarActions', () => {
  it('shows at most two actions and puts the rest behind the overflow', () => {
    expect(MAX_VISIBLE_TOOLBAR_ACTIONS).toBe(2)
    const r = splitToolbarActions([a('search'), a('filter'), a('refresh'), a('share')])
    expect(r.visible.map((x) => x.id)).toEqual(['search', 'filter'])
    expect(r.overflow.map((x) => x.id)).toEqual(['refresh', 'share'])
  })
  it('keeps the primary create action (plus) visible and last of the visible ones', () => {
    const r = splitToolbarActions([a('plus'), a('search'), a('refresh')])
    expect(r.visible.map((x) => x.id)).toEqual(['search', 'plus'])
    expect(r.overflow.map((x) => x.id)).toEqual(['refresh'])
  })
  it('keeps plus visible even when it is declared after the others', () => {
    const r = splitToolbarActions([a('search'), a('refresh'), a('share'), a('plus')])
    expect(r.visible.map((x) => x.id)).toEqual(['search', 'plus'])
    expect(r.overflow.map((x) => x.id)).toEqual(['refresh', 'share'])
  })
  it('lets two actions both stay visible with no overflow', () => {
    const r = splitToolbarActions([a('plus'), a('search')])
    expect(r.visible.map((x) => x.id)).toEqual(['search', 'plus'])
    expect(r.overflow).toEqual([])
  })
  it('honours an action that asks to live in the menu', () => {
    const r = splitToolbarActions([a('search'), a('trash', 'trash', { overflow: true })])
    expect(r.visible.map((x) => x.id)).toEqual(['search'])
    expect(r.overflow.map((x) => x.id)).toEqual(['trash'])
  })
  it('is empty for no actions', () => {
    expect(splitToolbarActions([])).toEqual({ visible: [], overflow: [] })
  })
})
