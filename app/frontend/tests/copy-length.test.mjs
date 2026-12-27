import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

// Spec UX-2026-12-27 A4.1: no on-screen sentence over 100 characters; at most 15 of 75 or more.
// Out of scope: printed receipts (pos-print.ts) and the auth/register flow, which stays unchanged.
const features = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'features')
const SKIP = /[\\/](landing|auth)[\\/]|pos-print\.ts$|\.type\.ts$/
const files = (dir) => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name)
  if (statSync(full).isDirectory()) return files(full)
  return /\.tsx?$/.test(name) && !SKIP.test(full) ? [full] : []
})

function copyLengths(file) {
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return
    let text = null
    if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => '{x}' + s.literal.text).join('')
    if (text !== null) {
      const copy = text.replace(/\s+/g, ' ').trim()
      const isClassName = ts.isJsxAttribute(node.parent) && node.parent.name.getText() === 'className'
      if (/[À-ỹ]/.test(copy) && !isClassName) {
        found.push({ length: copy.length, where: `${path.relative(features, file)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, copy })
      }
      if (ts.isTemplateExpression(node)) return
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

test('on-screen copy stays short', () => {
  const all = files(features).flatMap(copyLengths)
  const tooLong = all.filter((c) => c.length > 100).map((c) => `${c.where} (${c.length}) ${c.copy}`)
  assert.deepEqual(tooLong, [], `\n${tooLong.join('\n')}`)
  const long = all.filter((c) => c.length >= 75)
  assert.ok(long.length <= 15, `${long.length} strings of 75+ characters:\n${long.map((c) => c.where).join('\n')}`)
})
