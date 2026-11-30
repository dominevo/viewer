/**
 * Computed translation keys, made checkable.
 *
 * A `t(`v2.recordMenu.${action}`)` cannot be checked by looking at the call: the
 * suffix is a variable. Left alone, a missing Italian key renders as the dotted
 * key itself. The rule this module serves:
 *
 * - A key built from pieces (a template literal with a hole, a `+`) must be
 *   DECLARED in `src/i18n/dynamic-key-prefixes.ts`: the pattern, and where its
 *   suffixes come from (a union, an enum, a list, an object's keys, or an
 *   explicit list). The guard expands the pattern and checks every key in BOTH
 *   locales. An undeclared one fails.
 * - A declared pattern nothing uses fails too (the registry cannot rot).
 * - A key that arrives through an identifier, a member or a call
 *   (`t(row.labelKey)`, `t(kindLabelKey(kind))`) is INDIRECT: its value was
 *   written as a literal somewhere, and every key-shaped literal in the source
 *   is checked (`check-i18n.mjs`), so the table that feeds it is covered.
 *
 * `evalKey` turns an argument into its alternatives: a literal key, a pattern
 * (`parts`, holes as `null`), or `indirect`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

export const REGISTRY_FILE = 'src/i18n/dynamic-key-prefixes.ts'

const stripWrappers = (n) => {
  let cur = n
  while (
    ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isNonNullExpression(cur) ||
    ts.isSatisfiesExpression(cur)
  ) cur = cur.expression
  return cur
}

/** `const NAME = 'literal'` (also `as const`, no-substitution templates) anywhere in the file. */
export function stringConsts(sf) {
  const consts = new Map()
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = stripWrappers(node.initializer)
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) consts.set(node.name.text, init.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  // A const built from another const (`const UI = `${ROOT}.ui``) resolves in a second pass.
  const again = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && !consts.has(node.name.text)) {
      const alts = evalKey(node.initializer, consts)
      if (alts.length === 1 && alts[0].kind === 'literal') consts.set(node.name.text, alts[0].key)
    }
    ts.forEachChild(node, again)
  }
  again(sf)
  return consts
}

/**
 * @returns {Array<{kind:'literal',key:string}|{kind:'pattern',parts:Array<string|null>,text:string}|{kind:'indirect',text:string}>}
 */
export function evalKey(node, consts) {
  const n = stripWrappers(node)
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [{ kind: 'literal', key: n.text }]
  if (ts.isConditionalExpression(n)) return [...evalKey(n.whenTrue, consts), ...evalKey(n.whenFalse, consts)]
  if (
    ts.isBinaryExpression(n) &&
    (n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || n.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) return [...evalKey(n.left, consts), ...evalKey(n.right, consts)]
  if (ts.isIdentifier(n) && consts.has(n.text)) return [{ kind: 'literal', key: consts.get(n.text) }]
  const pieces = concatPieces(n, consts)
  if (pieces !== null) {
    const parts = []
    for (const p of pieces) {
      if (typeof p === 'string' && typeof parts[parts.length - 1] === 'string') parts[parts.length - 1] += p
      else parts.push(p)
    }
    if (parts.every((p) => typeof p === 'string')) return [{ kind: 'literal', key: parts.join('') }]
    if (parts.some((p) => typeof p === 'string')) return [{ kind: 'pattern', parts, text: patternText(parts) }]
  }
  return [{ kind: 'indirect', text: n.getText().replace(/\s+/g, ' ') }]
}

/** Pieces of a template / `+` chain: literal text, or `null` for a hole. */
function concatPieces(n, consts) {
  if (ts.isTemplateExpression(n)) {
    const out = [n.head.text]
    for (const span of n.templateSpans) {
      out.push(...holePieces(span.expression, consts), span.literal.text)
    }
    return out
  }
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const l = concatPieces(stripWrappers(n.left), consts) ?? holePieces(n.left, consts)
    const r = concatPieces(stripWrappers(n.right), consts) ?? holePieces(n.right, consts)
    return [...l, ...r]
  }
  return null
}

