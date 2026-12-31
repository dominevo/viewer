/**
 * The default look of the remote (planning#1696): a ring with four arrows and OK, then rows of large keys four across.
 * Which layout wears it, which keys go where and what fits is `remote-default-pad.ts`; a press behaves as on a saved
 * layout (`useKeyPress`). A key the device lacks is not drawn.
 */
import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, withAlpha } from '../../theme/tokens.js'
import {
  CAPTION_HEIGHT,
  KEY_GAP,
  SECTION_GAP,
  TARGET,
  compactRow,
  defaultPadKeys,
  padShape,
  type RingDirection,
} from './remote-default-pad.js'
import { KeyFace, keyLook, useKeyPress, type RemoteKeyPadProps } from './RemoteKeyPad.js'
import { keyName, vocabLocale, type RemoteLayoutButton } from './remote-layout.js'

export interface RemoteDefaultPadProps extends Pick<RemoteKeyPadProps, 'layout' | 'bound' | 'onPress' | 'maxWidth' | 'names' | 'halted'> {
  readonly height?: number
  readonly hidePower?: boolean
}

const ICON_SIZE = 22
/** The OK against the ring. */
const OK_SHARE = 0.41
const ARROW_CROSS = 72

interface PadKeyProps {
  readonly button: RemoteLayoutButton
  readonly onPress: (role: string) => Promise<boolean>
  readonly halted: boolean
  readonly commandName?: string
  readonly width: number
  readonly height: number
  readonly radius: number
  /** Unsaid: the key's own tone on the pad's key colour. */
  readonly background?: string
  readonly position?: { readonly top?: number; readonly bottom?: number; readonly left?: number; readonly right?: number }
  readonly children?: React.ReactNode
}

function PadKey({ button, onPress, halted, commandName, width, height, radius, background, position, children }: PadKeyProps): React.JSX.Element {
  const { colors } = useTheme()
  const { i18n } = useTranslation()
  const press = useKeyPress(button.role, true, halted, onPress)
  const toned = button.tone !== undefined && button.tone !== 'accent'
  const look = keyLook(button.tone === 'accent' ? undefined : button.tone, true, colors)
  const rest = background ?? (toned ? look.background : colors.surfaceHover)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={keyName(button, vocabLocale(i18n.language))}
      testID={`remote-key-${button.id}`}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onPress={press.onPress}
      style={({ pressed }) => [
        styles.key,
        position === undefined ? null : [styles.placed, position],
        { width, height, borderRadius: radius, backgroundColor: pressed ? withAlpha(colors.foreground, 0.14) : rest },
      ]}
    >
      {children ?? <KeyFace button={button} bound commandName={commandName} color={look.foreground} iconSize={ICON_SIZE} />}
    </Pressable>
  )
}

