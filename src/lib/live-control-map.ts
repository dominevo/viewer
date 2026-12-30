export type PlaybackCommand =
  | { kind: 'playRecorded'; deviceId: number; epochMs: number; profile: string }
  /**
   * Move the pointer into a stored CLIP (D575). A clip is another position of
   * the recorded source pointer, so it rides this bridge beside the seek and
   * the scrub and needs no surface of its own — everything after it travels on
   * the clip's file-relative axis unchanged.
   *
   * `offsetMs` from the clip's first sample, always stated. `profile` only
   * when one was picked: a stored file has no session to resolve an adaptive
   * tier against, so absent means the provider's own default.
   */
  | {
      kind: 'playClip'
      deviceId: number
      clipId: string
      /** The `addonId` that holds the file — see the embed's own note. */
      provider: string
      offsetMs: number
      profile?: string
      /** See `LiveViewHandle.playClip`. */
      onlyIfMissing?: boolean
      /** See `LiveViewHandle.playClip`. */
      readonly isLoop?: boolean
    }
  // `stepId`: set when the seek IS a ±jog press (`lib/step-trace.ts`), so the page
  // logs what follows under the press's id, as `stepFrame` does.
  | { kind: 'seek'; epochMs: number; stepId?: string }
  // `dragId` names the scrub gesture (`ui-library/playback/scrub-drag-id`) — optional, carried
  // through to its commit so the hub and the app's own logs join without
  // depending on either clock.
  | { kind: 'scrubStart'; dragId?: string }
  | { kind: 'scrubTo'; epochMs: number; m?: 'fine' | 'coarse'; v?: number }
  | { kind: 'scrubEnd'; epochMs: number }
  | { kind: 'timelineWarm'; epochMs: number }
  | { kind: 'scrubCommit'; epochMs: number; dragId?: string }
  | { kind: 'setRate'; rate: number }
  // `stepId`: the press's correlation id (`lib/step-trace.ts`), logged by the
  // page next to what it sent and what the hub answered (planning#1295).
  | { kind: 'stepFrame'; dir: 1 | -1; stepId?: string }
  | { kind: 'goLive' }
  | { kind: 'startLiveCapture' }
  | { kind: 'stopLiveCapture' }
  /** Cut the frame on screen; the page answers with a `snapshot` message that
   *  carries the same `id`. */
  | { kind: 'snapshot'; id: string }
  /** The commands that follow belong to this timeline gesture; `null` when it is over (`timeline-gesture.ts`). */
  | { kind: 'measureGesture'; id: string | null }
  /**
   * Swap the camera on the ALREADY-BOOTED page, optionally at an instant (D483).
   *
   * The page half has been implemented and spec'd since before this command
   * (`embed/src/embed/set-device-command.ts`); the host simply had no way to
   * ask, so every camera change paid a full page boot — a second WebSocket +
   * auth handshake, a config handshake, a TURN fetch.
   *
   * `atMs` ABSENT ⇒ the new camera opens LIVE. Present, it rides the swap
   * rather than being seeked afterwards, so the swap is flash-free: a
   * swap-then-seek is the "host round-trip, live-first flash" that
   * config-carried seeking exists to remove.
   *
   * NOTE the different global: this is the only command that goes to
   * `__dominevoEmbedPage` rather than `__dominevoEmbed`. The page's own
   * docblock says why — `__dominevoEmbed` is torn down and rebuilt on every
   * camera swap, so the swap itself cannot live on it.
   */
  | {
      kind: 'setDevice'
      deviceId: number
      atMs?: number
      muted?: boolean
      stats?: boolean
      /**
       * WebRTC target for the swapped-to camera. ABSENT ⇒ the page keeps the
       * target it booted with — which is wrong for a quality the operator
       * already picked (the chip shows High while the remount dials
       * `adaptive`). Pass the host's current live target on every swap.
       */
      target?: SetDeviceTarget
      /** Whether the new camera may use the hub's media connection. ABSENT ⇒ as the page was loaded. */
      media?: boolean
    }

