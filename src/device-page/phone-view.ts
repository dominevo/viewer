/**
 * A phone on its page (planning#1422). The hub's summary has a headline only for a device that is somewhere or does something;
 * a phone without a position has neither, and what is known of it leads instead: its battery, else that it is online.
 */
import { deviceIconKey } from '@dominevo/types/client'
import type { HeroModel } from '@dominevo/types'

const BATTERY = 'battery'

export function withPhoneWords(model: HeroModel, word: (key: string) => string): HeroModel {
  if (model.type !== 'personal-device' || model.state !== 'unknown') return model
  const online = word('v2.common.online')
  const title = model.facts.find((fact) => fact.id === BATTERY)?.text
  if (title === undefined) return { ...model, title: { en: online, it: online }, look: { ...model.look, icon: deviceIconKey(model.type, model.role) } }
  // Said by the headline, so not a second time further down.
  return { ...model, title, facts: model.facts.filter((fact) => fact.id !== BATTERY), badges: model.badges.filter((badge) => badge.id !== BATTERY), look: { ...model.look, icon: deviceIconKey(model.type, model.role) } }
}
