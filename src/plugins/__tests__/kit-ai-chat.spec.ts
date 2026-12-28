/** A chat run: what is sent, what is dropped, what the person sees while it is written (planning#1563). */
import { describe, expect, it } from 'vitest'
import type { AiConsentItem } from '../kit-ai-consent-items.js'
import type { AiChatInput, AiChatProgress, AiChatTurn } from '../kit-ai-types.js'
import { away, yesTo, yesToPhoto } from './kit-ai-chat-pipe-rig.js'
import { HOME_ACCEPTED, EYES, LIMITS, PHOTO_DESTINATION, PHOTO_GRANT, TEXT_DESTINATION, TEXT_GRANT, deviceReady, fakeDeviceEngine, fakeHubEngine, flush, hubChat, hubReady, pretend } from './kit-ai-fakes.js'
import { ALL_AGREED, GUT, rig, type RigOptions } from './kit-ai-run-rig.js'

const person = (text: string, images?: readonly string[]): AiChatTurn => ({ role: 'person', text, ...(images === undefined ? {} : { images }) })
const assistant = (text: string): AiChatTurn => ({ role: 'assistant', text })

function chatRig(options: RigOptions = {}) {
  return rig({
    device: fakeDeviceEngine('device-model', deviceReady(), { translator: false, chat: true }),
    hub: fakeHubEngine(hubReady('hub-local', { chat: hubChat() }), { chat: true, takesImages: true }),
    ...options,
  })
}
function chat(turns: readonly AiChatTurn[], over: Partial<AiChatInput> = {}) {
  const seen: AiChatProgress[] = []
  const input: AiChatInput = { turns, languages: ['de'], onProgress: (progress) => void seen.push(progress), ...over }
  return { seen, input }
}
const textsOf = (turns: readonly { readonly text: string }[] | undefined): readonly string[] => (turns ?? []).map((turn) => turn.text)

describe('a chat run', () => {
  it('sends the whole conversation and answers the text and what was dropped', async () => {
    const r = chatRig()
    const { input } = chat([person('Hallo'), assistant('Ja'), person('Wie geht es')], { instructions: 'Kurz' })
    const run = r.runner.chat(input)
    expect(r.device.runs.chat[0]?.request).toMatchObject({
      instructions: 'Kurz',
      languages: ['de'],
      maxOutputChars: 50,
      reach: 'device',
      turns: [
        { role: 'person', text: 'Hallo', images: [] },
        { role: 'assistant', text: 'Ja', images: [] },
        { role: 'person', text: 'Wie geht es', images: [] },
      ],
    })
    r.device.runs.chat[0]?.finish(GUT)
    expect(await run.result).toEqual({ status: 'done', reach: 'device', text: 'Gut', truncated: false, droppedTurns: 0 })
  })

  it('answers and logs where the text really went, narrower or wider than the first choice, and refuses a place that is not one', async () => {
    const photos = { destination: { ...PHOTO_DESTINATION, reach: 'hub-cloud' }, ability: EYES, maxTotalBytes: 1500 } as const
    const granted = [TEXT_GRANT, yesToPhoto('photo-1', 'model-p')] as const
    const started = () => {
      const r = chatRig({
        hub: fakeHubEngine(hubReady('hub-local', { chat: hubChat({ images: photos }) }), { chat: true, takesImages: true }),
        settings: { ...ALL_AGREED, consent: { loaded: true, granted: [...granted, away()] } },
      })
      return { r, run: r.runner.chat(chat([person('Was', ['photo-1']), assistant('Haus'), person('Und dann')], { conversation: 'c-1' }).input) }
    }
    const narrower = started()
    expect(narrower.r.hub.runs.chat[0]?.request.reach).toBe('hub-cloud')
    // The photo is left out with its exchange: what is asked again goes where a text goes.
    narrower.r.hub.runs.chat[0]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    narrower.r.hub.runs.chat[1]?.finish({ status: 'done', value: { text: 'Gut', truncated: false, reach: 'hub-local' } })
    expect(await narrower.run.result).toEqual({ status: 'done', reach: 'hub-local', text: 'Gut', truncated: false, droppedTurns: 2 })
    expect(narrower.r.messages().at(-1)).toContain('reach=hub-local outcome=done')

    const unsaid = started()
    unsaid.r.hub.runs.chat[0]?.finish(GUT)
    expect(await unsaid.run.result).toMatchObject({ status: 'done', reach: 'hub-cloud' })

    const nowhere = started()
    nowhere.r.hub.runs.chat[0]?.finish({ status: 'done', value: pretend({ text: 'Gut', truncated: false, reach: 'the moon' }) })
    expect(await nowhere.run.result).toEqual({ status: 'error' })

    const wider = chatRig({
      hub: fakeHubEngine(hubReady('hub-local', { chat: hubChat({ text: [{ ...TEXT_DESTINATION, reach: 'hub-cloud' }] }) }), { chat: true, takesImages: true }),
      settings: { ...ALL_AGREED, consent: { loaded: true, granted: [PHOTO_GRANT, yesTo('model-t')] } },
    })
    const run = wider.runner.chat(chat([person('Was', ['photo-1'])]).input)
    wider.hub.runs.chat[0]?.finish({ status: 'done', value: { text: 'Gut', truncated: false, reach: 'hub-cloud' } })
    expect(await run.result).toMatchObject({ reach: 'hub-cloud' })
  })

  it('a chat the device fails or refuses is never sent to the hub', async () => {
    for (const failure of [{ status: 'refused', by: 'guardrail' }, { status: 'error' }] as const) {
      const r = chatRig()
      const run = r.runner.chat(chat([person('Hallo')]).input)
      r.device.runs.chat[0]?.finish(failure)
      expect(await run.result).toEqual(failure)
      expect(r.hub.runs.total()).toBe(0)
    }
  })

  it('a hub that does not serve chat says so, and is not called', async () => {
    const r = chatRig({ hub: fakeHubEngine(hubReady()), settings: { ...ALL_AGREED, engineChoice: 'hub' } })
    expect(await r.runner.chat(chat([person('Hallo')]).input).result).toEqual({ status: 'unavailable', reason: 'not-supported' })
    expect(r.hub.runs.total() + r.device.runs.total()).toBe(0)
  })

  it.each([
    ['no turns', []],
    ['a last turn of the assistant', [person('Hallo'), assistant('Ja')]],
    ['a photo on a turn of the assistant', [{ role: 'assistant', text: 'Ja', images: ['a'] }, person('Hallo')]],
    ['a role that is not one', [{ role: 'system', text: 'Ja' }, person('Hallo')]],
    ['a text that is not one', [{ role: 'person', text: 7 }]],
    ['photos that are not ids', [{ role: 'person', text: 'Hallo', images: [7] }]],
  ])('answers error for %s, before any engine', async (_name, turns) => {
    const r = chatRig()
    expect(await r.runner.chat(chat(pretend(turns)).input).result).toEqual({ status: 'error' })
    expect(r.device.runs.total() + r.hub.runs.total()).toBe(0)
  })
})

