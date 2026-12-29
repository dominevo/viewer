/**
 * kit-ai-chat-choices — who may answer a conversation, as one list for an app's picker (planning#1665). Pure.
 *
 * - This device first, when the shell has an engine of it that chats, then every model the hub lists. A hub that is not
 *   reached, or lists none, adds nobody.
 * - The list is grouped by ability, and `chat` is the one there is. Looking at photos is an ability of a model and no
 *   choice: it has no group.
 * - What each entry can do now is what `availability` answers to the SAME requirement with that entry picked: the list
 *   and a run never disagree. One that cannot be used stays, with its reason.
 * - The group is left out while nobody in it could answer a chat at all: an app then draws no setting. That is asked
 *   without the photos and the conversation of the moment, which may rule everybody out while the setting is what helps.
 * - `seeing` is the hub's own model for photos. The hub names its place and not the model: it is known by its name when
 *   exactly one of the listed models that look at photos is at that place.
 * - `label` is `null` for this device: the shell names it in the person's language.
 */
import { AI_DEVICE_CHOICE } from './kit-ai-chat-pick.js'
import type { AiDeviceEngineSnapshot, AiEngineSnapshot, AiHubEngineSnapshot } from './kit-ai-engine.js'
import type { AiAbilityChoices, AiAvailability, AiChatChoice, AiChatRequirement, AiSeeing } from './kit-ai-types.js'

export interface AiChatChoiceFacts extends Omit<AiChatChoice, 'label'> {
  readonly label: string | null
}

export interface AiAbilityChoiceFacts extends Omit<AiAbilityChoices, 'choices'> {
  readonly choices: readonly AiChatChoiceFacts[]
}

type Judge = (requirement: AiChatRequirement) => AiAvailability

function deviceChoice(engine: AiDeviceEngineSnapshot, availability: AiAvailability): AiChatChoiceFacts {
  const ready = engine.status.state === 'ready' ? engine.status : null
  return {
    id: AI_DEVICE_CHOICE,
    label: null,
    reach: 'device',
    provider: null,
    images: ready?.capabilities.images ?? null,
    abilities: ready !== null && ready.capabilities.images !== null ? ['chat', 'pictures'] : ['chat'],
    features: [],
    contextTokens: ready?.limits.contextTokens ?? null,
    takesExt: false,
    owner: null,
    usesYourData: false,
    availability,
  }
}

function hubChoices({ status }: AiHubEngineSnapshot, judge: (id: string) => AiAvailability): readonly AiChatChoiceFacts[] {
  const chat = status.state === 'ready' ? status.chat : null
  if (chat === null) return []
  return chat.models.map((model) => ({
    id: model.id,
    label: model.label,
    reach: model.text.reach,
    provider: model.text.provider,
    images: model.images?.ability ?? null,
    abilities: model.abilities,
    features: model.features,
    contextTokens: model.limits.contextTokens,
    takesExt: chat.takesExt,
    owner: model.text.owner,
    usesYourData: model.text.usesYourData,
    availability: judge(model.id),
  }))
}

function seeingOf({ status }: AiHubEngineSnapshot): AiSeeing | null {
  const chat = status.state === 'ready' ? status.chat : null
  if (chat === null || chat.images === null) return null
  const { destinationId, reach, provider } = chat.images.destination
  const there = chat.models.filter(({ images }) => images !== null && images.destination.destinationId === destinationId)
  return { label: there.length === 1 ? (there[0]?.label ?? null) : null, reach, provider }
}

const usable = ({ state }: AiAvailability): boolean => state === 'available' || state === 'consent-needed'

/** `availabilityOf` answers for a requirement by these same snapshots. */
export function aiChatChoices(engines: readonly AiEngineSnapshot[], requirement: AiChatRequirement, availabilityOf: Judge): readonly AiAbilityChoiceFacts[] {
  const chatting = engines.filter((engine) => engine.tasks.includes('chat'))
  const device = chatting.find((engine) => engine.place === 'device')
  const hub = chatting.find((engine) => engine.place === 'hub')
  const listed = (asked: AiChatRequirement): readonly AiChatChoiceFacts[] => {
    const judge = (id: string): AiAvailability => availabilityOf({ ...asked, choice: { chat: id } })
    return [...(device === undefined ? [] : [deviceChoice(device, judge(AI_DEVICE_CHOICE))]), ...(hub === undefined ? [] : hubChoices(hub, judge))]
  }
  const { languages, reach } = requirement
  const plain: AiChatRequirement = { task: 'chat', languages, ...(reach === undefined ? {} : { reach }) }
  return listed(plain).some((choice) => usable(choice.availability))
    ? [{ ability: 'chat', choices: listed(requirement), seeing: hub === undefined || reach === 'device-only' ? null : seeingOf(hub) }]
    : []
}
