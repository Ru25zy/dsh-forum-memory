import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePostBytes,
  parsePostText,
  serializePost,
  normalizeBodyInput,
  normalizeReasonInput,
  normalizeTitleInput,
  isValidTimestamp,
  isValidUuidV4,
  isValidActor,
} from '../lib/frontmatter.js'

const ID = '0d8f1a6c-2b7e-4f43-9a51-7c3e2d4b8f10'
const META = {
  id: ID,
  title: 'Use WAL mode: "safe" reads',
  author: 'deepseek-ai/deepseek-v3.2',
  created_at: '2026-12-22T11:20:00.000Z',
  updated_at: '2026-12-22T11:20:00.000Z',
  last_edited_by: 'deepseek-ai/deepseek-v3.2',
}
const BODY = '## Statement\n\nUse SQLite WAL mode.\n'

function isCode(code) {
  return error => {
    assert.equal(error.code, code)
    return true
  }
}

test('canonical serialization round-trips and is deterministic', () => {
  const text = serializePost(META, BODY)
  assert.ok(text.startsWith('---\n'))
  assert.ok(text.includes('title: "Use WAL mode: \\"safe\\" reads"\n'))
  assert.equal(text.endsWith('---\n' + BODY), true)
  const parsed = parsePostBytes(Buffer.from(text, 'utf8'), { where: 'active', expectedId: ID })
  assert.deepEqual(parsed.record, META)
  assert.equal(parsed.body, BODY)
  assert.match(parsed.hash, /^sha256:[0-9a-f]{64}$/)
  assert.equal(serializePost(META, BODY), text)
})

test('archive fields are accepted only on archived posts, with optional reason', () => {
  const archived = {
    ...META,
    archived_at: '2026-12-22T12:00:00.000Z',
    archived_by: 'acme-labs/reasoner-2',
    archived_reason: 'superseded',
  }
  const text = serializePost(archived, BODY)
  const parsed = parsePostBytes(text, { where: 'archive', expectedId: ID })
  assert.deepEqual(parsed.record, archived)

  const noReason = { ...archived }
  delete noReason.archived_reason
  assert.deepEqual(parsePostBytes(serializePost(noReason, BODY), { where: 'archive' }).record, noReason)
  assert.throws(() => parsePostBytes(text, { where: 'active' }), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostBytes(serializePost(META, BODY), { where: 'archive' }), isCode('INTEGRITY_ERROR'))
})

test('strict schema rejects unknown fields, missing fields and wrong types', () => {
  const text = serializePost(META, BODY)
  const withUnknown = text.replace('\n---\n', '\ntags: "sqlite"\n---\n')
  assert.throws(() => parsePostBytes(withUnknown), isCode('INTEGRITY_ERROR'))

  const noAuthor = { ...META }
  delete noAuthor.author
  const rawMissing = '---\n' + Object.entries(noAuthor).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n') + '\n---\n' + BODY
  assert.throws(() => parsePostBytes(rawMissing), isCode('INTEGRITY_ERROR'))

  const wrongType = text.replace(/^updated_at: .*$/m, 'updated_at: 20261222')
  assert.throws(() => parsePostBytes(wrongType), isCode('INTEGRITY_ERROR'))

  assert.throws(() => parsePostBytes(serializePost({ ...META, id: 'not-a-uuid' }, BODY)), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostBytes(serializePost({ ...META, author: 'no-provider-separator' }, BODY)), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostBytes(serializePost({ ...META, created_at: '2026-12-22T11:20:00Z' }, BODY)), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostBytes(serializePost({ ...META, created_at: '2026-12-23T11:20:00.000Z' }, BODY)), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostBytes(serializePost(META, 'body\n'), { expectedId: 'a1c4e7f2-58d3-4b66-8e90-1f6d2a4c7b33' }), isCode('INTEGRITY_ERROR'))
})

test('LF, UTF-8 BOM, duplicate keys, missing delimiters and empty bodies are rejected', () => {
  const text = serializePost(META, BODY)
  assert.throws(() => parsePostText('\uFEFF' + text), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostText(text.replace(/\n/g, '\r\n')), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostText(text.replace('\n---\n', '\n---')), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostText(text.replace('## Statement\n\nUse SQLite WAL mode.\n', '   \n')), isCode('INTEGRITY_ERROR'))
  assert.throws(() => parsePostText(text.replace('## Statement\n\nUse SQLite WAL mode.\n', '')), isCode('INTEGRITY_ERROR'))

  const duplicateId = text.replace(/^id: .*$/m, match => `${match}\n${match}`)
  assert.throws(() => parsePostText(duplicateId), isCode('INTEGRITY_ERROR'))

  const invalidUtf8 = Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0xff])])
  assert.throws(() => parsePostBytes(invalidUtf8), isCode('INTEGRITY_ERROR'))
})

test('input normalizers enforce the documented limits and shapes', () => {
  assert.equal(normalizeTitleInput('  title  '), 'title')
  assert.equal(normalizeBodyInput('a\r\nb'), 'a\nb\n')
  assert.equal(normalizeBodyInput('a\n'), 'a\n')
  assert.equal(normalizeReasonInput(undefined), undefined)
  assert.equal(normalizeReasonInput('  reason  '), 'reason')
  assert.throws(() => normalizeReasonInput(''), isCode('INVALID_INPUT'))
  assert.throws(() => normalizeTitleInput('   '), isCode('INVALID_INPUT'))
  assert.throws(() => normalizeBodyInput('   '), isCode('INVALID_INPUT'))
  assert.equal(isValidTimestamp('2026-12-22T11:20:00.000Z'), true)
  assert.equal(isValidTimestamp('2026-02-30T11:20:00.000Z'), false)
  assert.equal(isValidUuidV4(ID), true)
  assert.equal(isValidUuidV4(ID.toUpperCase()), false)
  assert.equal(isValidActor('provider/model'), true)
  assert.equal(isValidActor('provider/model/with-slash'), true)
  assert.equal(isValidActor('just-a-model'), false)
})
