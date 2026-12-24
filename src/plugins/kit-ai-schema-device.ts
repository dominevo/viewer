/**
 * kit-ai-schema-device — the two places where a schema of the hub's closed subset and the system model of the
 * device do not agree, settled on this side of the bridge (planning#1520). Pure.
 *
 * The native reader of the schema is stricter than the subset in one way and looser in another:
 * - it refuses an `enum` that names a value twice, which the subset allows. The values are a set: the document the
 *   device is handed names each once (`withDistinctEnumValues`). The answer is still checked against the schema
 *   as the app wrote it, and the set is the same.
 * - it counts the longest string in Unicode scalars, the subset (and the hub) in UTF-16 units. A scalar outside
 *   the basic plane is two units, so a string the device let through can be over the bound. It is cut to the
 *   bound, never in the middle of a character (`cutToSchema`), and then checked like any other answer.
 * Both are done here, and not in the native module, because a fix there reaches a person only with a new build.
 */
import { AI_SCHEMA_MAX_STRING } from '@dominevo/types/client'
import type { AiSchema, AiSchemaLeaf, AiSchemaNode } from '@dominevo/types'

import { cut } from './kit-ai-run-text.js'

type LeafProperties = Readonly<Record<string, AiSchemaLeaf>>
type NodeProperties = Readonly<Record<string, AiSchemaNode>>

const distinct = (values: readonly string[]): string[] => values.filter((value, index) => values.indexOf(value) === index)

const distinctLeaf = (leaf: AiSchemaLeaf): AiSchemaLeaf => (leaf.type === 'enum' ? { ...leaf, values: distinct(leaf.values) } : leaf)

const distinctLeaves = (properties: LeafProperties): Record<string, AiSchemaLeaf> =>
  Object.fromEntries(Object.entries(properties).map(([name, leaf]) => [name, distinctLeaf(leaf)]))

function distinctNode(node: AiSchemaNode): AiSchemaNode {
  if (node.type === 'object') return { ...node, properties: distinctLeaves(node.properties) }
  if (node.type !== 'array') return distinctLeaf(node)
  const items = node.items
  return { ...node, items: items.type === 'object' ? { ...items, properties: distinctLeaves(items.properties) } : distinctLeaf(items) }
}

/** The same schema with every `enum` naming each of its values once, in the order they were first named. */
export function withDistinctEnumValues(schema: AiSchema): AiSchema {
  return { ...schema, properties: Object.fromEntries(Object.entries(schema.properties).map(([name, node]) => [name, distinctNode(node)])) }
}

const cutLeaf = (leaf: AiSchemaLeaf, value: unknown): unknown =>
  leaf.type === 'string' && typeof value === 'string' ? cut(value, leaf.maxLength ?? AI_SCHEMA_MAX_STRING) : value

function cutFields(properties: NodeProperties, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => {
      const node = Object.hasOwn(properties, name) ? properties[name] : undefined
      return [name, node === undefined ? field : cutNode(node, field)]
    }),
  )
}

function cutNode(node: AiSchemaNode, value: unknown): unknown {
  if (node.type === 'object') return cutFields(node.properties, value)
  if (node.type !== 'array') return cutLeaf(node, value)
  if (!Array.isArray(value)) return value
  const items = node.items
  return value.map((item: unknown) => (items.type === 'object' ? cutFields(items.properties, item) : cutLeaf(items, item)))
}

/**
 * The answer with every string the schema bounds cut to its bound in UTF-16 units. Nothing else is touched: a
 * value that does not fit the schema in another way still does not, and the validator says so.
 */
export function cutToSchema(schema: AiSchema, value: unknown): unknown {
  return cutFields(schema.properties, value)
}
