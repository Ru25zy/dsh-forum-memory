import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { MemoryStore } from '../lib/store.js'
import { createForumWebHandler, FORUM_API_PREFIX } from '../lib/web-api.js'

test('read-only API exposes workspaces, list, search, detail and archived views', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-web-'))
  const record = { id: 'workspace-1', title: 'Test workspace', path: workspace, sessionIds: ['session-1'] }
  const registry = { list: () => [record], get: id => id === 'workspace-1' ? record : undefined }
  const store = await MemoryStore.open(workspace)
  const first = store.create({ title: 'WAL mode', body: 'SQLite WAL allows readers during writes.', actor: 'deepseek-ai/deepseek-v3.2' })
  const second = store.create({ title: 'English full text search', body: 'Use unicode61 for the English corpus.', actor: 'acme-labs/reasoner-2' })
  store.archive({ id: second.id, actor: 'acme-labs/reasoner-2', reason: 'example archive' })
  const handler = createForumWebHandler({ registry, getStore: async () => store })
  const peer = { principal: { kind: 'owner' } }
  const server = http.createServer((req, res) => { handler(req, res, peer) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}${FORUM_API_PREFIX}`
  try {
    const workspaces = await (await fetch(`${base}/workspaces`)).json()
    assert.equal(workspaces.workspaces.length, 1)
    assert.equal(workspaces.workspaces[0].id, 'workspace-1')
    assert.deepEqual(workspaces.workspaces[0].sessionIds, ['session-1'])
    assert.equal(workspaces.workspaces[0].online, true)
    assert.equal(workspaces.workspaces[0].shared, false)

    const toggled = await fetch(`${base}/sharing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'workspace-1', shared: true }),
    })
    assert.equal(toggled.status, 200)
    const sharing = await toggled.json()
    assert.equal(sharing.shared, true)
    assert.equal(sharing.updatedBy, 'dsh-ui/owner')
    const afterToggle = await (await fetch(`${base}/workspaces`)).json()
    assert.equal(afterToggle.workspaces[0].shared, true)

    const badSharing = await fetch(`${base}/sharing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'workspace-1', shared: 'yes' }),
    })
    assert.equal(badSharing.status, 400)
    assert.equal((await badSharing.json()).error.code, 'INVALID_INPUT')

    const list = await (await fetch(`${base}/posts?workspaceId=workspace-1&limit=5`)).json()
    assert.equal(list.total, 1)
    assert.equal(list.items[0].id, first.id)
    assert.ok(list.items[0].excerpt.includes('SQLite WAL'))

    const search = await (await fetch(`${base}/search?workspaceId=workspace-1&query=WAL`)).json()
    assert.equal(search.total, 1)
    assert.equal(search.query, 'WAL')

    const detail = await (await fetch(`${base}/post?workspaceId=workspace-1&id=${encodeURIComponent(first.id)}`)).json()
    assert.equal(detail.state, 'active')
    assert.match(detail.post.body, /SQLite WAL/)

    const archived = await (await fetch(`${base}/archived?workspaceId=workspace-1`)).json()
    assert.equal(archived.total, 1)
    assert.equal(archived.items[0].id, second.id)
    assert.equal(archived.items[0].archived_reason, 'example archive')

    const missing = await fetch(`${base}/posts?workspaceId=unknown`)
    assert.equal(missing.status, 404)
    assert.equal((await missing.json()).error.code, 'WORKSPACE_NOT_FOUND')

    const badLimit = await fetch(`${base}/posts?workspaceId=workspace-1&limit=999`)
    assert.equal(badLimit.status, 400)
    assert.equal((await badLimit.json()).error.code, 'INVALID_INPUT')

    const notFound = await fetch(`${base}/post?workspaceId=workspace-1&id=00000000-0000-4000-8000-000000000000`)
    assert.equal(notFound.status, 404)
    assert.equal((await notFound.json()).error.code, 'NOT_FOUND')

    const post = await fetch(`${base}/posts?workspaceId=workspace-1`, { method: 'POST' })
    assert.equal(post.status, 405)
    assert.equal(post.headers.get('allow'), 'GET')
  } finally {
    await new Promise(resolve => server.close(resolve))
    await store.close()
    fs.rmSync(workspace, { recursive: true, force: true })
  }
})

test('read-only API refuses non-owner peers', async () => {
  const handler = createForumWebHandler({ registry: { list: () => [], get: () => undefined }, getStore: async () => { throw new Error('should not open a store') } })
  const server = http.createServer((req, res2) => { handler(req, res2, { principal: { kind: 'guest' } }) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${FORUM_API_PREFIX}/workspaces`)
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error.code, 'FORBIDDEN')
    const deniedSharing = await fetch(`http://127.0.0.1:${server.address().port}${FORUM_API_PREFIX}/sharing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'workspace-1', shared: true }),
    })
    assert.equal(deniedSharing.status, 403)
    assert.equal((await deniedSharing.json()).error.code, 'FORBIDDEN')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})

test('workspace descriptors and open errors distinguish an offline directory', async () => {
  const workspace = path.join(os.tmpdir(), 'forum-memory-web-missing-' + Date.now())
  const record = { id: 'offline-1', title: 'Offline workspace', path: workspace, sessionIds: [] }
  const registry = { list: () => [record], get: id => id === 'offline-1' ? record : undefined }
  const handler = createForumWebHandler({
    registry,
    getStore: async workspacePath => MemoryStore.open(workspacePath),
  })
  const server = http.createServer((req, res) => { handler(req, res, { principal: { kind: 'owner' } }) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}${FORUM_API_PREFIX}`
  try {
    const descriptor = (await (await fetch(`${base}/workspaces`)).json()).workspaces[0]
    assert.equal(descriptor.online, false)
    assert.equal(descriptor.unavailableReason, 'missing-dir')

    const response = await fetch(`${base}/posts?workspaceId=offline-1`)
    assert.equal(response.status, 409)
    assert.equal((await response.json()).error.code, 'WORKSPACE_OFFLINE')
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
})
