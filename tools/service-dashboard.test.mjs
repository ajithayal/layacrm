import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import assert from 'node:assert/strict'
import test from 'node:test'

test('service dashboard scopes tickets, averages resolutions and respects permitted actions', async () => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: 'custom',
    esbuild: { jsx: 'automatic' },
  })
  try {
    const { ServiceDashboard } = await vite.ssrLoadModule(
      '/src/ServiceDashboard.tsx',
    )
    const now = new Date().toISOString()
    const ticket = (id, asset, state) => ({
      id,
      tag: 'TEST-' + id,
      name: 'Person',
      summary: 'Repair',
      at: new Date(Date.parse(now) - 7200000).toISOString(),
      details: {
        asset,
        state,
        technician: 4,
        messages: state === 'Resolved' ? [{ at: now, action: 'Resolve' }] : [],
      },
    })
    const tickets = [
      ticket('A', 1, 'Resolved'),
      ticket('B', 1, 'Assigned'),
      ticket('C', 2, 'New'),
    ]
    const html = (options) =>
      renderToStaticMarkup(
        createElement(ServiceDashboard, {
          tickets,
          busy: false,
          reload: () => {},
          render: (r) => r.tag,
          options: { assets: [1], edit: true, search: '', ...options },
        }),
      )
    const content = html({})
    assert.match(content, /Total Tickets<\/div><strong>2</)
    for (const label of ['Open Tickets', 'Resolved Today', 'Active Agents'])
      assert.ok(content.includes(label + '</div><strong>1</strong>'))
    assert.match(content, /2\.0h/)
    assert.match(content, /Close Ticket/)
    assert.doesNotMatch(content, /TEST-C|Create Ticket|Assign Agent/)
    assert.doesNotMatch(html({ search: 'TEST-B' }), /TEST-A|Close Ticket/)
    assert.match(html({ assets: [] }), /No internal repairs/)
    assert.match(
      html({ create: () => {}, assign: () => {} }),
      /Assign Agent.*Create Ticket/s,
    )
  } finally {
    await vite.close()
  }
})
