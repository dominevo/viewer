// i18n-ok-file: dev-only screen for the device sheet's screenshots (planning#1543); never shown to an operator
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { composeAccessoryRows } from '../../../../accessories/accessory-panel-rows.js'
import {
  EMPTY_ACCESSORY_PREFS,
  moveAccessoryEntry,
  setAccessoryControlsEntry,
  setAccessoryHiddenEntry,
  setAccessoryIconEntry,
  setAccessoryNameEntry,
  setAccessoryValueEntry,
} from '../../../../accessories/accessory-prefs.js'
import { ROW_LIST_GAP, type LevelListItem } from '../../../../device-levels/DeviceRowList.js'
import { LevelsFixtureHub } from '../../../../device-levels/level-client.js'
import { useLevelData } from '../../../../device-levels/use-level-data.js'
import { useTheme } from '../../../../theme/theme-provider.js'
import { SPACING } from '../../../../theme/tokens.js'
import { AccessoryAddCard } from '../AccessoryAddCard.js'
import { choicesIn } from '../AccessoryDeviceList.js'
import { AccessoryDeviceSheet } from '../AccessoryDeviceSheet.js'
import { AccessoryEditRow } from '../AccessoryEditRow.js'
import { ownChoiceClient, SAMPLE_DEVICES } from './own-choice-fixtures.js'

const noop = (): void => undefined

function Panel(): React.JSX.Element {
  const [prefs, setPrefs] = useState(EMPTY_ACCESSORY_PREFS)
  const [openId, setOpenId] = useState<number | null>(null)
  const [choices, setChoices] = useState(() => choicesIn(prefs.byId))
  const [seen, setSeen] = useState(prefs)
  if (seen !== prefs) {
    setSeen(prefs)
    setChoices(choicesIn(prefs.byId))
  }
  const rows = composeAccessoryRows({
    server: SAMPLE_DEVICES, local: [], prefs, roleIcons: {}, actuates: () => true, stripParent: (name) => name, editing: true,
  })
  const data = useLevelData(SAMPLE_DEVICES.map((d) => d.id), choices)
  const order = rows.map((r) => r.device.id)
  const opened = rows.find((r) => r.device.id === openId)
  const item = (row: (typeof rows)[number]): LevelListItem => ({
    deviceId: row.device.id,
    name: row.label,
    online: true,
    customIcon: prefs.byId[row.device.id]?.icon ?? null,
    noControls: prefs.byId[row.device.id]?.noControls,
    openLabel: row.label,
    onOpen: noop,
  })
  return (
    <View style={styles.list}>
      {rows.map((row, index) => (
        <AccessoryEditRow
          key={row.device.id}
          row={row}
          data={data}
          model={null}
          modelPending={false}
          first={index === 0}
          last={index === rows.length - 1}
          customIcon={prefs.byId[row.device.id]?.icon ?? null}
          onOpen={(r) => setOpenId(r.device.id)}
          onMove={(r, delta) => setPrefs((p) => moveAccessoryEntry(p, order, r.device.id, delta))}
          onToggleHidden={(r) => setPrefs((p) => setAccessoryHiddenEntry(p, r.device.id, !r.hidden))}
          onRemove={noop}
        />
      ))}
      <AccessoryAddCard onPress={noop} />
      {opened === undefined ? null : (
        <AccessoryDeviceSheet
          row={opened}
          own={prefs.byId[opened.device.id] ?? {}}
          item={item(opened)}
          data={data}
          density="compact"
          renderFallback={() => null}
          canActuate
          presentCommands={false}
          actions={{
            rename: (id, name) => setPrefs((p) => setAccessoryNameEntry(p, id, name)),
            setIcon: (id, icon) => setPrefs((p) => setAccessoryIconEntry(p, id, icon)),
            setValue: (id, key) => setPrefs((p) => setAccessoryValueEntry(p, id, key)),
            setControls: (id, pick) => setPrefs((p) => setAccessoryControlsEntry(p, id, pick)),
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </View>
  )
}

/** The real edit rows and the real sheet over a fixture hub: no hub, no sign-in. Opened only through `app/dev/own-choice.tsx`. */
export function OwnChoiceShotScreen({ width }: { readonly width: number | null }): React.JSX.Element {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [hub] = useState(ownChoiceClient)
  const { colors } = useTheme()
  return (
    <QueryClientProvider client={queryClient}>
      <LevelsFixtureHub.Provider value={hub}>
        <View style={[styles.page, { backgroundColor: colors.surface }]}>
          <View style={width === null ? undefined : { width, alignSelf: 'center' }}>
            <Panel />
          </View>
        </View>
      </LevelsFixtureHub.Provider>
    </QueryClientProvider>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: SPACING.xl },
  list: { gap: ROW_LIST_GAP },
})
