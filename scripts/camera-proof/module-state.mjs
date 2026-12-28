/**
 * Which of our modules hold STATE of their own, so a second copy of one is a second truth.
 *
 * Read from the syntax tree, on what runs when the module is evaluated: a React context, a store, a binding
 * that is assigned again, a collection the file writes to, an object made by `new`, a value some call made that
 * nothing says is constant, or a bare call. A module with none of these may exist twice.
 */
import ts from 'typescript'

const STORE_MAKERS = new Set(['create', 'createStore'])
const WRITES = new Set(['set', 'add', 'delete', 'clear', 'push', 'splice', 'pop', 'shift', 'unshift', 'sort', 'reverse', 'fill'])
const COLLECTIONS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet', 'Array'])
const CONSTANT_NEW = new Set(['RegExp', 'Date', 'Error', 'TextEncoder', 'TextDecoder', 'URL'])
/** Calls whose result is a constant: the same in every copy. */
const CONSTANT_CALLS = new Set([
  'StyleSheet.create', 'Platform.select', 'Object.freeze', 'Object.keys', 'Object.values', 'Object.entries', 'Object.fromEntries', 'Object.assign',
  'Math.round', 'Math.floor', 'Math.ceil', 'Math.max', 'Math.min', 'Math.log', 'Math.log2', 'Math.sqrt', 'Math.pow', 'Array.from', 'String', 'Number', 'Boolean', 'Symbol.for',
  'memo', 'React.memo', 'forwardRef', 'React.forwardRef', 'lazy', 'React.lazy', 'require', 'Easing.bezier', 'Easing.out', 'Easing.in', 'Easing.inOut', 'BigInt',
  'Animated.createAnimatedComponent', 'JSON.stringify', 'JSON.parse',
])
const CONSTANT_METHODS = new Set(['map', 'filter', 'flatMap', 'concat', 'slice', 'join', 'reduce', 'split', 'replace', 'toLowerCase', 'toUpperCase', 'includes', 'trim', 'find', 'some', 'every', 'flat', 'toFixed', 'at'])

function calleeName(expression) {
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) return `${expression.expression.text}.${expression.name.text}`
  // `create<State>()(…)`
  if (ts.isCallExpression(expression)) return calleeName(expression.expression)
  return null
}

/** Names the file imports from `zod`, `zustand`. */
function importedFrom(file, module) {
  const names = new Set()
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.moduleSpecifier.text.startsWith(module)) continue
    const clause = s.importClause
    if (clause?.name) names.add(clause.name.text)
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) for (const e of clause.namedBindings.elements) names.add(e.name.text)
    if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) names.add(clause.namedBindings.name.text)
  }
  return names
}

function rootName(node) {
  let at = node
  while (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at) || ts.isCallExpression(at) || ts.isNonNullExpression(at)) at = at.expression
  return ts.isIdentifier(at) ? at.text : null
}

/** Module-level names written to anywhere in the file. */
function writtenNames(file) {
  const reassigned = new Set()
  const mutated = new Set()
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      if (ts.isIdentifier(node.left)) reassigned.add(node.left.text)
      else if ((ts.isPropertyAccessExpression(node.left) && node.left.name.text !== 'displayName') || ts.isElementAccessExpression(node.left)) {
        const name = rootName(node.left)
        if (name !== null) mutated.add(name)
      }
    }
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) {
      if (ts.isIdentifier(node.operand)) reassigned.add(node.operand.text)
      else if (rootName(node.operand) !== null) mutated.add(rootName(node.operand))
    }
    if (ts.isDeleteExpression(node) && rootName(node.expression) !== null) mutated.add(rootName(node.expression))
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && WRITES.has(node.expression.name.text) && ts.isIdentifier(node.expression.expression)) mutated.add(node.expression.expression.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { reassigned, mutated }
}

/** What evaluating this expression makes that is not a constant. */
function madeBy(expression, context) {
  const found = []
  const visit = (node) => {
    if (ts.isFunctionLike(node) || ts.isTypeNode(node)) return
    if (ts.isClassLike(node)) return
    if (ts.isNewExpression(node)) {
      const name = calleeName(node.expression) ?? '?'
      if (!COLLECTIONS.has(name) && !CONSTANT_NEW.has(name) && !name.startsWith('Intl.')) found.push({ kind: 'instance', detail: `new ${name}` })
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression)
      const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : null
      const root = rootName(node.expression)
      if (name === 'createContext' || name === 'React.createContext') found.push({ kind: 'context', detail: 'createContext' })
      else if (name !== null && STORE_MAKERS.has(name) && context.zustand.has(name)) found.push({ kind: 'store', detail: name })
      else if (root !== null && context.zod.has(root)) return
      else if (name !== null && CONSTANT_CALLS.has(name)) { /* the arguments are still read */ }
      else if (method !== null && CONSTANT_METHODS.has(method)) { /* ditto */ }
      else found.push({ kind: 'call', detail: name ?? `(…).${method ?? '?'}` })
    }
    ts.forEachChild(node, visit)
  }
  visit(expression)
  return found
}

/** Every reason this module holds state; empty for one that may be copied. */
export function moduleState(source, fileName) {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const context = { zod: importedFrom(file, 'zod'), zustand: importedFrom(file, 'zustand') }
  const { reassigned, mutated } = writtenNames(file)
  const reasons = []
  for (const s of file.statements) {
    if (ts.isVariableStatement(s)) {
      const isConst = (s.declarationList.flags & ts.NodeFlags.Const) !== 0
      for (const d of s.declarationList.declarations) {
        const name = ts.isIdentifier(d.name) ? d.name.text : d.name.getText()
        if (!isConst && reassigned.has(name)) reasons.push({ kind: 'reassigned', name, detail: 'let' })
        if (mutated.has(name)) reasons.push({ kind: 'mutated', name, detail: d.initializer?.getText().slice(0, 40) ?? '' })
        if (d.initializer) for (const made of madeBy(d.initializer, context)) reasons.push({ ...made, name })
      }
    } else if (ts.isExpressionStatement(s) && !ts.isStringLiteral(s.expression)) {
      const text = s.expression.getText()
      if (!/^[A-Za-z_$][\w$]*\.displayName\s*=/.test(text)) reasons.push({ kind: 'effect', name: '', detail: text.slice(0, 60) })
    }
  }
  return reasons
}
