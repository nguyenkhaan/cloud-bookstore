import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('a new title starts in the series the list is filtered by, and the result is announced', () => {
  const dialog = read('features/catalog/components/TitleEditorDialog.tsx')
  assert.match(dialog, /useState\(title \? title\.seriesId \?\? '' : defaultSeriesId \?\? ''\)/)
  const page = read('features/catalog/pages/TitleListPage.tsx')
  assert.match(page, /<TitleEditorDialog defaultSeriesId=\{seriesId \|\| undefined\}/)
  assert.match(page, /không thuộc bộ đang lọc nên không hiện ở đây/)
})

test('photos are downscaled to 2048px before upload, while the signature is requested', () => {
  const code = ts.transpileModule(read('features/uploads/shrink-image.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports })
  assert.equal(JSON.stringify(exports.fitWithin(4000, 3000)), JSON.stringify({ width: 2048, height: 1536 }))
  assert.equal(JSON.stringify(exports.fitWithin(1500, 3000)), JSON.stringify({ width: 1024, height: 2048 }))
  assert.equal(JSON.stringify(exports.fitWithin(800, 1200)), JSON.stringify({ width: 800, height: 1200 }))
  const service = read('features/uploads/upload.service.ts')
  assert.match(service, /Promise\.all\(\[requestUploadSignature\(ownerType\), shrinkImage\(file\)\]\)/)
  assert.match(service, /uploadToCloudinary\(signature, upload\)/)
})
