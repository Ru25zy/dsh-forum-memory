import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MemoryStore } from '../lib/store.js'
import { recallFtsQuery, recallTerms } from '../lib/recall.js'
import { buildRecallTurn, createRecallCommand } from '../lib/recall-command.js'
import { apply } from '../index.js'

const ACTOR = 'deepseek-ai/deepseek-v3.2'

test('recall terms drop question words, keep useful English terms, and build prefix OR queries', () => {
  const terms = recallTerms('How can a registered workspace be offline?')
  assert.deepEqual(terms, ['registered', 'workspace', 'offline'])
  assert.equal(recallTerms('工作区是否在线？').length, 0)
  const query = recallFtsQuery(['workspaces', 'offline'])
  assert.match(query, /"workspace"\*/)
  assert.match(query, /"workspaces"\*/)
  assert.match(query, / OR /)
})

test('store.recall ranks matching active posts and excludes archives', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-recall-'))
  let store
  try {
    store = await MemoryStore.open(workspace)
    const offline = store.create({
      title: 'A registered DSH workspace can still be offline',
      body: 'Registry membership is not availability. Call workspace.status() and watch for missing-dir or offline directories.',
      actor: ACTOR,
    })
    const pagination = store.create({
      title: 'Page beyond a server limit cap with offset',
      body: 'Use offset and a fixed page size when the server caps limit. Server pagination needs a final partial page.',
      actor: ACTOR,
    })
    const archived = store.create({
      title: 'Old offline workspace note',
      body: 'Offline workspaces and directories were archived.',
      actor: ACTOR,
    })
    store.archive({ id: archived.id, actor: ACTOR })

    const question = 'How do I check whether an offline workspace is available?'
    const result = store.recall(question, { limit: 5 })
    assert.equal(result.query, question)
    assert.ok(result.terms.includes('workspace'))
    assert.ok(result.items.length >= 1)
    assert.equal(result.items[0].id, offline.id)
    assert.ok(result.items.some(item => item.id === archived.id) === false)
    assert.ok(!result.items[0].body, 'recall returns ID/title candidates without bodies')

    const pageResult = store.recall('Which post explains offset pagination beyond a server limit cap?')
    assert.equal(pageResult.items[0].id, pagination.id)

    const noTerms = store.recall('工作区是否在线？')
    assert.deepEqual(noTerms.items, [])
    assert.deepEqual(noTerms.terms, [])
    assert.equal(noTerms.total, 0)

    assert.throws(() => store.recall('workspace', { limit: 11 }), error => error.code === 'INVALID_INPUT')
  } finally {
    if (store) await store.close()
    fs.rmSync(workspace, { recursive: true, force: true })
  }
})

test('forum-recall steers a user message with candidate IDs and requires forum_memory_get', async () => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'forum-memory-recall-command-'))
  let store
  try {
    store = await MemoryStore.open(workspace)
    const post = store.create({
      title: 'A registered DSH workspace can still be offline',
      body: 'Check Workspace.status(). Registry membership is not availability.',
      actor: ACTOR,
    })
    const record = { id: 'workspace-1', title: 'Test workspace', path: workspace, sessionIds: ['session-1'] }
    const registry = { list: () => [record], get: id => id === 'workspace-1' ? record : undefined }
    const command = createRecallCommand({ registry, getStore: async () => store })
    assert.equal(command.name, 'forum-recall')
    assert.ok(command.input.hint.length > 0)

    const sent = []
    const agent = {
      session: { id: 'session-1', header: { cwd: workspace } },
      steer: message => { sent.push(message) },
    }
    const question = 'How can a registered workspace be offline?'
    const result = await command.handler({ agent, rawInput: question })
    assert.equal(result.kind, 'success')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].role, 'user')
    assert.equal(sent[0].source.kind, 'user')
    assert.ok(typeof sent[0].id === 'string' && sent[0].id.length > 0)
    const text = sent[0].content[0].text
    assert.ok(text.includes(question))
    assert.ok(text.includes(post.id))
    assert.ok(text.includes(post.title))
    assert.ok(text.includes('forum_memory_get'))
    assert.ok(text.includes('read its full body'))

    await command.handler({ agent, rawInput: 'zzzz qqqq' })
    assert.equal(sent.length, 2)
    assert.match(sent[1].content[0].text, /No active forum-memory candidates matched/)
    assert.match(sent[1].content[0].text, /Do not invent forum knowledge/)

    await command.handler({ agent, rawInput: '工作区是否在线？' })
    assert.equal(sent.length, 3)
    assert.match(sent[2].content[0].text, /no usable English search terms/)
    assert.match(sent[2].content[0].text, /forum_memory_search/)

    const empty = await command.handler({ agent, rawInput: '   ' })
    assert.equal(empty.kind, 'error')
    assert.equal(sent.length, 3)
  } finally {
    if (store) await store.close()
    fs.rmSync(workspace, { recursive: true, force: true })
  }
})

test('buildRecallTurn labels candidate pointers as IDs, not evidence', () => {
  const text = buildRecallTurn('Why did the list fail?', { title: 'W' }, {
    items: [{ id: 'post-1', title: 'Limit cap' }],
    total: 1,
    terms: ['list', 'fail'],
  })
  assert.match(text, /- post-1 — Limit cap/)
  assert.match(text, /Titles are not evidence/)
  assert.match(text, /forum_memory_get/)
})

test('the Host plugin wires forum-recall through an optional commands injection', () => {
  const commands = []
  const ctx = {
    workspaceRegistry: { list: () => [], get: () => undefined },
    tools: { register: () => () => {} },
    webServer: { register: () => () => {} },
    effect(fn) { return fn() },
    inject(deps, callback) {
      assert.deepEqual(deps, ['commands'])
      callback({ commands: { register(definition) { commands.push(definition); return () => {} } } })
    },
  }
  apply(ctx)
  assert.ok(commands.some(command => command.name === 'forum-recall'))
})
