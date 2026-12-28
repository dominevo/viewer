/** kit-ai-sheet — what the consent sheet shows for a question (planning#1520, #1665). Pure; the words are `assistant/assistant-consent-model.ts`. */
import { earlierMissing, itemHeld, photosToAsk, type AiConsentItem, type AiConsentNeed } from './kit-ai-consent-items.js'
import type { AiHubCandidate, AiHubHomeCandidate, AiHubReach } from './kit-ai-engine.js'
import { hubReachOf } from './kit-ai-hub-offer.js'
import type { AiEngineChoice } from './kit-ai-types.js'

/** One who may answer, as the sheet names it. */
export interface AiSheetDestination {
  /** `null`: the hub did not say what it is called. */
  readonly provider: string | null
  readonly reach: AiHubReach
  /** Its provider may use what is sent to improve its models. */
  readonly usesYourData: boolean
  /** The others were agreed to before and this one was not, or not with this mark. */
  readonly isNew: boolean
}

export interface AiSheetFacts {
  /** The furthest the text may go. */
  readonly reach: AiHubReach
  /** It is about the data of the house, which these would be given; of nothing else then. */
  readonly home: boolean
  /** How many photos are asked about; 0: texts alone. */
  readonly photos: number
  /** Who may answer a chat; empty for every other text. */
  readonly destinations: readonly AiSheetDestination[]
  /** The earlier messages of the conversation go too. */
  readonly earlier: boolean
  /** This device could not do it, and nobody chose the hub: the sheet may say so. */
  readonly fellBack: boolean
}

/** `null`: there is nothing to ask, the text stays here. */
export function aiSheetOf(need: AiConsentNeed, granted: readonly AiConsentItem[], engineChoice: AiEngineChoice): AiSheetFacts | null {
  const automatic = engineChoice !== 'hub'
  if (typeof need === 'string') return need === 'device' ? null : { reach: need, home: false, photos: 0, destinations: [], earlier: false, fellBack: automatic }
  const held = ({ destinationId, usesYourData }: AiHubCandidate): boolean => itemHeld(granted, { kind: 'online', destinationId, usesYourData })
  const known = need.photos === null && need.destinations.some((one) => one.reach === 'hub-cloud' && held(one))
  return {
    reach: hubReachOf(need.destinations),
    home: false,
    photos: photosToAsk(granted, need),
    destinations: need.destinations.map((one) => ({ provider: one.provider, reach: one.reach, usesYourData: one.usesYourData, isNew: known && one.reach === 'hub-cloud' && !held(one) })),
    earlier: earlierMissing(granted, need),
    fellBack: automatic && !need.picked,
  }
}

/** The same sheet about the data of the house. Who is new is the hub's word; when everybody is, nobody is marked. */
export function aiHomeSheetOf(destinations: readonly AiHubHomeCandidate[]): AiSheetFacts {
  const known = destinations.some((one) => one.reach === 'hub-cloud' && !one.isNew)
  return {
    reach: hubReachOf(destinations),
    home: true,
    photos: 0,
    destinations: destinations.map((one) => ({ provider: one.provider, reach: one.reach, usesYourData: one.usesYourData, isNew: known && one.reach === 'hub-cloud' && one.isNew })),
    earlier: false,
    fellBack: false,
  }
}