describe('photos', () => {
  it('a photo in an OLD turn still needs an engine that takes photos, and reaches it as its id', () => {
    const r = chatRig()
    r.runner.chat(chat([person('Was ist das', ['photo-1']), assistant('Ein Haus'), person('Und die Farbe')]).input)
    expect(r.device.runs.total()).toBe(0)
    expect(r.hub.runs.chat[0]?.request.turns.map((turn) => turn.images)).toEqual([['photo-1'], [], []])
  })

  it('hands the hub what the person agreed to, for text and for photos, and a device nothing', () => {
    const sent = (granted: readonly AiConsentItem[]) => {
      const r = chatRig({ settings: { ...ALL_AGREED, consent: { loaded: true, granted } } })
      r.runner.chat(chat([person('Was ist das', ['photo-1'])]).input)
      return r.hub.runs.chat[0]?.request.agreed
    }
    expect(sent([TEXT_GRANT, PHOTO_GRANT])).toEqual({ text: HOME_ACCEPTED, images: HOME_ACCEPTED, textMarks: [] })
    // Only the text was agreed to: the photo is not sent at all.
    expect(sent([TEXT_GRANT, 'hub-cloud'])).toBeUndefined()
    const r = chatRig()
    r.runner.chat(chat([person('Hallo')]).input)
    expect(r.device.runs.chat[0]?.request.agreed).toBeNull()
  })

  it('an empty photo list asks for nothing', () => {
    const r = chatRig()
    r.runner.chat(chat([person('Hallo', [])]).input)
    expect(r.device.runs.chat).toHaveLength(1)
  })

  it('"only this device" with a photo sends NOTHING, wherever the photo is', async () => {
    const r = chatRig({ settings: { ...ALL_AGREED, engineChoice: 'device' } })
    for (const turns of [[person('Was ist das', ['photo-1'])], [person('Was', ['photo-1']), assistant('Ein Haus'), person('Farbe')]]) {
      const { input, seen } = chat(turns)
      expect(await r.runner.chat(input).result).toEqual({ status: 'unavailable', reason: 'images-not-supported' })
      expect(seen).toEqual([])
    }
    expect(r.device.runs.total() + r.hub.runs.total()).toBe(0)
  })

  it('more photos than one run takes: the oldest exchange goes; a last turn with too many is too-long', async () => {
    const r = chatRig()
    r.runner.chat(chat([person('eins', ['a', 'b']), assistant('ja'), person('zwei', ['c'])]).input)
    expect(textsOf(r.hub.runs.chat[0]?.request.turns)).toEqual(['zwei'])
    expect(await r.runner.chat(chat([person('drei', ['a', 'b', 'c'])]).input).result).toEqual({ status: 'too-long', limits: LIMITS })
    expect(r.hub.runs.chat).toHaveLength(1)
  })
})

