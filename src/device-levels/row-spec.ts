/**
 * The Row design's slots, read out of the tree the hub sends (`design.sizes.row`): which node is the icon, the
 * name, the state strip, the value and the actions. The hub states the structure (and the words); the viewer
 * only finds the slots, so a new kind needs no code here.
 */
import { widgetNodeChildren, type WidgetDesign, type WidgetNode } from '@dominevo/types/client'

export interface StateSpec {
  readonly bind: string
  readonly kind: 'text' | 'value'
  readonly unit: string | null
  /** `keep` (or no priority) = never dropped. */
  readonly priority: number
  /** The `showIf` flags of every box the part sits in; the part is drawn only while all of them are true. */
  readonly gates: readonly string[]
}

export type ActionSpec =
  | {
      readonly kind: 'button'
      readonly bind: string
      readonly iconKey: string | null
      readonly iconBind: string | null
      readonly label: string | null
      readonly labelBind: string | null
      /** `keep` (or no priority) = never dropped. */
      readonly priority: number
      readonly gates: readonly string[]
    }
  | { readonly kind: 'controls'; readonly bind: string; readonly priority: number; readonly gates: readonly string[] }

/** A node's place in the dropping order: `keep` (or no priority) = 0, never dropped. */
function priorityOf(node: WidgetNode): number {
  return node.keep === true ? 0 : (node.priority ?? 0)
}

export interface RowSpec {
  readonly iconKey: string | null
  readonly iconBind: string | null
  readonly nameBind: string | null
  readonly state: readonly StateSpec[]
  readonly valueBind: string | null
  readonly actions: readonly ActionSpec[]
}

type IconNode = Extract<WidgetNode, { kind: 'icon' }>
type TextNode = Extract<WidgetNode, { kind: 'text' }>

function findIcon(node: WidgetNode): IconNode | null {
  if (node.kind === 'icon') return node
  for (const child of widgetNodeChildren(node)) {
    const hit = findIcon(child)
    if (hit !== null) return hit
  }
  return null
}

function findText(node: WidgetNode): TextNode | null {
  if (node.kind === 'text') return node
  for (const child of widgetNodeChildren(node)) {
    const hit = findText(child)
    if (hit !== null) return hit
  }
  return null
}

/** The flag a box is drawn by (`showIf`), when it has one: every container kind carries it, a leaf does not. */
function gateOf(node: WidgetNode): string | null {
  return 'showIf' in node && typeof node.showIf === 'string' ? node.showIf : null
}

function withGate(gates: readonly string[], node: WidgetNode): readonly string[] {
  const gate = gateOf(node)
  return gate === null ? gates : [...gates, gate]
}

function stateSpecs(node: WidgetNode, gates: readonly string[]): readonly StateSpec[] {
  const out: StateSpec[] = []
  for (const child of widgetNodeChildren(node)) {
    const priority = priorityOf(child)
    const own = withGate(gates, child)
    if (child.kind === 'text' && child.bind !== undefined) out.push({ bind: child.bind, kind: 'text', unit: null, priority, gates: own })
    if (child.kind === 'value') out.push({ bind: child.bind, kind: 'value', unit: child.unit ?? null, priority, gates: own })
  }
  return out
}

function buttonSpec(node: Extract<WidgetNode, { kind: 'button' }>, gates: readonly string[]): ActionSpec | null {
  if (node.bind === undefined) return null
  const icon = findIcon(node.child)
  const text = findText(node.child)
  return {
    kind: 'button',
    bind: node.bind,
    iconKey: icon?.key ?? null,
    iconBind: icon?.bind ?? null,
    label: text?.text ?? null,
    labelBind: text?.bind ?? null,
    priority: priorityOf(node),
    gates,
  }
}

/** The Row slots of a design, or `null` when the hub's design has no Row level (the caller draws the present row). */
export function parseRowDesign(design: WidgetDesign): RowSpec | null {
  const root = design.sizes.row
  if (root === undefined) return null
  let iconKey: string | null = null
  let iconBind: string | null = null
  let nameBind: string | null = null
  let valueBind: string | null = null
  let state: readonly StateSpec[] = []
  const actions: ActionSpec[] = []
  const visit = (node: WidgetNode, outer: readonly string[]): void => {
    const gates = withGate(outer, node)
    switch (node.slot) {
      case 'icon':
        if (node.kind === 'icon') {
          iconKey = node.key ?? null
          iconBind = node.bind ?? null
        }
        return
      case 'name':
        if (node.kind === 'text') nameBind = node.bind ?? null
        return
      case 'state':
        state = stateSpecs(node, gates)
        return
      case 'value':
        if (node.kind === 'text') valueBind = node.bind ?? null
        return
      case 'action':
        if (node.kind === 'button') {
          const spec = buttonSpec(node, gates)
          if (spec !== null) actions.push(spec)
        } else if (node.kind === 'controls') {
          actions.push({ kind: 'controls', bind: node.bind, priority: priorityOf(node), gates })
        }
        return
      default:
        for (const child of widgetNodeChildren(node)) visit(child, gates)
    }
  }
  const rootGates = withGate([], root)
  for (const child of widgetNodeChildren(root)) visit(child, rootGates)
  return { iconKey, iconBind, nameBind, valueBind, state, actions }
}
