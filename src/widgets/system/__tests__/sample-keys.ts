import { accessorySample, homeSample, type Translate } from '../system-sample.js'
import { SYSTEM_VIEWS, fitsSystemView } from '../system-widget.js'

/** Every translation key the example numbers of any slot ask for. */
export function systemSampleKeys(): readonly string[] {
  const asked = new Set<string>()
  const t: Translate = (key) => {
    asked.add(key)
    return key
  }
  for (const view of SYSTEM_VIEWS) {
    for (const family of ['small', 'medium', 'large'] as const) if (fitsSystemView(family, view)) homeSample(view, family, t)
    accessorySample(view, t)
    for (const part of ['title', 'detail']) asked.add(`v2.widgets.system.view.${view}.${part}`)
  }
  return [...asked]
}