function holePieces(expr, consts) {
  const e = stripWrappers(expr)
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text]
  if (ts.isIdentifier(e) && consts.has(e.text)) return [consts.get(e.text)]
  const inner = concatPieces(e, consts)
  return inner ?? [null]
}

export const patternText = (parts) => parts.map((p) => (p === null ? '*' : p)).join('')

/** The string literals a declaration names: union members, enum values, array elements, object keys. */
function literalsOfDeclaration(sf, symbol, mode, prop) {
  const found = []
  const fromType = (t) => {
    if (ts.isUnionTypeNode(t)) t.types.forEach(fromType)
    else if (ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal)) found.push(t.literal.text)
    else if (ts.isParenthesizedTypeNode(t)) fromType(t.type)
    else if (ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName)) found.push(...literalsOfDeclaration(sf, t.typeName.text, mode, prop))
  }
  const fromExpr = (e0) => {
    const e = stripWrappers(e0)
    // `z.enum(['a', 'b'])`: the literals are the call's array argument.
    if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === 'enum' && e.arguments[0] !== undefined) {
      fromExpr(e.arguments[0])
    } else if (ts.isArrayLiteralExpression(e)) {
      for (const el of e.elements) {
        const x = stripWrappers(el)
        if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)) found.push(x.text)
        else if (prop !== undefined && ts.isObjectLiteralExpression(x)) {
          for (const p of x.properties) {
            if (ts.isPropertyAssignment(p) && p.name.getText() === prop) {
              const v = stripWrappers(p.initializer)
              if (ts.isStringLiteral(v) || ts.isNoSubstitutionTemplateLiteral(v)) found.push(v.text)
            }
          }
        }
      }
    } else if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) {
          const name = p.name
          if (mode === 'keys') {
            if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) found.push(name.text)
          } else if (ts.isPropertyAssignment(p)) {
            const v = stripWrappers(p.initializer)
            if (ts.isStringLiteral(v)) found.push(v.text)
          }
        }
      }
    }
  }
  const visit = (node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === symbol) fromType(node.type)
    else if (ts.isEnumDeclaration(node) && node.name.text === symbol) {
      for (const m of node.members) {
        if (mode === 'keys' || !m.initializer) found.push(ts.isIdentifier(m.name) ? m.name.text : m.name.getText().replace(/['"]/g, ''))
        else if (ts.isStringLiteral(m.initializer)) found.push(m.initializer.text)
      }
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === symbol && node.initializer) fromExpr(node.initializer)
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/** Load the registry (a TS module of plain data) without a build step. */
export function loadRegistry(root) {
  const src = readFileSync(join(root, REGISTRY_FILE), 'utf8')
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod = { exports: {} }
  new Function('module', 'exports', js)(mod, mod.exports)
  const families = mod.exports.DYNAMIC_KEY_FAMILIES
  if (!Array.isArray(families)) throw new Error(`${REGISTRY_FILE} must export DYNAMIC_KEY_FAMILIES`)
  return families
}

/** The suffix values of one family, or the reason they could not be read. */
export function familyValues(root, family) {
  const v = family.values
  if (Array.isArray(v)) return { values: v }
  if (typeof v.open === 'string') return { values: [], open: true }
  try {
    const sf = ts.createSourceFile(v.file, readFileSync(join(root, v.file), 'utf8'), ts.ScriptTarget.Latest, true)
    let values = literalsOfDeclaration(sf, v.symbol, v.keys === true ? 'keys' : 'values', v.prop)
    // `fold`: the call collapses a family of members to one word (`armed_home` -> `armed`).
    if (v.fold !== undefined) values = [...new Set(values.map((x) => (x.startsWith(v.fold.prefix) ? v.fold.to : x)))]
    if (values.length === 0) return { values: [], error: `no string literals found for ${v.symbol} in ${v.file}` }
    return { values }
  } catch (e) {
    return { values: [], error: `cannot read ${v.file}: ${e.message}` }
  }
}

/** Expand a pattern with ONE hole (`v2.a.*.label`) by a list of suffix values. */
export const expand = (pattern, values) => values.map((x) => pattern.replace('*', x))
