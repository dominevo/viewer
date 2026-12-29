/**
 * use-page-camera — which camera the player page is on, and the commands of its host that change it (planning#1368):
 * `takeCamera`, `giveBackCamera`, the in-place `setDevice` and the renewed token. The messages and their order are
 * described in `src/lib/page-camera.ts`.
 */
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createSystem, type System } from '@dominevo/sdk'
import { QueryClient } from '@tanstack/react-query'
import { COMMAND_MUTATION_DEFAULTS } from '../../../src/app/mutation-defaults'
import {
  PAGE_CAMERA_MESSAGE,
  PAGE_CAP_WAITING,
  type PageCameraReport,
} from '../../../src/lib/page-camera'
import {
  emitHost,
  onEmbeddingHostCommand,
  onHostCommand,
  type ConfigResult,
} from './host-bridge'
import { createPageMedia, type PageMedia } from '../live-media/page-media'
import { createPlayerAttachment, type PlayerAttachment } from './player-attachment'
import { parseTakeCamera, requestOf, type PlayerPageConfig } from './player-config'
import { parseSetDeviceCommand, type SetDeviceCommand } from './set-device-command'

/**
 * The capabilities this page advertises. Names are matched literally by the
 * host — never renamed, only added to, because an older host looking for a
 * string that has moved would fall back forever without saying why.
 */
export const PAGE_CAPABILITIES: readonly string[] = [
  /** `setDevice` swaps the camera on the booted page. */
  'setDevice',
  /** ...and accepts the instant to open at, so the swap is flash-free. */
  'setDevice.atMs',
  /**
   * Host pushes a renewed access token (D812). The host renews; the page
   * never holds a refresh token — two refreshers would race the rotation.
   */
  'setToken',
  /** The page can wait without a camera, take one and give it back. */
  PAGE_CAP_WAITING,
]

/**
 * How long a hub connection stays after another took its place. What the old camera asked last — end its session, stop
 * its microphone — may still be waiting to leave, and closing would drop it. The client itself gives up on a command
 * it could not send for this long, so there is nothing to wait for beyond it.
 */
export const RETIRED_HUB_LINGER_MS = 5_000

function buildAttachment(
  input: Pick<PlayerAttachment, 'key' | 'config' | 'box'> & { readonly system: System | null },
): PlayerAttachment {
  const { serverUrl, token } = input.config
  return createPlayerAttachment({
    ...input,
    system: input.system ?? createSystem({ serverUrl, token }),
    queryClient: new QueryClient({
      defaultOptions: {
        queries: { retry: false, refetchOnWindowFocus: false },
        mutations: COMMAND_MUTATION_DEFAULTS,
      },
    }),
  })
}

export interface PageCamera {
  /** The host has taken over from the configuration the page was loaded with. */
  readonly spoken: boolean
  /** The camera the page is on; `null` while it waits. */
  readonly attachment: PlayerAttachment | null
  /** The in-place swap inside this attachment, if any. */
  readonly swap: SetDeviceCommand | null
  readonly authToken: string | null
  /** The hub's media connection. It stays when the camera changes, and is made when a camera first uses it. */
  readonly media: PageMedia
}

