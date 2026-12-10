import { describe, expect, it } from 'vitest'

import { classesFromEditor, classesForEditor } from '../../../../shared/highlight-classes.js'
import { highlightClassOptions, highlightClassPick, highlightClassesValue } from '../highlight-class-model.js'

const CLASSES = ['person', 'vehicle', 'animal']

describe('highlight class selector model', () => {
  it('one row per class, labelled by the caller', () => {
    expect(highlightClassOptions(CLASSES, (c) => c.toUpperCase())).toEqual([
      { value: 'person', label: 'PERSON' },
      { value: 'vehicle', label: 'VEHICLE' },
      { value: 'animal', label: 'ANIMAL' },
    ])
  })

  it('a selection keeps known classes only, in the vocabulary’s order', () => {
    expect(highlightClassPick(CLASSES, ['animal', 'ghost', 'person'])).toEqual(['person', 'animal'])
    expect(highlightClassPick(CLASSES, [])).toEqual([])
  })

  it('the chip says All when every class is ticked, else the count', () => {
    expect(highlightClassesValue(CLASSES, 3, 'All')).toBe('All')
    expect(highlightClassesValue(['person'], 3, 'All')).toBe('1')
    expect(highlightClassesValue([], 3, 'All')).toBe('0')
  })

  it('the stored "any" spelling still reads as every class ticked and writes back as empty', () => {
    const ticked = classesForEditor([])
    expect(classesFromEditor(highlightClassPick(ticked, ticked))).toEqual([])
  })
})
