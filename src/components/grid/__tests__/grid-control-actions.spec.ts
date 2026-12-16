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

/** The labels of every option / row drawn in a layout panel. */
function layoutLabels(input: GridActionsInput): string[] {
  const action = buildGridControlActions(input, i18n.t.bind(i18n), THEME.dark).find((a) => a.key === 'layout')
  const out: string[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (typeof node !== 'object' || node === null || !('props' in node)) return
    const props: unknown = node.props
    if (typeof props !== 'object' || props === null) return
    if ('label' in props && typeof props.label === 'string') out.push(props.label)
    if ('children' in props) walk(props.children)
  }
  walk(action?.panel?.(noop))
  return out
}

describe('the layout menu (planning#1258)', () => {
  const custom = i18n.t('v2.gridControls.layoutCustom')
  const edit = i18n.t('v2.gridBar.editLayout')

  it('offers Custom only where the wall can be sized, and no Edit row until it is Custom', () => {
    expect(layoutLabels(BASE)).not.toContain(custom)
    const sized = layoutLabels({ ...BASE, onEditSpans: noop })
    expect(sized).toContain(custom)
    expect(sized).not.toContain(edit)
  })

  it('a Custom wall also offers Edit layout', () => {
    expect(layoutLabels({ ...BASE, layout: 'custom', onEditSpans: noop })).toContain(edit)
  })

  it('Custom starts the editor and does not store a layout by itself', () => {
    let edits = 0
    let picked = 0
    const action = buildGridControlActions(
      { ...BASE, onEditSpans: () => { edits += 1 }, onSelectLayout: () => { picked += 1 } },
      i18n.t.bind(i18n),
      THEME.dark,
    ).find((a) => a.key === 'layout')
    const panel = action?.panel?.(noop)
    const rows: { label?: unknown; onPress?: () => void }[] = []
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (typeof node !== 'object' || node === null || !('props' in node)) return
      const props: unknown = node.props
      if (typeof props !== 'object' || props === null) return
      if ('label' in props) rows.push(props as { label?: unknown; onPress?: () => void })
      if ('children' in props) walk(props.children)
    }
    walk(panel)
    rows.find((r) => r.label === custom)?.onPress?.()
    expect(edits).toBe(1)
    expect(picked).toBe(0)
  })
})

