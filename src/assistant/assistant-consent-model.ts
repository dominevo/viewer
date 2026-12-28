/**
 * assistant-consent-model — the words of the sheet that asks before something leaves the device (planning#1520, #1665).
 * Pure.
 *
 * Every sentence is true of what is being sent, and nothing that matters is left for the person to infer:
 *
 * - A text for an app's own work has no name to show: it goes to the hub, or through it to an online service.
 * - A chat names who may answer. One is named in the sentence; several are a list, because any of them may reply. One
 *   whose provider may use what is sent says so, and one that was not there at the last yes is marked as new.
 * - A photo is named as a photo, and the sheet says that the question comes back for the next one. It never does for a
 *   photo that goes to the hub's own model: that is asked once.
 * - The earlier messages of a conversation that was elsewhere until now are named: they go too.
 *
 * The opening sentence ("this phone cannot do it on its own") is true only when the shell fell back to the hub.
 */
import type { AiSheetDestination, AiSheetFacts } from '../plugins/kit-ai-sheet.js'

export interface AssistantConsentRow {
  /** `null`: the hub's own model, or an online service whose name the hub did not say; `nameKey` says which. */
  readonly name: string | null
  readonly nameKey: string
  readonly usesYourData: boolean
  readonly isNew: boolean
}

export interface AssistantConsentText {
  readonly titleKey: string
  /** `null`: the sentence would be false, and is left out. */
  readonly leadKey: string | null
  readonly bodyKey: string
  /** The one the body names; `null` when the body names nobody. */
  readonly named: AssistantConsentRow | null
  /** The list under the body; empty when one alone may answer. */
  readonly rows: readonly AssistantConsentRow[]
  /** What else has to be said, a line each. */
  readonly noteKeys: readonly string[]
}

const rowOf = ({ provider, reach, usesYourData, isNew }: AiSheetDestination): AssistantConsentRow => ({
  name: reach === 'hub-local' ? null : provider,
  nameKey: reach === 'hub-local' ? 'v2.assistant.rowHub' : 'v2.assistant.consent.someService',
  usesYourData,
  isNew,
})

function titleOf({ reach, photos, destinations, earlier }: AiSheetFacts): string {
  const online = reach === 'hub-cloud'
  if (photos > 1) return online ? 'v2.assistant.consent.cloudPhotosTitle' : 'v2.assistant.consent.hubPhotosTitle'
  if (photos === 1) return online ? 'v2.assistant.consent.cloudPhotoTitle' : 'v2.assistant.consent.hubPhotoTitle'
  if (earlier) return online ? 'v2.assistant.consent.cloudChatTitle' : 'v2.assistant.consent.hubChatTitle'
  if (online && destinations.length > 0) return 'v2.assistant.consent.cloudMessagesTitle'
  return online ? 'v2.assistant.consent.cloudTitle' : 'v2.assistant.consent.hubTitle'
}

function bodyOf({ reach, photos, destinations }: AiSheetFacts): string {
  const online = reach === 'hub-cloud'
  if (photos > 0) {
    if (photos > 1) return online ? 'v2.assistant.consent.cloudPhotosBody' : 'v2.assistant.consent.hubPhotosBody'
    return online ? 'v2.assistant.consent.cloudPhotoBody' : 'v2.assistant.consent.hubPhotoBody'
  }
  if (!online) return 'v2.assistant.consent.hubBody'
  if (destinations.length === 0) return 'v2.assistant.consent.cloudBody'
  if (destinations.length === 1) return 'v2.assistant.consent.cloudOneBody'
  return destinations.some((one) => one.isNew) ? 'v2.assistant.consent.cloudChangedBody' : 'v2.assistant.consent.cloudGroupBody'
}

function logOf({ reach, photos }: AiSheetFacts): string {
  if (reach === 'hub-cloud') return photos > 0 ? 'v2.assistant.consent.cloudPhotosLog' : 'v2.assistant.consent.cloudLog'
  return photos > 0 ? 'v2.assistant.consent.hubPhotosLog' : 'v2.assistant.consent.hubLog'
}

export function assistantConsentText(facts: AiSheetFacts): AssistantConsentText {
  const online = facts.reach === 'hub-cloud'
  const only = facts.destinations.length === 1 ? facts.destinations[0] : undefined
  const named = online && only !== undefined ? rowOf(only) : null
  const withPhotos = facts.photos > 0
  return {
    titleKey: titleOf(facts),
    leadKey: facts.fellBack ? 'v2.assistant.consent.lead' : null,
    bodyKey: bodyOf(facts),
    named,
    rows: online && only === undefined ? facts.destinations.map(rowOf) : [],
    noteKeys: [
      ...(named?.usesYourData === true ? ['v2.assistant.consent.usesYourData'] : []),
      ...(facts.earlier ? ['v2.assistant.consent.earlier'] : []),
      ...(withPhotos && online ? ['v2.assistant.consent.everyPhoto'] : []),
      logOf(facts),
    ],
  }
}