/** The embed's adaptive/profile target — mirrors `embedTargetSchema`. */
export type SetDeviceTarget =
  | { readonly kind: 'adaptive' }
  | { readonly kind: 'profile'; readonly profile: string }

/** The payload shape `setDevice` carries — mirrors the embed's
 *  `setDeviceCommandSchema`, which validates it on arrival. Built here so the
 *  two encoders below cannot disagree about it. */
export type SetDeviceValue = {
  readonly deviceId: number
  readonly atMs?: number
  readonly muted?: boolean
  readonly stats?: boolean
  readonly target?: SetDeviceTarget
  readonly media?: boolean
}

export function setDeviceValue(
  cmd: Extract<PlaybackCommand, { kind: 'setDevice' }>,
): SetDeviceValue {
  // Omitted, never sent as `undefined`: the schema reads ABSENT as "keep what
  // the page booted with" (or, for the instant, "open live"), and an explicit
  // undefined would serialise to `null` on the web path and fail validation.
  return {
    deviceId: cmd.deviceId,
    ...(cmd.atMs !== undefined ? { atMs: Math.round(cmd.atMs) } : {}),
    ...(cmd.muted !== undefined ? { muted: cmd.muted } : {}),
    ...(cmd.stats !== undefined ? { stats: cmd.stats } : {}),
    ...(cmd.target !== undefined ? { target: cmd.target } : {}),
    ...(cmd.media !== undefined ? { media: cmd.media } : {}),
  }
}

/** Build the JS to inject into the player WebView. Trailing `true;` satisfies the RN WebView injection contract. */
export function playbackCommandToScript(cmd: PlaybackCommand): string {
  const call = ((): string => {
    switch (cmd.kind) {
      case 'playRecorded': return `window.__dominevoEmbed.playRecorded(${cmd.deviceId},${cmd.epochMs},${JSON.stringify(cmd.profile)})`
      case 'playClip':
        // The id is JSON-quoted, not interpolated bare: a real one is
        // `native:reolink:onboard:0:<base64>` — colons, `+`, `=` — and
        // unquoted it is a syntax error that kills the tap in silence.
        if (cmd.isLoop === true) {
          return `window.__dominevoEmbed.playClip(${cmd.deviceId},${JSON.stringify(cmd.clipId)},${JSON.stringify(cmd.provider)},${Math.max(0, Math.round(cmd.offsetMs))},${JSON.stringify(cmd.profile)},false,true)`
        }
        if (cmd.onlyIfMissing === true) {
          return `window.__dominevoEmbed.playClip(${cmd.deviceId},${JSON.stringify(cmd.clipId)},${JSON.stringify(cmd.provider)},${Math.max(0, Math.round(cmd.offsetMs))},${JSON.stringify(cmd.profile)},true)`
        }
        return cmd.profile !== undefined
          ? `window.__dominevoEmbed.playClip(${cmd.deviceId},${JSON.stringify(cmd.clipId)},${JSON.stringify(cmd.provider)},${Math.max(0, Math.round(cmd.offsetMs))},${JSON.stringify(cmd.profile)})`
          : `window.__dominevoEmbed.playClip(${cmd.deviceId},${JSON.stringify(cmd.clipId)},${JSON.stringify(cmd.provider)},${Math.max(0, Math.round(cmd.offsetMs))})`
      case 'seek':
        return cmd.stepId !== undefined
          ? `window.__dominevoEmbed.seek(${cmd.epochMs},${JSON.stringify(cmd.stepId)})`
          : `window.__dominevoEmbed.seek(${cmd.epochMs})`
      case 'scrubStart':
        return cmd.dragId !== undefined
          ? `window.__dominevoEmbed.scrubStart(${JSON.stringify(cmd.dragId)})`
          : `window.__dominevoEmbed.scrubStart()`
      case 'scrubTo':
        // The mapping hint rides as two positional scalars — both or neither
        // (the embed and the hub each drop half-hints whole).
        return cmd.m !== undefined && cmd.v !== undefined
          ? `window.__dominevoEmbed.scrubTo(${cmd.epochMs},${JSON.stringify(cmd.m)},${Math.round(cmd.v)})`
          : `window.__dominevoEmbed.scrubTo(${cmd.epochMs})`
      case 'scrubEnd': return `window.__dominevoEmbed.scrubEnd(${cmd.epochMs})`
      case 'timelineWarm': return `window.__dominevoEmbed.timelineWarm(${cmd.epochMs})`
      case 'scrubCommit':
        return cmd.dragId !== undefined
          ? `window.__dominevoEmbed.scrubCommit(${cmd.epochMs},${JSON.stringify(cmd.dragId)})`
          : `window.__dominevoEmbed.scrubCommit(${cmd.epochMs})`
      case 'setRate': return `window.__dominevoEmbed.setRate(${cmd.rate})`
      case 'stepFrame':
        return cmd.stepId !== undefined
          ? `window.__dominevoEmbed.stepFrame(${cmd.dir},${JSON.stringify(cmd.stepId)})`
          : `window.__dominevoEmbed.stepFrame(${cmd.dir})`
      case 'goLive': return `window.__dominevoEmbed.goLive()`
      case 'startLiveCapture': return `window.__dominevoEmbed.startLiveCapture()`
      case 'stopLiveCapture': return `window.__dominevoEmbed.stopLiveCapture()`
      case 'snapshot': return `window.__dominevoEmbed.snapshot(${JSON.stringify(cmd.id)})`
      case 'measureGesture': return `window.__dominevoEmbed.measureGesture(${JSON.stringify(cmd.id)})`
      // `__dominevoEmbedPage`, not `__dominevoEmbed` — see the command's docblock.
      // JSON.stringify: the payload may carry a nested `target`, and a hand-
      // built `{key:value}` literal cannot quote nested keys safely.
      case 'setDevice':
        return `window.__dominevoEmbedPage.setDevice(${JSON.stringify(setDeviceValue(cmd))})`
    }
  })()
  return `try{${call}}catch(e){}; true;`
}

