import { describe, it, expect } from 'vitest'
import { buildGridControlActions, type GridActionsInput } from '../grid-control-actions.js'
import i18n from '../../../app/i18n.js'
import { resolveGridOptions } from '../../../store/grid-store.js'
import { resolveCameraHighlight } from '../../../hooks/use-camera-view-options.js'
import { THEME } from '../../../theme/tokens.js'

const noop = (): void => undefined
const BASE: GridActionsInput = {
  anyPaused: false,
  onTogglePause: noop,
  cameras: [],
  audioOnIds: new Set<number>(),
  onToggleAudio: noop,
  anyAudioOn: false,
  onToggleMassAudio: noop,
  quality: 'auto',
  onSelectQuality: noop,
  layout: 'auto',
  onSelectLayout: noop,
  overlay: resolveGridOptions(undefined).overlay,
  onChangeOverlay: noop,
  deviceInfo: 'off',
  onChangeDeviceInfo: noop,
  highlightSettings: resolveCameraHighlight(undefined),
  onSetHighlightSettings: noop,
  activeOnly: false,
  onToggleActiveOnly: noop,
}
const keys = (input: GridActionsInput): string[] =>
  buildGridControlActions(input, i18n.t.bind(i18n), THEME.dark).map((a) => a.key)

describe('buildGridControlActions', () => {
  it('has ONE Overlay menu: the layer and highlight menu is merged into it', () => {
    const k = keys(BASE)
    expect(k.filter((key) => key === 'overlay')).toHaveLength(1)
    expect(k).not.toContain('menu')
  })

  it('draws no fullscreen or position control the host did not offer', () => {
    const k = keys(BASE)
    expect(k).not.toContain('fullscreen')
    expect(k).not.toContain('position')
  })

  it('draws fullscreen and position once the host offers them', () => {
    const k = keys({
      ...BASE,
      fullscreen: { on: false, onToggle: noop },
      toolbarPosition: 'auto',
      onSelectToolbarPosition: noop,
    })
    expect(k).toContain('fullscreen')
    expect(k).toContain('position')
  })

  it('orders the groups transport, view, manage — never interleaved', () => {
    const actions = buildGridControlActions(
      { ...BASE, onEdit: noop, onShare: noop, fullscreen: { on: false, onToggle: noop } },
      i18n.t.bind(i18n),
      THEME.dark,
    )
    const order = ['transport', 'view', 'manage']
    const ranks = actions.map((a) => order.indexOf(a.group ?? 'transport'))
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
  })
})
