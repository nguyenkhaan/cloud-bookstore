import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

let server
let AuthContext
let PermissionsProvider
let RoleGuard
let routesSource

before(async () => {
  server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true },
  })
  ;({ AuthContext } = await server.ssrLoadModule('/src/context/AuthProvider.ts'))
  ;({ PermissionsProvider } = await server.ssrLoadModule('/src/context/PermissionsProvider.tsx'))
  ;({ RoleGuard } = await server.ssrLoadModule('/src/routes/RoleGuard.tsx'))
  routesSource = readFileSync(resolve(import.meta.dirname, '..', 'src', 'routes', 'AppRoutes.tsx'), 'utf8')
})

after(async () => {
  await server?.close()
})

function renderGuard(role, screenId) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnMount: false } } })
  return renderToStaticMarkup(
    React.createElement(
      MemoryRouter,
      null,
      React.createElement(
        QueryClientProvider,
        { client },
        React.createElement(
          AuthContext.Provider,
          {
            value: {
              session: { authenticated: true, user: { id: `user-${role}`, email: `${role}@example.test`, roleCode: role } },
              isInitializing: false,
            },
          },
          React.createElement(
            PermissionsProvider,
            null,
            React.createElement(
              RoleGuard,
              { screenId },
              React.createElement('span', { 'data-testid': 'protected-child' }, 'protected content'),
            ),
          ),
        ),
      ),
    ),
  )
}

test('RoleGuard mounts the protected child for a readable role', () => {
  const html = renderGuard('ADMIN', 'reportsRevenueExpense')
  assert.match(html, /data-testid="protected-child"/)
  assert.doesNotMatch(html, /Không có quyền truy cập trang này/)
})

test('RoleGuard renders nothing for N while grants load, then redirects instead of showing the screen', () => {
  const html = renderGuard('CASHIER', 'reportsRevenueExpense')
  assert.doesNotMatch(html, /data-testid="protected-child"/)
  assert.doesNotMatch(html, /403/, 'no 403 flash before the server grants are known')
  assert.equal(html, '')
  const guard = readFileSync(resolve(import.meta.dirname, '..', 'src', 'routes', 'RoleGuard.tsx'), 'utf8')
  assert.match(guard, /readableSiblingPathFor\(/)
  assert.match(guard, /getFirstAllowedWorkspacePath\(/)
  assert.match(guard, /<Navigate replace to=\{target\} \/>/)
})

test('RoleGuard fails closed for an invalid role', () => {
  const html = renderGuard('UNKNOWN_ROLE', 'dashboard')
  assert.doesNotMatch(html, /data-testid="protected-child"/)
  assert.match(html, /403/)
})

test('AppRoutes uses RoleGuard for aliases before navigation and removes ad-hoc role guards', () => {
  assert.doesNotMatch(routesSource, /function RequireRole/)
  assert.doesNotMatch(routesSource, /<RequireRole/)
  assert.doesNotMatch(routesSource, /path="\/book-series"/)
  assert.match(routesSource, /path="\/catalog\/suppliers"[\s\S]*?RoleGuard/)
  assert.match(routesSource, /path=\{workspacePaths\.inventory\}[\s\S]*?screenId="catalogSeries"/)
})
