/**
 * What a Row's buttons send: `deviceTiles.run` (a tile action or a stepper's value) and `deviceTiles.runControl`
 * (a control of the device's detail), as the caller. Pending and the failure text are the row's; after a send the
 * tiles are read back (not assumed), and a device still moving is read again shortly. A tile that stands in for a
 * container hands its `choiceFrom` back on both (planning#1420), and a row read under the person's own choice hands
 * that choice back (planning#1543), so the hub runs what the row drew; a `stale` refusal reads the design again too.
 */
import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { DeviceTile, TileChoice } from '@dominevo/types/client'

import { capMutateOrThrow } from '../data/cap-query.js'
import { ncErrorKey } from '../data/nc-errors.js'
import { heroLocale } from '../hero/hero-view.js'
import { log } from '../lib/logger.js'
import { LEVEL_DESIGNS_ROOT, LEVEL_TILES_ROOT, useLevelClient } from './level-client.js'
import type { ActionEffect } from './row-types.js'
import { choiceOf, standInOf } from './stand-in.js'

/** A cover or lock still travelling is read again after this long. */
const MOVING_REREAD_MS = 1500
const HERO_ROOT = ['v2', 'hero'] as const

export interface RowRunner {
  readonly pending: boolean
  /** The last send's failure text, `null` when the last send worked or none was made. */
  readonly error: string | null
  readonly send: (effect: ActionEffect, value?: number | string) => Promise<void>
}

/**
 * `unlocked` is the hub's "the phone was unlocked when the person tapped": a device credential's call on a guarded
 * tile is refused `phone-locked` without it. A tap on the open app is that truth, so it is sent for a guarded
 * device only; nothing else reads it.
 */
function unlockedOf(tile: DeviceTile): { readonly unlocked?: true } {
  return tile.guarded ? { unlocked: true } : {}
}

/** The person's own choices the row was drawn under; empty when there are none. */
export interface RowChoices {
  /** The tile's, for its actions. */
  readonly choice?: TileChoice
  /** The design's, for its controls. */
  readonly designChoice?: TileChoice
}

const choiceField = (choice: TileChoice | undefined): { readonly choice?: TileChoice } => (choice === undefined ? {} : { choice })

export function useRowRunner(deviceId: number, tile: DeviceTile, { choice, designChoice }: RowChoices = {}): RowRunner {
  const { client } = useLevelClient()
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const locale = heroLocale(i18n.language)
  const reread = useCallback((): Promise<void> => {
    void queryClient.invalidateQueries({ queryKey: HERO_ROOT })
    return queryClient.invalidateQueries({ queryKey: LEVEL_TILES_ROOT })
  }, [queryClient])
  const send = useCallback(
    async (effect: ActionEffect, given?: number | string): Promise<void> => {
      if (effect.kind === 'open' || effect.kind === 'remote') return
      // A control's own operand (the hub's toggle word, a step's sign) wins over what the caller holds.
      const value = effect.kind === 'control' && effect.value !== undefined ? effect.value : given
      setError(null)
      if (client === null) {
        setError(t('v2.deviceRow.runFailed'))
        return
      }
      setPending(true)
      try {
        const result =
          effect.kind === 'run'
            ? await capMutateOrThrow(client, 'deviceTiles', 'run', {
                deviceId: tile.authority,
                ref: tile.ref,
                action: effect.action,
                ...(value !== undefined ? { value } : {}),
                ...unlockedOf(tile),
                ...choiceOf(tile),
                ...choiceField(choice),
                locale,
              })
            : await capMutateOrThrow(client, 'deviceTiles', 'runControl', {
                // A control belongs to the design, and the design of a stand-in row is its child's.
                deviceId: standInOf(deviceId, tile)?.device ?? deviceId,
                controlId: effect.controlId,
                ...(value !== undefined ? { value } : {}),
                ...unlockedOf(tile),
                ...choiceOf(tile),
                ...choiceField(designChoice),
                locale,
              })
        if (result.status === 'refused') {
          log.warn('device-levels', 'the hub refused a row action', { deviceId, reason: result.reason })
          setError(t('v2.deviceRow.runFailed'))
          // `stale`: the row drew something the device no longer offers (its tile choice moved). Nothing ran and
          // nothing is sent again; the design is read again with the tiles, so the row redraws what the hub has now.
          if (result.reason === 'stale') void queryClient.invalidateQueries({ queryKey: LEVEL_DESIGNS_ROOT })
        } else if (result.pending) {
          if (timer.current !== null) clearTimeout(timer.current)
          timer.current = setTimeout(() => void reread(), MOVING_REREAD_MS)
        }
      } catch (err: unknown) {
        // The detail goes to the log; the screen shows the app's own translated text.
        log.warn('device-levels', 'a row action failed', { deviceId, error: err instanceof Error ? err.message : String(err) })
        const key = err instanceof Error ? ncErrorKey(err) : undefined
        setError(key !== undefined ? t(key) : t('v2.deviceRow.runFailed'))
      } finally {
        setPending(false)
        await reread()
      }
    },
    [choice, client, designChoice, deviceId, locale, queryClient, reread, t, tile],
  )
  return { pending, error, send }
}
