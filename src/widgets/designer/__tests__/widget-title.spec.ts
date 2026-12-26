import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema } from '@dominevo/types/client'

import { everyFormat, stationGauge, titledList } from '../fixtures/designer-fixtures.js'
import { WIDGET_PLACES } from '../create-flow.js'
import { designFromDraft, draftFromRaw, withType, type WidgetDraft } from '../widget-draft.js'

const TITLE = titledList().title
const formatsWithTitle = (draft: WidgetDraft): readonly string[] =>
  Object.entries(designFromDraft(draft).sizes).flatMap(([family, tree]) => (JSON.stringify(tree).includes(TITLE) ? [family] : []))

describe('the title of a list or a grid', () => {
  it('is drawn where there is room, never on a round face, the inline line or a full small list', () => {
    expect(formatsWithTitle(titledList())).toEqual(['accessoryRectangular'])
    expect(formatsWithTitle(everyFormat(titledList(), 'home'))).toEqual(['medium'])
    expect(formatsWithTitle(everyFormat(titledList(2), 'home'))).toEqual(['small', 'medium'])
    expect(formatsWithTitle({ ...everyFormat(titledList(), 'home'), variant: 'grid' })).toEqual(['small', 'medium'])
  })

  it.each(WIDGET_PLACES.flatMap((place) => (['rows', 'grid'] as const).flatMap((variant) => [1, 2, 4].map((count) => [place, variant, count] as const))))(
    'comes back from a stored design: %s %s of %i',
    (place, variant, count) => {
      const draft: WidgetDraft = { ...everyFormat(titledList(count), place), variant }
      const design = designFromDraft(draft)
      expect(WidgetDesignSchema.parse(design)).toEqual(design)
      expect(draftFromRaw(design)?.title).toBe(TITLE)
      expect(draftFromRaw(design)?.variant).toBe(variant)
      expect(draftFromRaw(designFromDraft({ ...draft, title: '' }))?.title).toBe('')
    },
  )

  it('is trimmed, and belongs to lists only', () => {
    expect(draftFromRaw(designFromDraft({ ...titledList(), title: `  ${TITLE} ` }))?.title).toBe(TITLE)
    expect(JSON.stringify(designFromDraft({ ...stationGauge(), title: TITLE }))).not.toContain(TITLE)
    expect(withType(titledList(), 'gauge').title).toBe('')
  })
})
