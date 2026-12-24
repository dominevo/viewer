// i18n-ok-file: dev-only screen for the Tile section screenshots (planning#1420); sample names, never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { SheetHeader, SheetIconButton } from '../../components/ui/SheetHeader.js'
import { LevelsFixtureHub } from '../../device-levels/level-client.js'
import { ChevronLeft } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { DeviceTileSection } from '../DeviceTileSection.js'
import { useTileChoice } from '../use-tile-choice.js'
import { FAN_ID, FAN_NAME, tileChoiceHub } from './tile-choice-fixtures.js'

const noop = (): void => undefined

function Page(): React.JSX.Element {
  const choice = useTileChoice(FAN_ID, { admin: true })
  return (
    <>
      <View style={styles.headerRow}>
        <SheetIconButton icon={ChevronLeft} label="Back" onPress={noop} />
        <View style={styles.headerTitle}>
          <SheetHeader title={FAN_NAME} />
        </View>
      </View>
      {choice.kind === 'offered' ? <DeviceTileSection deviceId={FAN_ID} deviceName={FAN_NAME} options={choice.options} /> : null}
    </>
  )
}

/** The real Tile section over a fixture hub: no hub, no sign-in. Opened only through `app/dev/tile-choice.tsx`. */
export function TileChoiceShotScreen({ width }: { readonly width: number | null }): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [hub] = useState(() => tileChoiceHub().client)
  const { colors } = useTheme()
  return (
    <QueryClientProvider client={queryClient}>
      <LevelsFixtureHub.Provider value={hub}>
        <View style={[styles.page, { backgroundColor: colors.background }]}>
          <View style={width === null ? styles.fill : [styles.fill, { width, alignSelf: 'center' }]}>
            <Page />
          </View>
        </View>
      </LevelsFixtureHub.Provider>
    </QueryClientProvider>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: SPACING.xl },
  fill: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headerTitle: { flex: 1 },
})