describe('a conversation that does not fit', () => {
  const long = (letter: string, length = 30): string => letter.repeat(length)

  it('loses its oldest person and assistant turns together, never one of the two, and says how many', async () => {
    const r = chatRig()
    // 5 x 30 characters over a limit of 100: dropping ONE turn (120) or two (90) differ from dropping the pair.
    const run = r.runner.chat(chat([person(long('a')), assistant(long('b')), person(long('c')), assistant(long('d')), person(long('e'))]).input)
    expect(textsOf(r.device.runs.chat[0]?.request.turns)).toEqual([long('c'), long('d'), long('e')])
    r.device.runs.chat[0]?.finish(GUT)
    expect(await run.result).toMatchObject({ status: 'done', droppedTurns: 2 })
  })

  it('drops the pair whole also when one of its turns alone would have been enough', () => {
    const r = chatRig()
    r.runner.chat(chat([person(long('a', 60)), assistant('b'), person(long('c', 60))]).input)
    expect(textsOf(r.device.runs.chat[0]?.request.turns)).toEqual([long('c', 60)])
  })

  it('counts the instructions, and keeps everything that fits exactly', () => {
    const r = chatRig()
    const turns = [person(long('a')), assistant(long('b')), person(long('c'))]
    r.runner.chat(chat(turns, { instructions: long('i', 10) }).input)
    expect(r.device.runs.chat[0]?.request.turns).toHaveLength(3)
    const tight = chatRig()
    tight.runner.chat(chat(turns, { instructions: long('i', 11) }).input)
    expect(tight.device.runs.chat[0]?.request.turns).toHaveLength(1)
  })

  it('never drops the last turn: when it alone does not fit, too-long and no engine', async () => {
    const r = chatRig()
    expect(await r.runner.chat(chat([person('a'), assistant('b'), person(long('c', 101))]).input).result).toEqual({ status: 'too-long', limits: LIMITS })
    expect(r.device.runs.total()).toBe(0)
  })

  it('an engine that counts better and says too-long is asked again without the oldest pair, the SAME engine', async () => {
    const r = chatRig()
    const { input, seen } = chat([person('a'), assistant('b'), person('c'), assistant('d'), person('e')])
    const run = r.runner.chat(input)
    r.device.runs.chat[0]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    expect(textsOf(r.device.runs.chat[1]?.request.turns)).toEqual(['c', 'd', 'e'])
    r.device.runs.chat[1]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    r.device.runs.chat[2]?.finish(GUT)
    expect(await run.result).toMatchObject({ status: 'done', droppedTurns: 4 })
    expect(r.hub.runs.total()).toBe(0)
    expect(seen.filter((progress) => progress.phase === 'thinking')).toHaveLength(1)
  })

  it('ends as too-long when the last turn alone is too long for the engine, and is not asked again after text or a stop', async () => {
    const tooLong = { status: 'too-long', limits: LIMITS } as const
    const alone = chatRig()
    const first = alone.runner.chat(chat([person('a')]).input)
    alone.device.runs.chat[0]?.finish(tooLong)
    expect(await first.result).toEqual(tooLong)

    const turns = [person('a'), assistant('b'), person('c')]
    const wrote = chatRig()
    const second = wrote.runner.chat(chat(turns).input)
    wrote.device.runs.chat[0]?.request.onText('G')
    wrote.device.runs.chat[0]?.finish(tooLong)
    expect(await second.result).toEqual(tooLong)

    const stopped = chatRig()
    const third = stopped.runner.chat(chat(turns).input)
    third.cancel()
    stopped.device.runs.chat[0]?.finish(tooLong)
    await flush()
    expect(await third.result).toEqual({ status: 'cancelled' })
    expect([alone, wrote, stopped].map((r) => r.device.runs.chat.length)).toEqual([1, 1, 1])
  })
})

