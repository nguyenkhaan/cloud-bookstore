import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('a cover with an image is a magnifier button; without one it stays a plain tile', async (t) => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true } })
  t.after(() => server.close())
  const { ZoomableCover } = await server.ssrLoadModule('/src/features/catalog/components/ZoomableCover.tsx')
  const withImage = renderToStaticMarkup(React.createElement(ZoomableCover, { imageUrl: 'https://img/cover.jpg', title: 'Doraemon' }))
  assert.match(withImage, /<button[^>]*aria-label="Phóng to ảnh bìa Doraemon"/)
  assert.match(withImage, /cursor-zoom-in/)
  const withoutImage = renderToStaticMarkup(React.createElement(ZoomableCover, { imageUrl: null, title: 'Doraemon' }))
  assert.doesNotMatch(withoutImage, /<button|cursor-zoom-in/)
  assert.match(withoutImage, /Chưa có ảnh bìa/)
})

test('title and edition pages use the zoomable cover, which opens a dialog with the full image', () => {
  assert.match(read('features/catalog/pages/TitleDetailPage.tsx'), /<ZoomableCover [^>]*imageUrl=\{title\.coverImageUrl\}/)
  assert.match(read('features/catalog/pages/EditionDetailPage.tsx'), /<ZoomableCover [^>]*imageUrl=\{edition\.coverImageUrl\}/)
  const cover = read('features/catalog/components/ZoomableCover.tsx')
  assert.match(cover, /<Dialog title=\{`Ảnh bìa \$\{title\}`\} size="lg"[\s\S]*?triggerRef=\{triggerRef\}>/)
  // One frame size for every image: small and large covers open the same dialog.
  assert.match(cover, /className="h-\[70dvh\] w-full[^"]*object-contain"/)
})