export function usePageCamera(configResult: ConfigResult<PlayerPageConfig> | null): PageCamera {
  /**
   * What the host said since the page loaded: the camera it lent, `null` once
   * it took it back. `undefined` until it speaks, and then the page is on the
   * camera it was loaded with, if any.
   */
  const [taken, setTaken] = useState<PlayerAttachment | null | undefined>(undefined)

  // In-place camera swap (`setDevice`): the host changes the camera on this
  // ALREADY-BOOTED page instead of loading a fresh one — the SDK system
  // (WebSocket), query client and TURN cache survive; only the player
  // component remounts (via `key`), which recreates the video element so the
  // previous camera's last frame can never linger across the swap.
  const [swap, setSwap] = useState<SetDeviceCommand | null>(null)
  // Live access token — boot config, then every host `setToken` push (D812).
  // Kept on the PAGE so a camera swap never reverts to the expired boot JWT.
  const [authToken, setAuthToken] = useState<string | null>(null)
  const [media] = useState(() => createPageMedia(emitHost, emitHost))
  const systemRef = useRef<System | null>(null)
  const authTokenRef = useRef<string | null>(null)
  authTokenRef.current = authToken

  // The camera the page was loaded with, built from the resolved token: once,
  // and not at all when the host has already spoken.
  const bootRef = useRef<PlayerAttachment | null>(null)
  if (
    bootRef.current === null &&
    taken === undefined &&
    configResult !== null &&
    configResult.ok &&
    !('waiting' in configResult.config)
  ) {
    const { config } = configResult
    media.hub.remember(config.serverUrl, config.hubFeatures)
    bootRef.current = buildAttachment({ key: 'boot', config, system: null })
  }
  if (taken !== undefined) bootRef.current = null
  const attachment = taken === undefined ? bootRef.current : taken
  const attachmentRef = useRef<PlayerAttachment | null>(null)
  attachmentRef.current = attachment

  const waitsFromBoot =
    taken === undefined && configResult !== null && configResult.ok && 'waiting' in configResult.config

  const retiredRef = useRef(new Map<System, number>())
  const retire = (system: System): void => {
    const timer = window.setTimeout(() => {
      retiredRef.current.delete(system)
      system.close()
    }, RETIRED_HUB_LINGER_MS)
    retiredRef.current.set(system, timer)
  }

  const applyToken = (raw: unknown): void => {
    if (typeof raw !== 'string' || raw.length === 0) return
    if (authTokenRef.current === raw) return
    const system = systemRef.current
    if (system === null) return
    authTokenRef.current = raw
    if (attachmentRef.current === null) {
      // Nobody uses the connection, and the last camera's farewells may still be in it.
      systemRef.current = createSystem({ serverUrl: system.serverUrl, token: raw })
      retire(system)
      setAuthToken(raw)
      return
    }
    system.setToken(raw)
    // WS connectionParams are sent once at handshake — without reconnect the
    // socket keeps the expired access token and dies at the 2 h mark.
    system.reconnect()
    setAuthToken(raw)
  }

  useEffect(() => {
    let takes = 0
    const applyDevice = (raw: unknown): void => {
      const cmd = parseSetDeviceCommand(raw)
      // One that comes while the page waits draws nothing, and is dropped when a camera is taken.
      if (cmd) setSwap(cmd)
    }
    const answer = (request: string, deviceId: number | null, refused?: string): void => {
      const report: PageCameraReport = {
        type: PAGE_CAMERA_MESSAGE,
        request,
        deviceId,
        ...(refused === undefined ? {} : { refused }),
        caps: PAGE_CAPABILITIES,
      }
      emitHost(report)
    }
    // Both commands are carried out whole before they return, so the last of
    // several is the one that stands. The hub connection is kept: the next
    // camera needs it, and by itself it asks the hub for nothing.
    const release = (): void => {
      const given = attachmentRef.current
      given?.release()
      flushSync(() => {
        setSwap(null)
        setTaken(null)
      })
      // Its answers, and the timers that would have dropped them later.
      given?.queryClient.clear()
    }
    const takeCamera = (raw: unknown): void => {
      const request = requestOf(raw)
      if (request === null) return
      release()
      const cmd = parseTakeCamera(raw)
      if (!cmd.ok) return answer(request, null, cmd.error)
      const { config, box } = cmd.config
      media.hub.remember(config.serverUrl, config.hubFeatures)
      const previous = systemRef.current
      // A renewed token needs a new handshake anyway, so it takes a new connection: this camera starts on it at once,
      // while the old one lets go of the last camera.
      const kept =
        previous !== null &&
        previous.serverUrl === config.serverUrl.replace(/\/+$/, '') &&
        authTokenRef.current === config.token
      const next = buildAttachment({
        key: `taken-${++takes}`,
        config,
        ...(box === undefined ? {} : { box }),
        system: kept ? previous : null,
      })
      if (!kept && previous !== null) retire(previous)
      systemRef.current = next.system
      // Before the player exists, so that nothing it says can arrive ahead of the answer.
      answer(request, config.deviceId)
      flushSync(() => {
        setAuthToken(config.token)
        setTaken(next)
      })
    }
    const giveBackCamera = (raw: unknown): void => {
      const request = requestOf(raw)
      if (request === null) return
      release()
      answer(request, null)
    }
    window.__dominevoEmbedPage = {
      setDevice: applyDevice,
      setToken: applyToken,
      takeCamera,
      giveBackCamera,
      ticketAnswer: media.ticketAnswer,
      channelAnswer: media.channelAnswer,
    }
    // Web (iframe) path: the same commands arrive as `embed-command`
    // messages. Dormant on native (commands are injected JS there).
    const offWeb = onHostCommand((command) => {
      if (command.kind === 'setDevice') {
        applyDevice(command.value)
        return
      }
      if (command.kind === 'setToken') {
        applyToken(command.value)
      }
    })
    const offCamera = onEmbeddingHostCommand((command) => {
      if (command.kind === 'takeCamera') takeCamera(command.value)
      else if (command.kind === 'giveBackCamera') giveBackCamera(command.value)
      else if (command.kind === 'ticketAnswer') media.ticketAnswer(command.value)
      else if (command.kind === 'channelAnswer') media.channelAnswer(command.value)
    })
    return () => {
      if (window.__dominevoEmbedPage) delete window.__dominevoEmbedPage
      offWeb()
      offCamera()
      media.close()
    }
  }, [media])

  const boot = bootRef.current
  useEffect(() => {
    if (boot === null || systemRef.current !== null) return
    systemRef.current = boot.system
    setAuthToken(boot.config.token)
  }, [boot])
  // Torn down on unmount so the WebSocket doesn't leak when the WebView
  // navigates away.
  useEffect(
    () => () => {
      systemRef.current?.close()
      systemRef.current = null
      const retired = retiredRef.current
      retired.forEach((timer, system) => {
        window.clearTimeout(timer)
        system.close()
      })
      retired.clear()
    },
    [],
  )

  // Loaded without a camera: say so, or a host could not tell this page from one that never came up.
  useEffect(() => {
    if (!waitsFromBoot) return
    const report: PageCameraReport = {
      type: PAGE_CAMERA_MESSAGE,
      request: null,
      deviceId: null,
      caps: PAGE_CAPABILITIES,
    }
    emitHost(report)
  }, [waitsFromBoot])

  return { spoken: taken !== undefined, attachment, swap, authToken, media }
}
