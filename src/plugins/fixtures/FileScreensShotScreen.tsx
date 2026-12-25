// i18n-ok-file: dev-only screen for the screenshots of the kit's file parts (planning#1577)
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { MediaViewerModal } from '../../components/media/MediaViewerModal.js'
import { ActionSheet } from '../../components/ui/ActionSheet.js'
import { Button } from '../../components/ui/Button.js'
import { LogView, type LogViewNote } from '../../components/ui/LogView.js'
import { SheetIconButton } from '../../components/ui/SheetHeader.js'
import { appendLogText, plainLogLines, prependLogText } from '../../components/ui/log-plain-model.js'
import { Download, Share2 } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { FIXTURE_CONFIG, FIXTURE_FILE_ACTIONS, FIXTURE_PAGE, FIXTURE_PICTURE_URL, fixtureLog } from './file-screens-fixtures.js'

export type FileShotView = 'log' | 'long' | 'small' | 'note' | 'image' | 'menu'

const noop = (): void => undefined
/** About 5 MB, five times the part a file screen loads. */
const LONG_LINES = 90_000
const PART_LINES = 2_000
const NOTE: LogViewNote = { icon: 'info', text: 'Shown as text: the page is not run.' }

interface TextShotProps {
  readonly view: FileShotView
}

/** The kit's parts for a file screen, fed by fixtures: no hub, no sign-in. Opened only through `app/dev/file-screens.tsx`. */
export function FileScreensShotScreen({ view }: TextShotProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      {view === 'image' ? <ImageShot /> : view === 'menu' ? <ActionSheet visible title="config.yml" actions={FIXTURE_FILE_ACTIONS} onClose={noop} testID="menu" /> : <TextShot view={view} />}
    </View>
  )
}

function ImageShot(): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <MediaViewerModal
      visible
      title="IMG_0412.jpg"
      media={{ kind: 'image', url: FIXTURE_PICTURE_URL }}
      metaRows={[
        { key: 'size', label: 'Size', value: '3.4 MB' },
        { key: 'changed', label: 'Changed', value: '12 Aug 2026, 18:04' },
        { key: 'folder', label: 'Folder', value: 'Home NAS · Documents' },
      ]}
      actions={
        <>
          <SheetIconButton icon={Share2} label="Share" onPress={noop} />
          <SheetIconButton icon={Download} label="Download" onPress={noop} />
        </>
      }
      accent={colors.foregroundMuted}
      mediaId="fixture"
      onMediaError={noop}
      closeLabel="Close"
      onClose={noop}
      imageCache="memory"
      fitStage
      zoomImage
    />
  )
}

function TextShot({ view }: TextShotProps): React.JSX.Element {
  const grows = view === 'log' || view === 'long'
  const count = view === 'long' ? LONG_LINES : PART_LINES
  const [lines, setLines] = useState(() => plainLogLines(view === 'small' ? FIXTURE_CONFIG : view === 'note' ? FIXTURE_PAGE : fixtureLog(count, PART_LINES)))
  const [earlier, setEarlier] = useState(grows)
  const loadEarlier = (): void => {
    setLines((l) => prependLogText(l, fixtureLog(PART_LINES)))
    setEarlier(false)
  }
  return (
    <View style={styles.body}>
      {grows ? <Button label="Add lines" onPress={() => setLines((l) => appendLogText(l, fixtureLog(200)))} /> : null}
      <LogView
        mode="plain"
        lines={lines}
        testID="text"
        followable={grows}
        {...(grows ? { partLabel: 'Last 1 MB of 48 MB', hasEarlier: earlier, onLoadEarlier: loadEarlier } : {})}
        {...(view === 'note' ? { note: NOTE } : {})}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  body: { flex: 1, gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingTop: SPACING.md, paddingBottom: SPACING.xl },
})
