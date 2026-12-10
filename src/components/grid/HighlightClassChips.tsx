/**
 * HighlightClassChips — which detection macro classes light a highlight (grid
 * wall menu, grid builder, camera menu). The stored empty list (= any class)
 * shows as every class ticked; the caller maps the edit back
 * (`highlight-classes.ts`). The class list is `shared/highlight-classes.ts`.
 *
 * One chip that opens the shared selector (planning#1093) — the same idiom as
 * choosing which classes filter a page. A pick list: ticking nothing is a
 * valid answer (it turns detection off), so "Clear" rather than "All". This
 * file is the class vocabulary and the chip's wording, nothing more.
 */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { Selector } from '../ui/selector/index.js'
import { HIGHLIGHT_DETECTION_CLASSES, classesForEditor } from '../../../shared/highlight-classes.js'
import { highlightClassOptions, highlightClassPick, highlightClassesValue } from './highlight-class-model.js'

export function HighlightClassChips({
  selected,
  onChange,
}: {
  readonly selected: readonly string[]
  readonly onChange: (next: string[]) => void
}) {
  const { t } = useTranslation()
  // The stored empty list means "any class": shown as every class ticked.
  const ticked = classesForEditor(selected)
  return (
    <Selector
      kind="multi"
      emptyMeans="none"
      label={t('v2.events.classes')}
      options={highlightClassOptions(HIGHLIGHT_DETECTION_CLASSES, (cls) => t(`v2.library.macroClass.${cls}`))}
      value={ticked}
      onChange={(next) => onChange(highlightClassPick(HIGHLIGHT_DETECTION_CLASSES, next))}
      triggerValue={highlightClassesValue(ticked, HIGHLIGHT_DETECTION_CLASSES.length, t('v2.events.all'))}
      active={false}
      minWidth={240}
      estimatedHeight={320}
      testID="highlight-classes"
    />
  )
}