/**
 * Web transport encoder — symmetric to `playbackCommandToScript` (iOS injectedJS).
 * Maps the SHARED `PlaybackCommand` vocabulary onto the `command` object the
 * embed's browser `onHostCommand` switch accepts (see `EmbedPlayerPage`): the
 * postMessage path reads `command.value` for seek/scrub/setRate (NOT the
 * injectedJS `epochMs`/`rate` positional form). Wrapped by `useEmbedIframe`'s
 * `postCommand` into the `{ type:'embed-command', command }` envelope.
 */
export type PlaybackCommandMessage =
  | { readonly kind: 'playRecorded'; readonly deviceId: number; readonly epochMs: number; readonly profile: string }
  | {
      readonly kind: 'playClip'
      readonly deviceId: number
      readonly clipId: string
      readonly offsetMs: number
      readonly profile?: string
      readonly onlyIfMissing?: boolean
      /** See `LiveViewHandle.playClip`. */
      readonly isLoop?: boolean
    }
  | { readonly kind: 'seek'; readonly value: number; readonly stepId?: string }
  | { readonly kind: 'scrubStart'; readonly dragId?: string }
  | { readonly kind: 'scrubTo'; readonly value: number; readonly m?: 'fine' | 'coarse'; readonly v?: number }
  | { readonly kind: 'scrubEnd'; readonly value: number }
  | { readonly kind: 'timelineWarm'; readonly value: number }
  | { readonly kind: 'scrubCommit'; readonly value: number; readonly dragId?: string }
  | { readonly kind: 'setRate'; readonly value: number }
  | { readonly kind: 'stepFrame'; readonly dir: 1 | -1; readonly stepId?: string }
  | { readonly kind: 'goLive' }
  | { readonly kind: 'startLiveCapture' }
  | { readonly kind: 'stopLiveCapture' }
  | { readonly kind: 'snapshot'; readonly id: string }
  | { readonly kind: 'measureGesture'; readonly id: string | null }
  | { readonly kind: 'setDevice'; readonly value: SetDeviceValue }

