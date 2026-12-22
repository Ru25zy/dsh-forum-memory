import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MemoryStore, readSharingState, STORAGE_DIRECTORY, SHARING_FILE } from '../lib/store.js'
import { assertReadableWorkspace, searchAcrossShared, sharedWorkspacesFor } from '../lib/shared-access.js'
import { createForumTools } from '../lib/tools.js'

const ACTOR = 'deepseek-ai/deepseek-v3.2'

function workspaceRecord(id, title, workspace, sessionIds = []) {
  return { id, title, path: workspace, sessionIds }
}

function table(registry) {
  return { list: () => registry, get: id => registry.find(item => item.id === id) }
}

test('sharing is explicit, read-only, and does not require the source writer lease', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-sharing-'))
  const wsA = path.join(temp, 'a')
  const wsB = path.join(temp, 'b')
  fs.mkdirSync(wsA)
  fs.mkdirSync(wsB)
  let a
  let b
  let reader
  try {
    a = await MemoryStore.open(wsA)
    b = await MemoryStore.open(wsB)
    a.create({ title: 'Current workspace note', body: 'Only this workspace knows the current term.', actor: ACTOR })
    const source = b.create({ title: 'Shared source insight', body: 'This source post can be reused read-only.', actor: ACTOR })

    const recA = workspaceRecord('workspace-a', 'Workspace A', wsA, ['session-a'])
    const recB = workspaceRecord('workspace-b', 'Workspace B', wsB, ['session-b'])
    const registry = table([recA, recB])

    assert.equal(readSharingState(path.join(wsB, STORAGE_DIRECTORY)).shared, false)
    assert.deepEqual(sharedWorkspacesFor(registry, recA), [])
    assert.throws(() => assertReadableWorkspace(registry, recA, recB.id), error => error.code === 'WORKSPACE_NOT_SHARED')

    const before = b.get(source.id).post.updated_at
    const state = b.setShared(true, ACTOR)
    assert.equal(state.shared, true)
    assert.equal(state.updated_by, ACTOR)
    assert.ok(state.updated_at)
    assert.equal(b.get(source.id).post.updated_at, before, 'sharing does not edit post timestamps')
    assert.equal(readSharingState(path.join(wsB, STORAGE_DIRECTORY)).shared, true)
    assert.deepEqual(sharedWorkspacesFor(registry, recA).map(item => item.id), [recB.id])
    assert.equal(assertReadableWorkspace(registry, recA, recB.id).id, recB.id)

    reader = await MemoryStore.openReadOnly(wsB)
    assert.equal(reader.search('source').total, 1)
    assert.equal(reader.search('source').items[0].id, source.id)
    await reader.close()
    reader = undefined

    const merged = await searchAcrossShared({
      registry,
      currentWorkspace: recA,
      currentStore: a,
      query: 'source',
      limit: 10,
      offset: 0,
    })
    assert.equal(merged.total, 1)
    assert.equal(merged.items[0].id, source.id)
    assert.equal(merged.items[0].workspaceId, recB.id)
    assert.equal(merged.items[0].workspaceTitle, recB.title)
    assert.deepEqual(merged.sources.map(sourceInfo => [sourceInfo.workspaceId, sourceInfo.total]), [
      [recA.id, 0],
      [recB.id, 1],
    ])

    b.setShared(false, ACTOR)
    assert.deepEqual(sharedWorkspacesFor(registry, recA), [])
    assert.throws(() => assertReadableWorkspace(registry, recA, recB.id), error => error.code === 'WORKSPACE_NOT_SHARED')
    fs.writeFileSync(path.join(wsB, '.dsh', 'forum-memory', SHARING_FILE), '{not json')
    assert.equal(readSharingState(path.join(wsB, STORAGE_DIRECTORY)).shared, false, 'malformed permission fails closed')
  } finally {
    if (reader) await reader.close()
    if (a) await a.close()
    if (b) await b.close()
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('cross-workspace search and get require opt-in and a matching workspaceId', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-sharing-tools-'))
  const wsA = path.join(temp, 'a')
  const wsB = path.join(temp, 'b')
  fs.mkdirSync(wsA)
  fs.mkdirSync(wsB)
  let a
  let b
  try {
    a = await MemoryStore.open(wsA)
    b = await MemoryStore.open(wsB)
    const source = b.create({ title: 'Shared source insight', body: 'A reusable shared source post.', actor: ACTOR })
    const recA = workspaceRecord('workspace-a', 'Workspace A', wsA, ['session-1'])
    const recB = workspaceRecord('workspace-b', 'Workspace B', wsB, ['session-2'])
    const registry = table([recA, recB])
    const stores = new Map([[path.resolve(wsA), a], [path.resolve(wsB), b]])
    const tools = Object.fromEntries(createForumTools({
      registry,
      getStore: async workspacePath => stores.get(path.resolve(workspacePath)),
    }).map(tool => [tool.name, tool]))
    const exec = {
      agent: {
        session: { id: 'session-1', header: { cwd: wsA } },
        model: { current: () => ({ provider: 'deepseek-ai', model: 'deepseek-flash' }) },
      },
    }

    assert.equal(tools.forum_memory_set_sharing.parameters.properties.shared.type, 'boolean')
    await assert.rejects(
      () => tools.forum_memory_get.execute({ id: source.id, workspaceId: recB.id }, exec),
      error => error.code === 'WORKSPACE_NOT_SHARED',
    )

    const before = await tools.forum_memory_search.execute({ query: 'shared source', includeShared: true }, exec)
    assert.equal(before.total, 0)
    assert.deepEqual(before.sources.map(item => item.workspaceId), [recA.id])

    b.setShared(true, ACTOR)
    const found = await tools.forum_memory_search.execute({ query: 'shared source', includeShared: true }, exec)
    assert.equal(found.total, 1)
    assert.equal(found.items[0].id, source.id)
    assert.equal(found.items[0].workspaceId, recB.id)
    assert.equal(found.items[0].workspaceTitle, recB.title)

    const got = await tools.forum_memory_get.execute({ id: source.id, workspaceId: recB.id }, exec)
    assert.equal(got.state, 'active')
    assert.equal(got.workspaceId, recB.id)
    assert.match(got.post.body, /shared source post/)
    await assert.rejects(
      () => tools.forum_memory_get.execute({ id: source.id }, exec),
      error => error.code === 'NOT_FOUND',
    )
    await assert.rejects(
      () => tools.forum_memory_update.execute({ id: source.id, title: 'Do not edit from another workspace' }, exec),
      error => error.code === 'SHARED_READ_ONLY'
        && error.message.includes(recB.title)
        && error.message.includes('forum_memory_update'),
    )

    const setResult = await tools.forum_memory_set_sharing.execute({ shared: true }, exec)
    assert.equal(setResult.shared, true)
    assert.equal(setResult.workspaceId, recA.id)
    assert.equal(readSharingState(path.join(wsA, STORAGE_DIRECTORY)).shared, true)

    b.setShared(false, ACTOR)
    await assert.rejects(
      () => tools.forum_memory_get.execute({ id: source.id, workspaceId: recB.id }, exec),
      error => error.code === 'WORKSPACE_NOT_SHARED',
    )
    await tools.forum_memory_set_sharing.execute({ shared: false }, exec)
    assert.equal(readSharingState(path.join(wsA, STORAGE_DIRECTORY)).shared, false)
  } finally {
    if (a) await a.close()
    if (b) await b.close()
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('a shared workspace that cannot be opened is reported as a warning without blocking local results', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-sharing-warning-'))
  const wsA = path.join(temp, 'a')
  const wsGone = path.join(temp, 'gone')
  fs.mkdirSync(wsA)
  fs.mkdirSync(path.join(wsGone, '.dsh', 'forum-memory'), { recursive: true })
  fs.writeFileSync(path.join(wsGone, '.dsh', 'forum-memory', SHARING_FILE), JSON.stringify({ version: 1, shared: true }))
  let a
  try {
    a = await MemoryStore.open(wsA)
    a.create({ title: 'Local note', body: 'A local result.', actor: ACTOR })
    const recA = workspaceRecord('workspace-a', 'Workspace A', wsA, ['session-1'])
    const recGone = workspaceRecord('workspace-gone', 'Gone workspace', wsGone, [])
    const registry = table([recA, recGone])
    const result = await searchAcrossShared({
      registry,
      currentWorkspace: recA,
      currentStore: a,
      query: 'local',
      limit: 10,
      offset: 0,
    })
    assert.equal(result.total, 1)
    assert.equal(result.warnings.length, 1)
    assert.equal(result.warnings[0].workspaceId, recGone.id)
    assert.equal(result.warnings[0].code, 'INDEX_MISSING')
  } finally {
    if (a) await a.close()
    fs.rmSync(temp, { recursive: true, force: true })
  }
})
