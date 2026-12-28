/**
 * kit-ai-chat-choices — who may answer a conversation, as one list for an app's picker (planning#1665). Pure.
 *
 * - This device first, when the shell has an engine of it that chats, then the hub: one entry per model it lists, or
 *   ONE entry when it lists none (an older hub, a hub that is not reached or not asked).
 * - The list is grouped by ability: `chat`, and `pictures` for who answers a conversation with photos. A model is in
 *   the group of each ability the hub names for it. An ability none of whose choices can be used is left out: an app
 *   then draws no setting for it.
 * - What each entry can do now is the answer `availability` gives with that entry picked for that ability, to a
 *   conversation OF that ability: without photos in `chat`, with them in `pictures`. The list and a run never
 *   disagree, and the photos of one conversation do not change it. One that cannot be used stays, with its reason.
 * - A hub that lists no models has one pick for the whole conversation (`kit-ai-chat-pick.ts`): only `chat` is listed,
 *   and its entries are judged with the photos the app asks about.
 * - `label` is `null` for this device and for the hub itself: the shell names them in the person's language.
 */
import { AI_DEVICE_CHOICE, AI_HUB_CHOICE, aiHubModelChoice } from './kit-ai-chat-pick.js'
import type { AiChatDestination } from './kit-ai-consent.js'
import type { AiDeviceEngineSnapshot, AiEngineSnapshot, AiHubChat, AiHubEngineSnapshot } from './kit-ai-engine.js'
import type { AiAbility, AiAbilityChoices, AiAvailability, AiChatChoice, AiChatRequirement } from './kit-ai-types.js'

export interface AiChatChoiceFacts extends Omit<AiChatChoice, 'label'> {
  readonly label: string | null
}

export interface AiAbilityChoiceFacts extends Omit<AiAbilityChoices, 'choices'> {
  readonly choices: readonly AiChatChoiceFacts[]
}

type Judge = (requirement: AiChatRequirement) => AiAvailability

/** An engine that names no abilities: it chats, and looks at photos when it says so. */
const abilitiesOf = (sees: boolean): readonly AiAbility[] => (sees ? ['chat', 'pictures'] : ['chat'])

function deviceChoice(engine: AiDeviceEngineSnapshot, availability: AiAvailability): AiChatChoiceFacts {
  const ready = engine.status.state === 'ready' ? engine.status : null
  return {
    id: AI_DEVICE_CHOICE,
    label: null,
    reach: 'device',
    provider: null,
    images: ready?.capabilities.images ?? null,
    abilities: abilitiesOf(ready !== null && ready.capabilities.images !== null),
    features: [],
    contextTokens: ready?.limits.contextTokens ?? null,
    takesExt: false,
    availability,
  }
}

const hubChatOf = (engine: AiHubEngineSnapshot | undefined): AiHubChat | null => (engine?.status.state === 'ready' ? engine.status.chat : null)

function hubChoices(engine: AiHubEngineSnapshot, ability: AiAbility, requirement: AiChatRequirement, judge: (id: string) => AiAvailability): readonly AiChatChoiceFacts[] {
  const chat = hubChatOf(engine)
  if (chat !== null && chat.models.length > 0) {
    return chat.models.filter((model) => model.abilities.includes(ability)).map((model) => {
      const id = aiHubModelChoice(model.id)
      return {
        id,
        label: model.label,
        reach: model.text.reach,
        provider: model.text.provider,
        images: model.images?.ability ?? null,
        abilities: model.abilities,
        features: model.features,
        contextTokens: model.limits.contextTokens,
        takesExt: chat.takesExt,
        availability: judge(id),
      }
    })
  }
  const destination: AiChatDestination | null = (requirement.images === true ? chat?.images?.destination : undefined) ?? chat?.text ?? null
  return [
    {
      id: AI_HUB_CHOICE,
      label: null,
      reach: destination?.reach ?? null,
      provider: destination?.provider ?? null,
      images: chat?.images?.ability ?? null,
      abilities: abilitiesOf(chat !== null && chat.images !== null),
      features: [],
      contextTokens: chat?.limits.contextTokens ?? null,
      takesExt: chat?.takesExt ?? false,
      availability: judge(AI_HUB_CHOICE),
    },
  ]
}

const usable = ({ state }: AiAvailability): boolean => state === 'available' || state === 'consent-needed'

/** `availabilityOf` answers for a requirement by these same snapshots. */
export function aiChatChoices(engines: readonly AiEngineSnapshot[], requirement: AiChatRequirement, availabilityOf: Judge): readonly AiAbilityChoiceFacts[] {
  const chatting = engines.filter((engine) => engine.tasks.includes('chat'))
  const device = chatting.find((engine) => engine.place === 'device')
  const hub = chatting.find((engine) => engine.place === 'hub')
  const listsModels = (hubChatOf(hub)?.models.length ?? 0) > 0

  const group = (ability: 'chat' | 'pictures', images: boolean): AiAbilityChoiceFacts => {
    const judge = (id: string): AiAvailability => availabilityOf({ ...requirement, images, choice: { [ability]: id } })
    const own = device === undefined ? [] : [deviceChoice(device, judge(AI_DEVICE_CHOICE))].filter((choice) => choice.abilities.includes(ability))
    return { ability, choices: [...own, ...(hub === undefined ? [] : hubChoices(hub, ability, requirement, judge))] }
  }
  if (listsModels) return [group('chat', false), group('pictures', true)].filter(({ choices }) => choices.some((choice) => usable(choice.availability)))

  // The photos of one conversation may rule out every choice while the setting is what helps.
  const chats = group('chat', false).choices.some((choice) => usable(choice.availability))
  return chats ? [group('chat', requirement.images === true)] : []
}
