import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { MemoryStore, rebuildWorkspaceIndex, STORAGE_DIRECTORY, excerptFromMarkdown } from '../lib/store.js'
import { hashBytes } from '../lib/hash.js'
import { serializePost, normalizeBodyInput, parsePostBytes } from '../lib/frontmatter.js'

const ACTOR_A = 'deepseek-ai/deepseek-v3.2'
const ACTOR_B = 'acme-labs/reasoner-2'

function makeWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-store-'))
}

function storePaths(workspace) {
  const root = path.join(workspace, STORAGE_DIRECTORY)
  return {
    root,
    postsDir: path.join(root, 'posts'),
    archiveDir: path.join(root, 'archive'),
    dbPath: path.join(root, 'index.sqlite'),
    lockPath: path.join(root, 'writer.lock'),
  }
}

function isCode(code) {
  return (error) => {
    assert.equal(error.code, code)
    return true
  }
}

function makeNow(start = '2026-12-22T12:00:00.000Z') {
  let value = Date.parse(start)
  return () => new Date((value += 1000))
}

async function cleanupStore(store, workspace) {
  if (store) {
    try { await store.close() } catch { /* ignore */ }
  }
  fs.rmSync(workspace, { recursive: true, force: true })
}

test('create, update, search, archive, restore lifecycle', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const created = store.create({
      title: '  Use WAL mode  ',
      body: '## Statement\r\n\r\nUse SQLite WAL mode for the memory index.',
      actor: ACTOR_A,
    })
    assert.match(created.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    assert.equal(created.title, 'Use WAL mode')
    assert.equal(created.author, ACTOR_A)
    assert.equal(created.last_edited_by, ACTOR_A)
    assert.equal(created.created_at, created.updated_at)
    assert.match(created.body, /^## Statement\n\nUse SQLite WAL mode for the memory index\.\n$/)

    const paths = storePaths(workspace)
    const filePath = path.join(paths.postsDir, `${created.id}.md`)
    const raw = fs.readFileSync(filePath)
    const parsed = parsePostBytes(raw, { where: 'active', expectedId: created.id })
    assert.equal(parsed.record.title, 'Use WAL mode')
    assert.equal(parsed.hash, hashBytes(raw))

    assert.equal(store.list().total, 1)
    assert.equal(store.get(created.id).state, 'active')
    assert.equal(store.search('WAL').total, 1)
    assert.equal(store.search('index').total, 1)
    assert.equal(store.search('not-a-real-term').total, 0)

    const updated = store.update({
      id: created.id,
      title: 'Use WAL mode for the memory index',
      actor: ACTOR_B,
    })
    assert.equal(updated.id, created.id)
    assert.equal(updated.author, ACTOR_A)
    assert.equal(updated.created_at, created.created_at)
    assert.ok(updated.updated_at > created.updated_at)
    assert.equal(updated.last_edited_by, ACTOR_B)
    assert.equal(updated.body, created.body)
    assert.equal(fs.existsSync(filePath), true)

    const noop = store.update({ id: created.id, title: updated.title, body: updated.body, actor: ACTOR_A })
    assert.equal(noop.updated_at, updated.updated_at)
    assert.equal(noop.last_edited_by, ACTOR_B)

    const archived = store.archive({ id: created.id, actor: ACTOR_A, reason: 'superseded by v2' })
    assert.equal(archived.archived_by, ACTOR_A)
    assert.equal(archived.archived_reason, 'superseded by v2')
    assert.equal(archived.updated_at, updated.updated_at)
    assert.equal(archived.last_edited_by, ACTOR_B)
    assert.equal(store.list().total, 0)
    assert.equal(store.search('WAL').total, 0)
    assert.equal(store.listArchived().total, 1)
    assert.equal(store.get(created.id).state, 'archived')
    assert.equal(fs.existsSync(filePath), false)
    assert.equal(fs.existsSync(path.join(paths.archiveDir, `${created.id}.md`)), true)

    const restored = store.restore({ id: created.id, actor: ACTOR_A })
    assert.equal(restored.updated_at, updated.updated_at)
    assert.equal(restored.last_edited_by, ACTOR_B)
    assert.equal('archived_at' in restored, false) // returned record gets normalized through archive helpers below
    assert.equal(store.get(created.id).state, 'active')
    assert.equal(store.list().total, 1)
    assert.equal(store.listArchived().total, 0)
    assert.equal(store.get(created.id).post.archived_at, undefined)
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('search is English word based, bounded and paginated', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    store.create({ title: 'SQLite WAL mode', body: 'Write ahead logging for concurrency.', actor: ACTOR_A })
    store.create({ title: 'Memory search with FTS5', body: 'Use unicode61 for English text.', actor: ACTOR_B })
    store.create({ title: 'Archive instead of delete', body: 'Move files into the archive directory.', actor: ACTOR_A })

    assert.equal(store.search('wal').total, 1)
    assert.equal(store.search('SQLITE').total, 1)
    assert.equal(store.search('memory fts5').total, 1)
    assert.equal(store.search('memory archive').total, 0)
    assert.equal(store.search('unicode61').items[0].title, 'Memory search with FTS5')
    assert.equal(store.list({ limit: 2 }).items.length, 2)
    assert.equal(store.list({ limit: 2, offset: 2 }).items.length, 1)
    assert.equal(store.search('the').total, 1) // "the" appears only in the second body
    assert.throws(() => store.list({ limit: 0 }), isCode('INVALID_INPUT'))
    assert.throws(() => store.list({ offset: -1 }), isCode('INVALID_INPUT'))
    assert.throws(() => store.update({ id: 'missing', actor: ACTOR_A }), isCode('INVALID_INPUT'))
    assert.throws(() => store.update({ id: 'missing', title: 'x', actor: 'not-a-provider-model' }), isCode('INVALID_INPUT'))
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('explicit external edits are rejected as integrity errors', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const post = store.create({ title: 'Original title', body: 'Original body.', actor: ACTOR_A })
    const paths = storePaths(workspace)
    const file = path.join(paths.postsDir, `${post.id}.md`)
    fs.appendFileSync(file, '\nDirectly edited outside the tools.\n')
    assert.throws(() => store.list(), isCode('INTEGRITY_ERROR'))
    assert.throws(() => store.get(post.id), isCode('INTEGRITY_ERROR'))
    assert.throws(() => store.update({ id: post.id, title: 'New title', actor: ACTOR_A }), isCode('INTEGRITY_ERROR'))
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('a second MemoryStore cannot open the same workspace until the first releases its lock', async () => {
  const workspace = makeWorkspace()
  let first
  let second
  try {
    first = await MemoryStore.open(workspace)
    await assert.rejects(() => MemoryStore.open(workspace), isCode('WORKSPACE_BUSY'))
    await first.close()
    first = undefined
    second = await MemoryStore.open(workspace)
    assert.equal(second.list().total, 0)
    await second.close()
    second = undefined
  } finally {
    await cleanupStore(first, workspace)
    if (second) await second.close()
  }
})

test('missing database with existing posts requires controlled rebuild', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const active = store.create({ title: 'Keep me', body: 'Active body.', actor: ACTOR_A })
    store.create({ title: 'Also active', body: 'Second body.', actor: ACTOR_B })
    const archived = store.create({ title: 'Old post', body: 'Archived body.', actor: ACTOR_A })
    store.archive({ id: archived.id, actor: ACTOR_A, reason: 'old' })
    await store.close()
    store = undefined

    const paths = storePaths(workspace)
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(paths.dbPath + suffix, { force: true })
    await assert.rejects(() => MemoryStore.open(workspace), isCode('INDEX_MISSING'))

    const rebuilt = await rebuildWorkspaceIndex(workspace)
    assert.equal(rebuilt.active, 2)
    assert.equal(rebuilt.archived, 1)

    store = await MemoryStore.open(workspace)
    assert.equal(store.list().total, 2)
    assert.equal(store.get(active.id).post.body, 'Active body.\n')
    assert.equal(store.get(archived.id).state, 'archived')
    assert.equal(store.listArchived().total, 1)
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('pending update intent rolls forward from the file the tool already wrote', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const post = store.create({ title: 'Before', body: 'Body before.', actor: ACTOR_A })
    const paths = storePaths(workspace)
    const activePath = path.join(paths.postsDir, `${post.id}.md`)
    const before = fs.readFileSync(activePath)
    const newRecord = {
      ...post,
      title: 'After crash',
      updated_at: '2026-12-23T00:00:00.000Z',
      last_edited_by: ACTOR_B,
    }
    const newBytes = Buffer.from(serializePost(newRecord, normalizeBodyInput('Body after.')), 'utf8')
    await store.close()
    store = undefined

    const db = new DatabaseSync(paths.dbPath)
    db.prepare('INSERT INTO pending_op (id,op,post_id,old_hash,new_hash,actor,started_at) VALUES (1,?,?,?,?,?,?)')
      .run('update', post.id, hashBytes(before), hashBytes(newBytes), ACTOR_B, newRecord.updated_at)
    db.close()
    fs.writeFileSync(activePath, newBytes)

    store = await MemoryStore.open(workspace)
    assert.equal(store.get(post.id).post.title, 'After crash')
    assert.equal(store.get(post.id).post.updated_at, newRecord.updated_at)
    assert.equal(store.get(post.id).post.last_edited_by, ACTOR_B)
    assert.equal(store.search('after').total, 1)
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('pending archive intent finishes the intermediate two-path state', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const post = store.create({ title: 'Pending archive', body: 'Archive me eventually.', actor: ACTOR_A })
    const paths = storePaths(workspace)
    const activePath = path.join(paths.postsDir, `${post.id}.md`)
    const archivePath = path.join(paths.archiveDir, `${post.id}.md`)
    const oldBytes = fs.readFileSync(activePath)
    const archiveRecord = {
      ...post,
      archived_at: '2026-12-23T01:00:00.000Z',
      archived_by: ACTOR_B,
      archived_reason: 'test recovery',
    }
    const newBytes = Buffer.from(serializePost(archiveRecord, post.body), 'utf8')
    await store.close()
    store = undefined

    const db = new DatabaseSync(paths.dbPath)
    db.prepare('INSERT INTO pending_op (id,op,post_id,old_hash,new_hash,actor,started_at) VALUES (1,?,?,?,?,?,?)')
      .run('archive', post.id, hashBytes(oldBytes), hashBytes(newBytes), ACTOR_B, archiveRecord.archived_at)
    db.close()
    fs.writeFileSync(archivePath, newBytes)
    // Both paths exist: the crash happened after the archive file was written
    // and before the active path was removed.
    assert.equal(fs.existsSync(activePath), true)
    assert.equal(fs.existsSync(archivePath), true)

    store = await MemoryStore.open(workspace)
    assert.equal(fs.existsSync(activePath), false)
    assert.equal(fs.existsSync(archivePath), true)
    assert.equal(store.list().total, 0)
    assert.equal(store.listArchived().total, 1)
    assert.equal(store.get(post.id).state, 'archived')
    assert.equal(store.get(post.id).post.archived_reason, 'test recovery')
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('pending update intent rolls back when the file was not written', async () => {
  const workspace = makeWorkspace()
  let store
  try {
    store = await MemoryStore.open(workspace, { now: makeNow() })
    const post = store.create({ title: 'Stays the same', body: 'Unchanged body.', actor: ACTOR_A })
    const paths = storePaths(workspace)
    const activePath = path.join(paths.postsDir, `${post.id}.md`)
    const bytes = fs.readFileSync(activePath)
    await store.close()
    store = undefined

    const db = new DatabaseSync(paths.dbPath)
    db.prepare('INSERT INTO pending_op (id,op,post_id,old_hash,new_hash,actor,started_at) VALUES (1,?,?,?,?,?,?)')
      .run('update', post.id, hashBytes(bytes), 'sha256:' + '0'.repeat(64), ACTOR_B, '2026-12-23T02:00:00.000Z')
    db.close()

    store = await MemoryStore.open(workspace)
    assert.equal(store.get(post.id).post.title, 'Stays the same')
    assert.equal(store.get(post.id).post.updated_at, post.updated_at)
    assert.equal(store.search('same').total, 1)
  } finally {
    await cleanupStore(store, workspace)
  }
})

test('excerpt helper is bounded and finds the first query term', () => {
  const body = '# Title\n\n' + 'a '.repeat(120) + 'target term ' + 'b '.repeat(120) + '\n'
  const excerpt = excerptFromMarkdown(body, ['target'])
  assert.ok(excerpt.includes('target'))
  assert.ok(excerpt.startsWith('…'))
  assert.ok(excerpt.length < 220)
})

test('a missing workspace directory is reported as offline, not as a generic failure', async () => {
  const workspace = path.join(os.tmpdir(), 'forum-memory-missing-' + randomUUID())
  assert.equal(fs.existsSync(workspace), false)
  await assert.rejects(() => MemoryStore.open(workspace), isCode('WORKSPACE_OFFLINE'))
})
