import { parseDocument } from 'yaml'
import { ERROR_CODES, ForumMemoryError } from './errors.js'
import { hashBytes } from './hash.js'

export const ACTIVE_FIELDS = Object.freeze([
  'id', 'title', 'author', 'created_at', 'updated_at', 'last_edited_by',
])
export const ARCHIVE_ONLY_FIELDS = Object.freeze([
  'archived_at', 'archived_by', 'archived_reason',
])
export const ARCHIVE_FIELDS = Object.freeze([...ACTIVE_FIELDS, ...ARCHIVE_ONLY_FIELDS])
export const LIMITS = Object.freeze({ title: 300, body: 200_000, reason: 500 })

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function invalidInput(message) {
  throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, message)
}

function integrity(message, details) {
  throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, message, details)
}

/** @param {unknown} value @returns {boolean} */
export function isValidTimestamp(value) {
  if (typeof value !== 'string' || !TIMESTAMP.test(value)) return false
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value
}

/** @param {unknown} value @returns {boolean} */
export function isValidActor(value) {
  return typeof value === 'string' && /^\S+\/\S+$/.test(value)
}

/** @param {unknown} value @returns {boolean} */
export function isValidUuidV4(value) {
  return typeof value === 'string' && UUID_V4.test(value)
}

function titleProblem(value) {
  if (typeof value !== 'string') return 'title must be a string'
  const title = value.trim()
  if (title.length === 0) return 'title must not be empty'
  if (title.length > LIMITS.title) return `title must be at most ${LIMITS.title} characters`
  if (/[\u0000-\u001f\u007f]/.test(title)) return 'title must be a single line without control characters'
  return undefined
}

/**
 * Validate and normalize a title supplied to a tool.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTitleInput(value) {
  const problem = titleProblem(value)
  if (problem !== undefined) invalidInput(problem)
  return value.trim()
}

/**
 * Normalize line endings, enforce non-empty content, and terminate with LF.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeBodyInput(value) {
  if (typeof value !== 'string') invalidInput('body must be a string')
  const body = value.replace(/\r\n?/g, '\n')
  if (body.trim().length === 0) invalidInput('body must not be empty')
  if (body.length > LIMITS.body) invalidInput(`body must be at most ${LIMITS.body} characters`)
  return body.endsWith('\n') ? body : body + '\n'
}

/**
 * @param {unknown} value
 * @returns {string | undefined}
 */
export function normalizeReasonInput(value) {
  if (value === undefined) return undefined
  if (typeof value !== 'string') invalidInput('reason must be a string')
  const reason = value.trim()
  if (reason.length === 0) invalidInput('reason must not be empty when provided')
  if (reason.length > LIMITS.reason) invalidInput(`reason must be at most ${LIMITS.reason} characters`)
  if (/[\u0000-\u001f\u007f]/.test(reason)) invalidInput('reason must be a single line without control characters')
  return reason
}

function checkMeta(meta, where) {
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    integrity('front matter must be a YAML mapping')
  }
  const allowed = where === 'archive' ? ARCHIVE_FIELDS : ACTIVE_FIELDS
  for (const key of Object.keys(meta)) {
    if (!allowed.includes(key)) integrity(`unexpected front matter field "${key}"`)
  }
  for (const key of ACTIVE_FIELDS) {
    if (!Object.hasOwn(meta, key)) integrity(`missing front matter field "${key}"`)
    if (typeof meta[key] !== 'string') integrity(`front matter field "${key}" must be a string`)
  }
  if (!isValidUuidV4(meta.id)) integrity('id must be a canonical lowercase UUID v4')
  const titleIssue = titleProblem(meta.title)
  if (titleIssue !== undefined) integrity(`invalid title: ${titleIssue}`)
  if (!isValidActor(meta.author)) integrity('author must be a provider/model string')
  if (!isValidActor(meta.last_edited_by)) integrity('last_edited_by must be a provider/model string')
  if (!isValidTimestamp(meta.created_at)) integrity('created_at must be a UTC ISO 8601 timestamp with milliseconds')
  if (!isValidTimestamp(meta.updated_at)) integrity('updated_at must be a UTC ISO 8601 timestamp with milliseconds')
  if (Date.parse(meta.created_at) > Date.parse(meta.updated_at)) integrity('created_at must not be after updated_at')

  if (where === 'archive') {
    for (const key of ['archived_at', 'archived_by']) {
      if (!Object.hasOwn(meta, key)) integrity(`missing archive field "${key}"`)
      if (typeof meta[key] !== 'string') integrity(`archive field "${key}" must be a string`)
    }
    if (!isValidTimestamp(meta.archived_at)) integrity('archived_at must be a UTC ISO 8601 timestamp with milliseconds')
    if (!isValidActor(meta.archived_by)) integrity('archived_by must be a provider/model string')
    if (Date.parse(meta.archived_at) < Date.parse(meta.created_at)) integrity('archived_at must not be before created_at')
    if (Object.hasOwn(meta, 'archived_reason')) {
      if (typeof meta.archived_reason !== 'string') integrity('archived_reason must be a string')
      const reason = meta.archived_reason.trim()
      if (reason.length === 0) integrity('archived_reason must not be empty when present')
      if (reason.length > LIMITS.reason) integrity(`archived_reason must be at most ${LIMITS.reason} characters`)
      if (/[\u0000-\u001f\u007f]/.test(reason)) integrity('archived_reason must be a single line without control characters')
    }
  }

  const ordered = {}
  for (const key of allowed) {
    if (Object.hasOwn(meta, key)) ordered[key] = meta[key]
  }
  return ordered
}

