/** What the host offers, read from the app's own sources: the lists are written once, there. */
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'

import { resolveOwn } from './viewer-resolve.mjs'

export const SHELL_PREFIX = '@dominevo/shell-core/'

function parse(root, file) {
  return ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, true)
}

/** The initializer of a module-level constant, `as const` taken off. */
function constant(source, name) {
  for (const s of source.statements) {
    if (!ts.isVariableStatement(s)) continue
    for (const d of s.declarationList.declarations) {
      if (d.name.getText() !== name) continue
      let value = d.initializer
      while (value !== undefined && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression
      return value
    }
  }
  throw new Error(`${source.fileName} has no ${name}`)
}

const keysOf = (object) => object.properties.map((p) => p.name.text)

/** Source file → the id the bundle asks the shell for. */
export function shellModuleFiles(root) {
  const file = 'src/camera-proof/shell-core.ts'
  const files = new Map()
  for (const p of constant(parse(root, file), 'SHELL_MODULES').properties) {
    let specifier = null
    const find = (n) => { if (ts.isCallExpression(n) && n.expression.getText() === 'require') specifier = n.arguments[0].text; ts.forEachChild(n, find) }
    find(p.initializer)
    // Both platforms' files of one module are the same module to the bundle.
    for (const platform of ['ios', 'web']) {
      const target = resolveOwn(root, join(root, file), specifier, platform)
      if (target === null) throw new Error(`${file}: ${specifier} does not resolve`)
      files.set(relative(root, target), `${SHELL_PREFIX}${p.name.text}`)
    }
  }
  return files
}

/** Every package the proof bundle may `require`. */
export function hostModuleIds(root) {
  const shared = constant(parse(root, 'src/plugins/host-registry.ts'), 'HOST_MODULE_IDS').elements.map((e) => e.text)
  return new Set([...shared, ...keysOf(constant(parse(root, 'src/camera-proof/shell-core.ts'), 'SHELL_PACKAGES'))])
}
