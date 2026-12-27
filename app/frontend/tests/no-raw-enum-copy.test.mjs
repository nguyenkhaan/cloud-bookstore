import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

// Spec UX-2026-12-27 A4.2: screens show Vietnamese labels, never technical codes or jargon.
const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const FORBIDDEN = [
  'DRAFT', 'PAID', 'SOLD', 'AVAILABLE', 'PENDING_DEPOSIT', 'PENDING_RECEIPT', 'INVENTORY_LOCKED', 'RENTING',
  'RENTAL_ONLY', 'SALE_ONLY', 'CASHIER', 'INVENTORY_MANAGER', 'PENDING', 'APPROVED', 'REJECTED',
  'Backend', 'backend', 'request', 'SoD', 'checksum', 'payload', 'endpoint',
]
const forbidden = new RegExp(`(?<![\\w-])(${FORBIDDEN.join('|')})(?![\\w-])`)
// Raw values that must go through a label function instead of being printed.
const RAW_FIELD = /\.(status|currentStatus|systemStatus|availability|roleCode)$/
const SKIP = [/[\\/]landing[\\/]/, /[\\/]contract[\\/]/]
// The server already sends these as Vietnamese labels ("Đã cấu hình" / "Chưa cấu hình").
const SERVER_LABELS = new Set(['zaloOa.status', 'bookMetadata.status', 'smtp.status'])

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return files(full)
    return /\.tsx?$/.test(name) && !SKIP.some((re) => re.test(full)) ? [full] : []
  })
}

// Copy is text a person reads: JSX text, or a string with a space or a Vietnamese letter in it.
const looksLikeCopy = (text) => /\s/.test(text.trim()) || /[À-ỹ]/.test(text)

function violations(file) {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found = []
  const at = (node) => `${path.relative(src, file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    // Comparisons, switch cases and object keys are code, not copy.
    if (ts.isCaseClause(node)) { node.statements.forEach(visit); return }
    let text = null
    if (ts.isJsxText(node)) text = node.text
    else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = looksLikeCopy(node.text) ? node.text : null
    else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) text = node.text
    if (text && forbidden.test(text) && !ts.isPropertyAssignment(node.parent)) found.push(`${at(node)} "${text.trim().slice(0, 60)}"`)
    // `{copy.status}` printed as a JSX child, or `${copy.status}` inside a sentence.
    if ((ts.isJsxExpression(node) && node.expression && ts.isJsxElement(node.parent)) || ts.isTemplateSpan(node)) {
      const expr = node.expression
      if (expr && ts.isPropertyAccessExpression(expr) && RAW_FIELD.test(`.${expr.name.text}`) && !SERVER_LABELS.has(expr.getText())) {
        const sentence = ts.isTemplateSpan(node) ? looksLikeCopy(node.parent.head.text + node.literal.text) : true
        if (sentence) found.push(`${at(node)} raw ${expr.getText()}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

test('no technical status codes or jargon reach the screen', () => {
  const all = files(path.join(src, 'features')).concat(files(path.join(src, 'components'))).flatMap(violations)
  assert.deepEqual(all, [], `\n${all.join('\n')}`)
})

test('copy and role labels come from one table', () => {
  const labels = readFileSync(path.join(src, 'lib', 'status-labels.ts'), 'utf8')
  for (const code of ['PENDING_RECEIPT', 'AVAILABLE', 'RENTED', 'SOLD', 'LOST', 'BOTH', 'SALE_ONLY', 'RENTAL_ONLY', 'CASHIER']) {
    assert.match(labels, new RegExp(`${code}: '`))
  }
  assert.doesNotMatch(readFileSync(path.join(src, 'features', 'catalog', 'components', 'CatalogStatusBadge.tsx'), 'utf8'), /const copyStatusLabels/)
})