/**
 * Parse strict Front Matter + body text. Byte-level checks happen in parsePostBytes.
 * @param {string} text
 * @returns {{ meta: object, body: string }}
 */
export function parsePostText(text) {
  if (typeof text !== 'string') integrity('post must be text')
  if (text.charCodeAt(0) === 0xfeff) integrity('files must not start with a UTF-8 BOM')
  if (text.includes('\r')) integrity('files must use LF line endings')
  if (!text.startsWith('---\n')) integrity('file must begin with a YAML front matter delimiter')
  if (!text.endsWith('\n')) integrity('file must end with a newline')
  const closing = text.indexOf('\n---\n', 4)
  if (closing === -1) integrity('front matter closing delimiter is missing')
  const yamlText = text.slice(4, closing)
  const body = text.slice(closing + 5)
  let document
  try {
    document = parseDocument(yamlText, { schema: 'core', uniqueKeys: true })
  } catch (error) {
    integrity('could not parse YAML front matter: ' + (error instanceof Error ? error.message : String(error)))
  }
  if (document.errors.length > 0) {
    const first = document.errors[0]
    integrity('invalid YAML front matter: ' + first.message.split('\n')[0])
  }
  let raw
  try {
    raw = document.toJS()
  } catch (error) {
    integrity('could not read YAML front matter: ' + (error instanceof Error ? error.message : String(error)))
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    integrity('front matter must be a YAML mapping')
  }
  if (body.trim().length === 0) integrity('body must not be empty')
  if (body.length > LIMITS.body) integrity(`body must be at most ${LIMITS.body} characters`)
  return { meta: raw, body }
}

/**
 * Parse and strictly validate a complete Markdown post file.
 * @param {Buffer | Uint8Array | string} bytes
 * @param {{ where?: 'active' | 'archive', expectedId?: string }} [options]
 * @returns {{ record: object, body: string, hash: string }}
 */
export function parsePostBytes(bytes, options = {}) {
  const input = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes)
  const text = input.toString('utf8')
  if (!Buffer.from(text, 'utf8').equals(input)) integrity('file is not valid UTF-8')
  const { meta, body } = parsePostText(text)
  const where = options.where ?? 'active'
  const record = checkMeta(meta, where)
  if (options.expectedId !== undefined && record.id !== options.expectedId) {
    integrity('post id must match its file name', { expectedId: options.expectedId, actualId: record.id })
  }
  return { record, body, hash: hashBytes(input) }
}

/**
 * Canonical serialization: quoted strings in stable field order, LF endings.
 * @param {object} meta
 * @param {string} body - already normalized and newline-terminated
 * @returns {string}
 */
export function serializePost(meta, body) {
  if (typeof body !== 'string' || !body.endsWith('\n')) throw new TypeError('body must end with a newline')
  const isArchive = ARCHIVE_ONLY_FIELDS.some(field => Object.hasOwn(meta, field))
  const order = isArchive ? ARCHIVE_FIELDS : ACTIVE_FIELDS
  const lines = ['---']
  for (const key of order) {
    if (!Object.hasOwn(meta, key)) continue
    const value = meta[key]
    if (typeof value !== 'string') throw new TypeError(`field ${key} must be a string`)
    lines.push(`${key}: ${JSON.stringify(value)}`)
  }
  lines.push('---')
  return lines.join('\n') + '\n' + body
}

/**
 * @param {object} meta
 * @returns {object}
 */
export function stripArchiveFields(meta) {
  const active = {}
  for (const key of ACTIVE_FIELDS) active[key] = meta[key]
  return active
}

/**
 * The record stored in an indexed table, without the derived file hash/body.
 * @param {object} record
 * @returns {object}
 */
export function publicRecord(record) {
  const out = {}
  for (const key of ACTIVE_FIELDS) out[key] = record[key]
  for (const key of ARCHIVE_ONLY_FIELDS) {
    if (Object.hasOwn(record, key)) out[key] = record[key]
  }
  return out
}