describe('progress', () => {
  it('is thinking until the first text, then the whole text so far; the last one is the answer', async () => {
    const r = chatRig()
    const { input, seen } = chat([person('Hallo')])
    const run = r.runner.chat(input)
    expect(seen).toEqual([{ phase: 'thinking', text: '' }])
    const engine = r.device.runs.chat[0]
    engine?.request.onText('')
    engine?.request.onText('G')
    engine?.finish(GUT)
    await run.result
    engine?.request.onText('Gut und dir')
    expect(seen).toEqual([
      { phase: 'thinking', text: '' },
      { phase: 'writing', text: 'G' },
      { phase: 'writing', text: 'Gut' },
    ])
  })

  it('a stop while thinking: cancelled at once, the engine told once, nothing after', async () => {
    const r = chatRig()
    const { input, seen } = chat([person('Hallo')])
    const run = r.runner.chat(input)
    run.cancel()
    r.device.runs.chat[0]?.request.onText('G')
    r.device.runs.chat[0]?.finish(GUT)
    expect(await run.result).toEqual({ status: 'cancelled' })
    await flush()
    expect(r.device.runs.chat[0]?.cancels()).toBe(1)
    expect(seen).toEqual([{ phase: 'thinking', text: '' }])
  })

  it('a stop while writing: the app keeps what it was shown, and nothing more arrives', async () => {
    const r = chatRig()
    const { input, seen } = chat([person('Hallo')])
    const run = r.runner.chat(input)
    r.device.runs.chat[0]?.request.onText('Gu')
    run.cancel()
    r.device.runs.chat[0]?.request.onText('Gut')
    r.device.runs.chat[0]?.finish(GUT)
    expect(await run.result).toEqual({ status: 'cancelled' })
    await flush()
    expect(r.device.runs.chat[0]?.cancels()).toBe(1)
    expect(seen.at(-1)).toEqual({ phase: 'writing', text: 'Gu' })
  })

  it('a stop reaches the run that was asked again', async () => {
    const r = chatRig()
    const run = r.runner.chat(chat([person('a'), assistant('b'), person('c')]).input)
    r.device.runs.chat[0]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    run.cancel()
    expect(r.device.runs.chat.map((engine) => engine.cancels())).toEqual([0, 1])
  })

  it('a late word of the attempt that ended is not part of the next answer', async () => {
    const r = chatRig()
    const { input, seen } = chat([person('a'), assistant('b'), person('c')])
    const run = r.runner.chat(input)
    r.device.runs.chat[0]?.finish({ status: 'too-long', limits: LIMITS })
    await flush()
    r.device.runs.chat[0]?.request.onText('alt')
    r.device.runs.chat[1]?.finish(GUT)
    await run.result
    expect(seen.map((progress) => progress.text)).toEqual(['', 'Gut'])
  })

  it('a stop from inside the first thinking sends nothing and frees the engine', async () => {
    const r = chatRig()
    const { input } = chat([person('Hallo')], { onProgress: () => r.runner.cancelAll() })
    expect(await r.runner.chat(input).result).toEqual({ status: 'cancelled' })
    expect(r.device.runs.total()).toBe(0)
    r.runner.chat(chat([person('Hallo')]).input)
    expect(r.device.runs.chat).toHaveLength(1)
  })

  it('an engine that throws on its start is an error, and the engine is free again', async () => {
    const r = chatRig({ device: fakeDeviceEngine('device-model', deviceReady(), { translator: false, chat: true, throwsOnStart: true }) })
    for (const text of ['Hallo', 'Noch da']) expect(await r.runner.chat(chat([person(text)]).input).result).toEqual({ status: 'error' })
    expect(r.hub.runs.total()).toBe(0)
  })

  it('is cut at the output limit, and a listener that throws does not end the run', async () => {
    const r = chatRig()
    const seen: string[] = []
    const run = r.runner.chat(
      chat([person('Hallo')], {
        maxOutputChars: 2,
        onProgress: (progress) => {
          seen.push(progress.text)
          throw new Error('listener broke')
        },
      }).input,
    )
    r.device.runs.chat[0]?.request.onText('Gut')
    r.device.runs.chat[0]?.finish(GUT)
    expect(await run.result).toMatchObject({ status: 'done', text: 'Gu', truncated: true })
    expect(seen).toEqual(['', 'Gu'])
  })
})

describe('the log of a chat', () => {
  it('has counts and lengths, and never a word, an answer or a photo id', async () => {
    const r = chatRig()
    const run = r.runner.chat(chat([person('x'.repeat(95)), assistant('Vertraulich'), person('Geheimnis', ['photo-secret'])], { instructions: 'Kurz' }).input)
    r.hub.runs.chat[0]?.finish({ status: 'done', value: { text: 'Antwort', truncated: false } })
    await run.result
    expect(r.messages()).toEqual([
      'ai-run verb=chat engine=hub reach=hub-local outcome=done ms=0 inputChars=119 outputChars=7 batch=1 turns=3 droppedTurns=2 images=1',
    ])
    const written = JSON.stringify(r.log.lines)
    for (const secret of ['Vertraulich', 'Geheimnis', 'Antwort', 'Kurz', 'photo-secret']) expect(written).not.toContain(secret)
  })
})
