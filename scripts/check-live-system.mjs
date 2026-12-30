/**
 * Refuse `controller.getSystem()` called while a component or a hook RENDERS (planning#1757).
 *
 * The React Compiler caches the call by the controller, which never changes, so the render keeps the system it saw
 * first: `null` when it mounted before the connection, an old address after a route switch. The unit specs run without
 * the compiler and cannot see it. `useLiveSystem(controller)` (`src/connection/use-live-system.ts`) reads it at every
 * render. A call inside a callback or an effect reads when it runs, and is fine; `useMemo` and the first value of
 * `useState` are part of the render.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const SCANNED = ['src', 'app']
const HOME = 'src/connection/use-live-system.ts'
const RENDER_CALLBACKS = new Set(['useMemo', 'useState'])
const RENDERS = /^(use[A-Z]|[A-Z])/

function nameOf(fn) {
  if (fn.name !== undefined) return fn.name.getText()
  let up = fn.parent
  // `memo(function …)`, `forwardRef(…)`: named by what holds them.
  while (ts.isCallExpression(up) || ts.isParenthesizedExpression(up)) up = up.parent
  return ts.isVariableDeclaration(up) ? up.name.getText() : ''
}

const calleeName = (call) => (ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : call.expression.getText())

function rendersIn(node) {
  let fn = ts.findAncestor(node.parent, ts.isFunctionLike)
  while (fn !== undefined && ts.isCallExpression(fn.parent) && RENDER_CALLBACKS.has(calleeName(fn.parent))) fn = ts.findAncestor(fn.parent, ts.isFunctionLike)
  if (fn === undefined || ts.isMethodDeclaration(fn)) return false
  return RENDERS.test(nameOf(fn))
}

/** The 1-based lines of `text` that read the system during a render. */
export function renderReads(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'getSystem' && rendersIn(node)) {
      found.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(entry.name) && !/\.(spec|test)\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

export function findRenderReads(root) {
  return SCANNED.flatMap((dir) => walk(path.join(root, dir))).flatMap((full) => {
    const rel = path.relative(root, full)
    const text = fs.readFileSync(full, 'utf8')
    if (rel === HOME || !text.includes('getSystem')) return []
    return renderReads(text, rel).map((line) => `${rel}:${line}`)
  })
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = findRenderReads(process.cwd())
  if (found.length > 0) {
    console.error(`check-live-system: getSystem() read during a render; use useLiveSystem(controller):\n  ${found.join('\n  ')}`)
    process.exit(1)
  }
  console.log('check-live-system: no render reads the system directly')
}
