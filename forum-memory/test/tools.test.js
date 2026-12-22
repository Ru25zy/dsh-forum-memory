import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MemoryStore } from '../lib/store.js'
import { createForumTools, actorFromExec } from '../lib/tools.js'

const WORKSPACE_ID = 'workspace-1'
const SESSION_ID = 'session-1'

function makeHarness(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-tools-'))
  const workspaceRecord = { id: WORKSPACE_ID, title: 'Test workspace', path: workspace, sessionIds: [SESSION_ID] }
  const registry = { list: () => [workspaceRecord], get: id => id === WORKSPACE_ID ? workspaceRecord : undefined }
  let store
  let model = { provider: 'deepseek-ai', model: 'deepseek-v3.2' }
  const exec = { agent: { session: { id: SESSION_ID, header: { cwd: workspace } }, model: { current: () => model } } }
  const getStore = async () => {
    if (!store) store = await MemoryStore.open(workspace)
    return store
  }
  const tools = Object.fromEntries(createForumTools({ registry, getStore }).map(tool => [tool.name, tool]))
  const cleanup = async () => {
    if (store) await store.close()
    fs.rmSync(workspace, { recursive: true, force: true })
  }
  return { workspace, tools, exec, setModel: next => { model = next }, cleanup }
}

test('tool parameters never expose author or timestamps', async () => {
  const h = makeHarness()
  try {
    for (const name of ['forum_memory_create', 'forum_memory_update', 'forum_memory_archive', 'forum_memory_restore', 'forum_memory_get', 'forum_memory_search']) {
      assert.ok(h.tools[name], `tool ${name} is registered`)
      const properties = h.tools[name].parameters.properties
      for (const forbidden of ['author', 'last_edited_by', 'created_at', 'updated_at', 'archived_at', 'archived_by', 'path']) {
        assert.equal(Object.hasOwn(properties, forbidden), false, `${name} must not accept ${forbidden}`)
      }
    }
  } finally {
    await h.cleanup()
  }
})

test('tools create, update, archive, restore and read with host-filled metadata', async () => {
  const h = makeHarness()
  try {
    const createArgs = { title: 'Use WAL mode', body: 'Enable SQLite WAL mode for concurrent reads.' }
    const created = await h.tools.forum_memory_create.execute(createArgs, h.exec)
    assert.equal(created.post.title, createArgs.title)
    assert.equal(created.post.author, 'deepseek-ai/deepseek-v3.2')
    assert.equal('body' in created.post, false)
    assert.equal(created.post.created_at, created.post.updated_at)

    h.setModel({ provider: 'acme-labs', model: 'reasoner-2' })
    const updated = await h.tools.forum_memory_update.execute({
      id: created.post.id, title: 'Use WAL for the memory index', body: 'Enable SQLite WAL mode for concurrent reads and writes.\n',
    }, h.exec)
    assert.equal(updated.post.author, 'deepseek-ai/deepseek-v3.2')
    assert.equal(updated.post.created_at, created.post.created_at)
    assert.equal(updated.post.last_edited_by, 'acme-labs/reasoner-2')
    assert.ok(updated.post.updated_at > created.post.updated_at)

    const got = await h.tools.forum_memory_get.execute({ id: created.post.id }, h.exec)
    assert.equal(got.state, 'active')
    assert.match(got.post.body, /WAL mode/)

    const found = await h.tools.forum_memory_search.execute({ query: 'WAL index' }, h.exec)
    assert.equal(found.total, 1)
    assert.equal(found.items[0].id, created.post.id)

    const archived = await h.tools.forum_memory_archive.execute({ id: created.post.id, reason: 'replaced' }, h.exec)
    assert.equal(archived.post.archived_reason, 'replaced')
    assert.equal(archived.post.archived_by, 'acme-labs/reasoner-2')
    assert.equal((await h.tools.forum_memory_search.execute({ query: 'WAL' }, h.exec)).total, 0)
    assert.equal((await h.tools.forum_memory_get.execute({ id: created.post.id }, h.exec)).state, 'archived')

    const restored = await h.tools.forum_memory_restore.execute({ id: created.post.id }, h.exec)
    assert.equal(restored.post.author, 'deepseek-ai/deepseek-v3.2')
    assert.equal(restored.post.updated_at, updated.post.updated_at)
    assert.equal('archived_at' in restored.post, false)
    assert.equal((await h.tools.forum_memory_search.execute({ query: 'WAL' }, h.exec)).total, 1)
  } finally {
    await h.cleanup()
  }
})

test('tool failures carry stable codes and missing model selection refuses writes', async () => {
  const h = makeHarness()
  try {
    const created = await h.tools.forum_memory_create.execute({ title: 'T', body: 'B' }, h.exec)
    await assert.rejects(
      () => h.tools.forum_memory_get.execute({ id: '00000000-0000-4000-8000-000000000000' }, h.exec),
      error => error.code === 'NOT_FOUND' && /^\[NOT_FOUND\]/.test(error.message),
    )
    await assert.rejects(
      () => h.tools.forum_memory_update.execute({ id: '00000000-0000-4000-8000-000000000000', title: 'X' }, h.exec),
      error => error.code === 'NOT_FOUND',
    )
    h.setModel(undefined)
    await assert.rejects(
      () => h.tools.forum_memory_update.execute({ id: created.post.id, title: 'X' }, h.exec),
      error => error.code === 'MODEL_UNAVAILABLE',
    )
    await assert.rejects(
      () => h.tools.forum_memory_create.execute({ title: '   ', body: 'B' }, { ...h.exec, agent: { ...h.exec.agent, model: { current: () => ({ provider: 'p', model: 'm' }) } } }),
      error => error.code === 'INVALID_INPUT',
    )
  } finally {
    await h.cleanup()
  }
})

test('actorFromExec composes provider/model and rejects missing selection', () => {
  assert.equal(actorFromExec({ agent: { model: { current: () => ({ provider: 'p', model: 'm' }) } } }), 'p/m')
  assert.throws(() => actorFromExec({}), error => error.code === 'MODEL_UNAVAILABLE')
  assert.throws(() => actorFromExec({ agent: { model: { current: () => undefined } } }), error => error.code === 'MODEL_UNAVAILABLE')
})