export function RemoteDefaultPad({ layout, bound, onPress, maxWidth, names, height, hidePower, halted = false }: RemoteDefaultPadProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [measured, setMeasured] = useState<number | null>(null)
  const width = measured === null || measured <= 0 ? maxWidth : Math.min(measured, maxWidth)
  const keys = defaultPadKeys(layout, bound, { hidePower })
  const ringed = Object.values(keys.ring).some((key) => key !== null)
  // The power key sits in the corner beside the ring when there is room there, else on a row of its own.
  const cornerFits = ringed && (width - padShape(width, undefined, keys).ring) / 2 >= TARGET + KEY_GAP / 2
  const powerRow = keys.power !== null && !cornerFits
  const shape = padShape(width, height === undefined || !powerRow ? height : height - TARGET - SECTION_GAP, keys)

  const common = { onPress, halted }
  const key = (button: RemoteLayoutButton): React.JSX.Element => (
    <PadKey
      key={button.id}
      button={button}
      commandName={names?.get(button.role)}
      width={shape.keyWidth}
      height={shape.keyHeight}
      radius={RADIUS.xl}
      {...common}
    />
  )
  const row = (buttons: readonly RemoteLayoutButton[]): React.JSX.Element | null =>
    buttons.length === 0 ? null : (
      <View key={buttons[0]!.id} style={styles.row}>
        {buttons.map(key)}
      </View>
    )

  const power =
    keys.power === null || shape.compact ? null : (
      <PadKey
        button={keys.power}
        width={TARGET}
        height={TARGET}
        radius={RADIUS.pill}
        position={powerRow ? undefined : { top: 0, right: 0 }}
        {...common}
      />
    )

  const ringSize = shape.ring
  const ok = Math.min(Math.max(Math.round(ringSize * OK_SHARE), TARGET), ringSize - TARGET * 2)
  const along = Math.max(TARGET, Math.floor((ringSize - ok) / 2))
  const cross = Math.min(ringSize - TARGET * 2, ARROW_CROSS)
  const middle = (ringSize - cross) / 2
  const places: Readonly<Record<RingDirection, { readonly width: number; readonly height: number; readonly position: PadKeyProps['position'] }>> = {
    up: { width: cross, height: along, position: { top: 0, left: middle } },
    down: { width: cross, height: along, position: { bottom: 0, left: middle } },
    left: { width: along, height: cross, position: { left: 0, top: middle } },
    right: { width: along, height: cross, position: { right: 0, top: middle } },
    ok: { width: ok, height: ok, position: { top: (ringSize - ok) / 2, left: (ringSize - ok) / 2 } },
  }

  const group = (buttons: readonly RemoteLayoutButton[], caption: string): React.JSX.Element | null =>
    buttons.length === 0 ? null : (
      <View style={styles.group}>
        <View style={styles.row}>{buttons.map(key)}</View>
        <Text numberOfLines={1} style={[styles.caption, { color: colors.foregroundMuted }]}>
          {caption}
        </Text>
      </View>
    )

  return (
    <View
      testID="remote-default-pad"
      onLayout={(event) => setMeasured(Math.floor(event.nativeEvent.layout.width))}
      style={[styles.pad, { maxWidth }, height === undefined ? null : { height }]}
    >
      {powerRow && power !== null ? <View style={styles.powerRow}>{power}</View> : null}
      {ringed ? (
        <View style={styles.ringRow}>
          <View testID="remote-ring" style={{ width: ringSize, height: ringSize, borderRadius: RADIUS.pill, backgroundColor: colors.surfaceHover }}>
            {(['up', 'down', 'left', 'right', 'ok'] as const).map((direction) => {
              const button = keys.ring[direction]
              if (button === null) return null
              const place = places[direction]
              return (
                <PadKey
                  key={button.id}
                  button={button}
                  width={place.width}
                  height={place.height}
                  position={place.position}
                  radius={RADIUS.pill}
                  background={direction === 'ok' ? colors.surface : 'transparent'}
                  {...common}
                >
                  {direction === 'ok' ? <Text style={[styles.ok, { color: colors.foreground }]}>OK</Text> : undefined}
                </PadKey>
              )
            })}
          </View>
          {powerRow ? null : power}
        </View>
      ) : null}
      {shape.compact ? (
        row(compactRow(keys))
      ) : (
        <>
          {row(keys.menuRow)}
          {keys.volume.length + keys.channel.length === 0 ? null : (
            <View style={styles.row}>
              {group(keys.volume, t('v2.remote.volume'))}
              {group(keys.channel, t('v2.remote.channel'))}
            </View>
          )}
          {[...keys.extras, ...keys.digits].slice(0, shape.extraRows).map(row)}
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { width: '100%', alignSelf: 'center', alignItems: 'center', justifyContent: 'center', gap: SECTION_GAP },
  powerRow: { alignSelf: 'stretch', alignItems: 'flex-end' },
  ringRow: { alignSelf: 'stretch', alignItems: 'center' },
  row: { flexDirection: 'row', justifyContent: 'center', gap: KEY_GAP },
  group: { alignItems: 'center' },
  caption: { height: CAPTION_HEIGHT, paddingTop: SPACING.sm, fontSize: TYPOGRAPHY.size.sm, lineHeight: CAPTION_HEIGHT - SPACING.sm },
  key: { alignItems: 'center', justifyContent: 'center', gap: SPACING.xs, overflow: 'hidden' },
  placed: { position: 'absolute' },
  ok: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
})