export function playbackCommandToMessage(cmd: PlaybackCommand): PlaybackCommandMessage {
  switch (cmd.kind) {
    case 'playRecorded': return { kind: 'playRecorded', deviceId: cmd.deviceId, epochMs: cmd.epochMs, profile: cmd.profile }
    case 'playClip': {
      const base = {
        kind: 'playClip',
        deviceId: cmd.deviceId,
        clipId: cmd.clipId,
        provider: cmd.provider,
        offsetMs: Math.max(0, Math.round(cmd.offsetMs)),
        ...(cmd.onlyIfMissing === true ? { onlyIfMissing: true } : {}),
        ...(cmd.isLoop === true ? { isLoop: true } : {}),
      } as const
      return cmd.profile !== undefined ? { ...base, profile: cmd.profile } : base
    }
    case 'seek':
      return cmd.stepId !== undefined
        ? { kind: 'seek', value: cmd.epochMs, stepId: cmd.stepId }
        : { kind: 'seek', value: cmd.epochMs }
    case 'scrubStart':
      return cmd.dragId !== undefined ? { kind: 'scrubStart', dragId: cmd.dragId } : { kind: 'scrubStart' }
    case 'scrubTo':
      return cmd.m !== undefined && cmd.v !== undefined
        ? { kind: 'scrubTo', value: cmd.epochMs, m: cmd.m, v: Math.round(cmd.v) }
        : { kind: 'scrubTo', value: cmd.epochMs }
    case 'scrubEnd': return { kind: 'scrubEnd', value: cmd.epochMs }
    case 'timelineWarm': return { kind: 'timelineWarm', value: cmd.epochMs }
    case 'scrubCommit':
      return cmd.dragId !== undefined
        ? { kind: 'scrubCommit', value: cmd.epochMs, dragId: cmd.dragId }
        : { kind: 'scrubCommit', value: cmd.epochMs }
    case 'setRate': return { kind: 'setRate', value: cmd.rate }
    case 'stepFrame':
      return cmd.stepId !== undefined
        ? { kind: 'stepFrame', dir: cmd.dir, stepId: cmd.stepId }
        : { kind: 'stepFrame', dir: cmd.dir }
    case 'goLive': return { kind: 'goLive' }
    case 'startLiveCapture': return { kind: 'startLiveCapture' }
    case 'stopLiveCapture': return { kind: 'stopLiveCapture' }
    case 'snapshot': return { kind: 'snapshot', id: cmd.id }
    case 'measureGesture': return { kind: 'measureGesture', id: cmd.id }
    case 'setDevice': return { kind: 'setDevice', value: setDeviceValue(cmd) }
  }
}

/**
 * The kind and the pointer-relevant numbers of a command, for the step trace
 * (planning#1295): which seek / rate change followed a press, and where to.
 * Takes either transport's shape — and `unknown`, because the web host's
 * channel carries commands as a loose union — and returns nothing it cannot
 * read as a finite number.
 */
export function describeStepCommand(command: unknown): { kind: string; epochMs?: number; rate?: number } {
  if (typeof command !== 'object' || command === null || !('kind' in command)) return { kind: 'unknown' }
  const kind = typeof command.kind === 'string' ? command.kind : 'unknown'
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const epoch = 'epochMs' in command ? num(command.epochMs) : 'value' in command && kind !== 'setRate' ? num(command.value) : undefined
  const rate = 'rate' in command ? num(command.rate) : 'value' in command && kind === 'setRate' ? num(command.value) : undefined
  return {
    kind,
    ...(epoch === undefined ? {} : { epochMs: epoch }),
    ...(rate === undefined ? {} : { rate }),
  }
}
