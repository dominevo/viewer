/**
 * The trial that compares the native live picture with the page player, on one device and one camera, with one tap:
 * each player runs alone for `seconds`, and one line says the time to the first picture, the delay of the bridge and
 * the memory of the app's process for both. The app gives the page player and says when it has its first picture;
 * nothing here knows an address beyond the source it is given, and the line names none.
 */
import { type ReactElement, useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { type LivePictureSource, LivePictureView, type LivePictureViewRef, livePictureFootprintMb } from './index'
import { comparisonLine, measurePlayer, type PlayerMeasure, type PlayerNumbers } from './measure'

/** What the app tells of its page player. `bridge`: the page's own `Date.now()` when a message left it. */
export interface PageProbe {
  firstPicture(): void
  bridge(sentAtMs: number): void
}

export interface LivePictureComparisonProps {
  readonly source: LivePictureSource
  /** How long each player runs. */
  readonly seconds?: number
  /** A ticket for one dial of the native view, over the app's signed-in connection. */
  readonly ticket: () => Promise<string | null>
  /** For an http address: the hub's answer to the offer. */
  readonly channelAnswer?: (offer: string) => Promise<string | null>
  /** Today's player of the same camera, mounted while it is measured. */
  readonly page: (probe: PageProbe) => ReactElement
  /** Starts without the tap, for a run nobody watches. */
  readonly startsByItself?: boolean
  readonly onDone?: (line: string, numbers: readonly PlayerNumbers[]) => void
}

type Phase = 'idle' | 'native' | 'page' | 'done'
const MEMORY_EVERY_MS = 250
const DEFAULT_SECONDS = 20

export function LivePictureComparison({ source, seconds = DEFAULT_SECONDS, ticket, channelAnswer, page, startsByItself = false, onDone }: LivePictureComparisonProps): ReactElement {
  const [phase, setPhase] = useState<Phase>(startsByItself ? 'native' : 'idle')
  const [line, setLine] = useState('')
  const view = useRef<LivePictureViewRef>(null)
  const measure = useRef<PlayerMeasure | null>(null)
  const taken = useRef<readonly PlayerNumbers[]>([])

  useEffect(() => {
    if (phase !== 'native' && phase !== 'page') return undefined
    const running = measurePlayer(phase, Date.now())
    measure.current = running
    running.memory(livePictureFootprintMb())
    const memory = setInterval(() => running.memory(livePictureFootprintMb()), MEMORY_EVERY_MS)
    const end = setTimeout(() => {
      taken.current = [...taken.current, running.numbers()]
      if (phase === 'native') return setPhase('page')
      const said = comparisonLine(taken.current)
      setLine(said)
      onDone?.(said, taken.current)
      return setPhase('done')
    }, seconds * 1000)
    return () => {
      clearInterval(memory)
      clearTimeout(end)
      measure.current = null
    }
  }, [phase, seconds, onDone])

  const start = useCallback(() => {
    taken.current = []
    setLine('')
    setPhase('native')
  }, [])
  const probe = useRef<PageProbe>({
    firstPicture: () => measure.current?.firstPicture(Date.now()),
    bridge: (sentAtMs) => measure.current?.bridge(sentAtMs, Date.now()),
  })

  return (
    <View style={{ flex: 1 }}>
      <View style={{ width: '100%', aspectRatio: 16 / 9 }}>
        {phase === 'native' ? (
          <LivePictureView
            ref={view}
            style={{ flex: 1 }}
            source={source}
            muted
            onTicketNeeded={(event) => {
              const { id } = event.nativeEvent
              ticket().then((answer) => view.current?.handTicket(id, answer), () => view.current?.handTicket(id, null))
            }}
            onChannelOfferNeeded={(event) => {
              const { id, offer } = event.nativeEvent
              const answered = channelAnswer?.(offer) ?? Promise.resolve(null)
              answered.then((answer) => view.current?.handChannelAnswer(id, answer), () => view.current?.handChannelAnswer(id, null))
            }}
            onPictureState={(event) => {
              if (event.nativeEvent.state === 'playing') measure.current?.firstPicture(Date.now())
            }}
            onPicturePresented={(event) => measure.current?.bridge(event.nativeEvent.sentAtMs, Date.now())}
          />
        ) : null}
        {phase === 'page' ? page(probe.current) : null}
      </View>
      <Pressable accessibilityRole="button" disabled={phase === 'native' || phase === 'page'} onPress={start} style={{ padding: 16 }}>
        <Text>{phase === 'idle' || phase === 'done' ? 'Compare the two players' : `Measuring: ${phase}`}</Text>
      </Pressable>
      <Text selectable style={{ padding: 16 }}>
        {line}
      </Text>
    </View>
  )
}
