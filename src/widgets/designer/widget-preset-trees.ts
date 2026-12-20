/**
 * The preset trees of the designer's templates (planning#1399): the same trees as the schema doc's "preset trees per preset id"
 * list and `modules/push-kit/ios/Tests/Fixtures/presets/`, built for the sources a draft makes. Pure.
 */
import type { WidgetFamily, WidgetTemplate } from './widget-templates.js'
import type { WidgetNode } from '@dominevo/types'

type Trees = Partial<Record<WidgetFamily, WidgetNode>>

type NodeOf<K extends WidgetNode['kind']> = Extract<WidgetNode, { readonly kind: K }>
type TextNode = NodeOf<'text'>
type Size = NonNullable<TextNode['size']>
/** The optional props of a node kind, minus the ones the helper below fills itself. */
type Extra<K extends WidgetNode['kind'], Own extends string> = Partial<Omit<NodeOf<K>, 'kind' | Own>>

const text = (bind: string, size: Size, extra: Extra<'text', 'bind' | 'size'> = {}): WidgetNode => ({ kind: 'text', bind, size, ...extra })
const icon = (size: Size, extra: Extra<'icon', 'bind' | 'size'> = {}): WidgetNode => ({ kind: 'icon', bind: 'design.icon', size, ...extra })
const value = (bind: string, size: Size): WidgetNode => ({ kind: 'value', bind, size, weight: 'semibold' })
const name = (size: Size = 's'): WidgetNode => text('design.name', size, { ink: 'muted' })
const column = (children: WidgetNode[], extra: Extra<'column', 'children'> = {}): WidgetNode => ({ kind: 'column', children, ...extra })
const row = (children: WidgetNode[], extra: Extra<'row', 'children'> = {}): WidgetNode => ({ kind: 'row', children, ...extra })
const SPACER: WidgetNode = { kind: 'spacer' }
const card: Extra<'column', 'children'> = { pad: 'm', space: 'xs' }

function deviceState(): Trees {
  const state = text('main.text', 'l', { weight: 'semibold', lines: 2, shrink: true })
  return {
    small: column([icon('xl', { ink: 'accent' }), SPACER, name(), state], card),
    medium: row([icon('xl', { ink: 'accent' }), column([name(), state])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: column([icon('l')], { align: 'center' }),
    accessoryRectangular: row([icon('l'), column([name(), text('main.text', 'm', { weight: 'semibold' })])], { space: 's', align: 'center' }),
    accessoryInline: text('main.text', 's'),
  }
}

function valueTemplate(): Trees {
  return {
    small: column([icon('l', { ink: 'accent' }), SPACER, name(), value('main', 'xxl')], card),
    medium: row([icon('xl', { ink: 'accent' }), column([name(), value('main', 'xxl')])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: column([text('main.number', 'l', { weight: 'semibold', shrink: true })], { align: 'center' }),
    accessoryRectangular: column([name(), value('main', 'l')]),
    accessoryInline: value('main', 's'),
  }
}

function gauge(): Trees {
  const ring = (size: Size, centerSize: Size, extra: Extra<'text', 'bind' | 'size'> = {}): WidgetNode => ({
    kind: 'gauge', bind: 'main', style: 'ring', size, ink: 'accent', center: text('main.number', centerSize, extra),
  })
  return {
    small: column([ring('xl', 'l', { weight: 'semibold' }), name()], { ...card, align: 'center' }),
    medium: row([ring('xl', 'l', { weight: 'semibold' }), column([name(), text('main.text', 'm', { weight: 'semibold' })])], { pad: 'm', space: 'm', align: 'center' }),
    accessoryCircular: ring('l', 's'),
    accessoryRectangular: column([name(), text('main.text', 'm', { weight: 'semibold' }), { kind: 'gauge', bind: 'main', style: 'bar', size: 's', ink: 'accent' }]),
    accessoryInline: value('main', 's'),
  }
}

function camera(): Trees {
  const picture = column([{ kind: 'image', bind: 'cam' }])
  return { small: picture, medium: picture }
}

const labelled = (key: string, size: Size): WidgetNode =>
  row([text(`${key}.label`, size, { ink: 'muted' }), SPACER, value(key, size)], { space: 's' })

function multi(keys: readonly string[]): Trees {
  const first = (count: number): readonly string[] => keys.slice(0, count)
  return {
    small: column(first(3).flatMap((key) => [text(`${key}.label`, 's', { ink: 'muted' }), value(key, 'm')]), card),
    medium: column([name(), ...first(4).map((key) => labelled(key, 'm'))], { pad: 'm', space: 's' }),
    accessoryRectangular: column(first(2).map((key) => labelled(key, 's'))),
    accessoryInline: row(first(2).flatMap((key, index) => (index === 0 ? [value(key, 's')] : [{ kind: 'text', text: '·', size: 's' }, value(key, 's')])), { space: 'xs' }),
  }
}

/** The trees of `template`, one per family the template draws; `keys` are the keys of the value sources, in order. */
export function treesFor(template: WidgetTemplate, keys: readonly string[]): Trees {
  switch (template) {
    case 'device-state':
      return deviceState()
    case 'value':
      return valueTemplate()
    case 'gauge':
      return gauge()
    case 'camera-snapshot':
      return camera()
    case 'multi':
      return multi(keys)
  }
}

/** Every node kind a tree uses, children and slots included (the way a design is read back to a template). */
export function kindsOf(node: unknown): ReadonlySet<string> {
  const found = new Set<string>()
  const visit = (current: unknown): void => {
    if (typeof current !== 'object' || current === null) return
    if (Array.isArray(current)) return void current.forEach(visit)
    for (const [prop, child] of Object.entries(current)) {
      if (prop === 'kind' && typeof child === 'string') found.add(child)
      else visit(child)
    }
  }
  visit(node)
  return found
}

/** Whether a bind anywhere in a tree ends with `.label` (the caption of a multi row). */
export function hasLabelBind(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false
  if (Array.isArray(node)) return node.some(hasLabelBind)
  return Object.entries(node).some(([prop, child]) => (prop === 'bind' && typeof child === 'string' ? child.endsWith('.label') : hasLabelBind(child)))
}
