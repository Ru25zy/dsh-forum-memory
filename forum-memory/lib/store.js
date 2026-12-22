import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import lockfile from 'proper-lockfile'
import { ERROR_CODES, ForumMemoryError } from './errors.js'
import { hashBytes } from './hash.js'
import { RECALL_DEFAULT_LIMIT, recallFtsQuery, recallTerms } from './recall.js'
import {
  ACTIVE_FIELDS,
  ARCHIVE_FIELDS,
  ARCHIVE_ONLY_FIELDS,
  isValidActor,
  normalizeBodyInput,
  normalizeReasonInput,
  normalizeTitleInput,
  parsePostBytes,
  serializePost,
  stripArchiveFields,
} from './frontmatter.js'

export const STORAGE_DIRECTORY = path.join('.dsh', 'forum-memory')
export const SHARING_FILE = 'sharing.json'
export const SCHEMA_VERSION = 1
export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 50
const PENDING_MAX = 1

/**
 * Read the per-workspace read-only sharing permission. Missing or malformed
 * state always fails closed. The flag lives beside the index so it survives
 * a controlled index rebuild and does not need a database connection.
 * @param {string} storageRoot
 * @returns {{ shared: boolean, updated_at?: string, updated_by?: string }}
 */
export function readSharingState(storageRoot) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(storageRoot, SHARING_FILE), 'utf8'))
    if (!parsed || parsed.version !== 1 || typeof parsed.shared !== 'boolean') return { shared: false }
    return {
      shared: parsed.shared === true,
      ...(typeof parsed.updated_at === 'string' ? { updated_at: parsed.updated_at } : {}),
      ...(typeof parsed.updated_by === 'string' ? { updated_by: parsed.updated_by } : {}),
    }
  } catch {
    return { shared: false }
  }
}

const SCHEMA_SQL = `
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_edited_by TEXT NOT NULL,
  file_hash TEXT NOT NULL
);
CREATE VIRTUAL TABLE posts_fts USING fts5(
  id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
CREATE TABLE archived_posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_edited_by TEXT NOT NULL,
  archived_at TEXT NOT NULL,
  archived_by TEXT NOT NULL,
  archived_reason TEXT,
  file_hash TEXT NOT NULL
);
CREATE TABLE pending_op (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  op TEXT NOT NULL CHECK (op IN ('create','update','archive','restore')),
  post_id TEXT NOT NULL,
  old_hash TEXT,
  new_hash TEXT NOT NULL,
  actor TEXT NOT NULL,
  started_at TEXT NOT NULL
);
`

const ACTIVE_SELECT = 'SELECT id,title,body,author,created_at,updated_at,last_edited_by,file_hash FROM posts'
const ARCHIVED_SELECT = 'SELECT id,title,author,created_at,updated_at,last_edited_by,archived_at,archived_by,archived_reason,file_hash FROM archived_posts'

function nowMs(now) {
  const value = typeof now === 'function' ? now() : now
  const ms = value instanceof Date ? value.getTime() : Number(value)
  if (!Number.isFinite(ms)) throw new TypeError('now() must return a Date or finite epoch milliseconds')
  return ms
}

function normalizePageOptions(options = {}) {
  const limit = options.limit ?? DEFAULT_PAGE_SIZE
  const offset = options.offset ?? 0
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, `limit must be an integer from 1 to ${MAX_PAGE_SIZE}`)
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'offset must be a non-negative integer')
  }
  return { limit, offset }
}

function assertActor(actor) {
  if (!isValidActor(actor)) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'actor must be a provider/model string')
  }
  return actor
}

function postRecordFromActiveRow(row) {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_edited_by: row.last_edited_by,
  }
}

function postRecordFromArchiveRow(row) {
  const record = {
    id: row.id,
    title: row.title,
    author: row.author,
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_edited_by: row.last_edited_by,
    archived_at: row.archived_at,
    archived_by: row.archived_by,
  }
  if (row.archived_reason !== null && row.archived_reason !== undefined) record.archived_reason = row.archived_reason
  return record
}

/** @param {string} markdown @param {string[]} terms */
export function excerptFromMarkdown(markdown, terms = []) {
  let text = String(markdown).replace(/```[\s\S]*?```/g, ' ')
  text = text.replace(/`([^`]*)`/g, '$1')
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  text = text.replace(/^#{1,6}\s+/gm, ' ')
  text = text.replace(/^\s*[-*+]\s+/gm, ' ')
  text = text.replace(/^\s*\d+\.\s+/gm, ' ')
  text = text.replace(/[>*_~]/g, ' ')
  text = text.replace(/\s+/g, ' ').trim()
  if (text.length === 0) return ''

  let start = 0
  const lower = text.toLowerCase()
  let first = -1
  for (const term of terms) {
    const at = lower.indexOf(term.toLowerCase())
    if (at !== -1 && (first === -1 || at < first)) first = at
  }
  if (first > 65) start = first - 55
  let end = Math.min(text.length, start + 185)
  if (start > 0) {
    const nextSpace = text.indexOf(' ', start)
    if (nextSpace !== -1 && nextSpace < first) start = nextSpace + 1
  }
  if (end < text.length) {
    const cut = text.lastIndexOf(' ', end)
    if (cut > Math.max(start, first === -1 ? 0 : first)) end = cut
  }
  let excerpt = text.slice(start, end).trim()
  if (start > 0) excerpt = '…' + excerpt
  if (end < text.length) excerpt = excerpt + '…'
  return excerpt
}

function queryTerms(query) {
  return String(query).trim().toLowerCase().split(/\s+/).filter(Boolean)
}

function ftsQueryFromText(query) {
  const terms = String(query).trim().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return ''
  // Quoted phrases keep FTS operators and punctuation from becoming syntax.
  return terms.map(term => '"' + term.replace(/"/g, '""') + '"').join(' AND ')
}

function asNumber(value) {
  return typeof value === 'bigint' ? Number(value) : Number(value)
}

function indexErrorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function wrapIndexError(error, code, prefix) {
  if (error instanceof ForumMemoryError) return error
  return new ForumMemoryError(code, `${prefix}: ${indexErrorMessage(error)}`)
}

function pathExists(file) {
  try {
    fs.accessSync(file)
    return true
  } catch {
    return false
  }
}

function assertWorkspaceDirectory(workspacePath) {
  let stat
  try {
    stat = fs.statSync(workspacePath)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new ForumMemoryError(ERROR_CODES.WORKSPACE_OFFLINE, 'workspace directory does not exist')
    }
    throw error
  }
  if (!stat.isDirectory()) {
    throw new ForumMemoryError(ERROR_CODES.WORKSPACE_PATH_INVALID, 'workspace path is not a directory')
  }
}

function readPostFile(filePath, where) {
  const fileName = path.basename(filePath)
  if (!fileName.endsWith('.md')) throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'post file must end in .md')
  const expectedId = fileName.slice(0, -3)
  try {
    const bytes = fs.readFileSync(filePath)
    return parsePostBytes(bytes, { where, expectedId })
  } catch (error) {
    if (error instanceof ForumMemoryError) {
      throw new ForumMemoryError(error.code, `${fileName}: ${error.message}`, error.details)
    }
    throw error
  }
}

function filesForDirectory(directory) {
  try {
    return fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
}

function scanTrackedFiles(postsDir, archiveDir) {
  const active = new Map()
  const archive = new Map()
  for (const name of filesForDirectory(postsDir)) {
    const file = readPostFile(path.join(postsDir, name), 'active')
    active.set(file.record.id, file)
  }
  for (const name of filesForDirectory(archiveDir)) {
    const file = readPostFile(path.join(archiveDir, name), 'archive')
    archive.set(file.record.id, file)
  }
  for (const id of active.keys()) {
    if (archive.has(id)) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `post ${id} exists in both posts/ and archive/`)
    }
  }
  return { active, archive }
}

function configureDatabase(db) {
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = FULL')
  db.exec('PRAGMA busy_timeout = 5000')
}

function initializeSchema(db) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(SCHEMA_SQL)
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    db.exec('COMMIT')
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* ignore */ }
    throw error
  }
}

function assertSchemaVersion(db) {
  let version
  try {
    version = asNumber(db.prepare('PRAGMA user_version').get().user_version)
  } catch (error) {
    throw wrapIndexError(error, ERROR_CODES.INDEX_INVALID, 'Could not read index schema version')
  }
  if (version !== SCHEMA_VERSION) {
    throw new ForumMemoryError(
      ERROR_CODES.INDEX_INVALID,
      `index.sqlite schema version ${version} is not supported (expected ${SCHEMA_VERSION}); rebuild the index`,
    )
  }
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name))
  for (const name of ['posts', 'posts_fts', 'archived_posts', 'pending_op']) {
    if (!tables.has(name)) throw new ForumMemoryError(ERROR_CODES.INDEX_INVALID, `index.sqlite is missing table ${name}; rebuild the index`)
  }
}

async function acquireWriterLock(rootDir, lockOptions = {}) {
  const lockfilePath = path.join(rootDir, 'writer.lock')
  try {
    return await lockfile.lock(rootDir, {
      lockfilePath,
      realpath: false,
      retries: 0,
      stale: lockOptions.staleMs ?? 30_000,
      update: lockOptions.updateMs ?? 10_000,
    })
  } catch (error) {
    if (error && error.code === 'ELOCKED') {
      throw new ForumMemoryError(ERROR_CODES.WORKSPACE_BUSY, 'This workspace memory is already open for writing in another DSH Host.')
    }
    throw error
  }
}

function atomicWrite(filePath, bytes) {
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  let fd
  try {
    fd = fs.openSync(temporary, 'wx')
    fs.writeFileSync(fd, bytes)
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = undefined
    fs.renameSync(temporary, filePath)
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch { /* ignore */ }
    }
    try { fs.unlinkSync(temporary) } catch { /* ignore */ }
    throw error
  }
}

/**
 * The single-writer store for one workspace.
 *
 * `open()` acquires a cross-process lease lock and verifies the index against
 * the Markdown files. After open, every method is synchronous: the Host event
 * loop cannot interleave two mutations inside this store.
 */
export class MemoryStore {
  /**
   * @param {string} workspacePath
   * @param {{ now?: () => Date | number, lock?: { staleMs?: number, updateMs?: number } }} [options]
   */
  static async open(workspacePath, options = {}) {
    if (typeof workspacePath !== 'string' || workspacePath.trim() === '') {
      throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'a workspace directory is required')
    }
    const workspace = path.resolve(workspacePath)
    assertWorkspaceDirectory(workspace)
    const root = path.join(workspace, STORAGE_DIRECTORY)
    const postsDir = path.join(root, 'posts')
    const archiveDir = path.join(root, 'archive')
    const dbPath = path.join(root, 'index.sqlite')

    fs.mkdirSync(postsDir, { recursive: true })
    fs.mkdirSync(archiveDir, { recursive: true })

    const release = await acquireWriterLock(root, options.lock)
    let db
    try {
      const hasDatabase = fs.existsSync(dbPath)
      const hasAnyFiles = filesForDirectory(postsDir).length > 0 || filesForDirectory(archiveDir).length > 0
      if (!hasDatabase) {
        if (hasAnyFiles) {
          throw new ForumMemoryError(
            ERROR_CODES.INDEX_MISSING,
            'index.sqlite is missing but Markdown posts exist; run the controlled index rebuild instead of opening normally',
          )
        }
        db = new DatabaseSync(dbPath)
        try {
          configureDatabase(db)
          initializeSchema(db)
        } catch (error) {
          try { db.close() } catch { /* ignore */ }
          for (const suffix of ['', '-wal', '-shm']) {
            try { fs.rmSync(dbPath + suffix, { force: true }) } catch { /* ignore */ }
          }
          throw wrapIndexError(error, ERROR_CODES.INDEX_INVALID, 'Could not initialize index.sqlite')
        }
      } else {
        try {
          db = new DatabaseSync(dbPath)
          configureDatabase(db)
          assertSchemaVersion(db)
        } catch (error) {
          if (error instanceof ForumMemoryError) throw error
          throw wrapIndexError(error, ERROR_CODES.INDEX_INVALID, 'Could not open index.sqlite')
        }
      }

      const store = new MemoryStore({ workspace, root, postsDir, archiveDir, db, release, options })
      store._ensureHealthy()
      return store
    } catch (error) {
      if (db !== undefined) {
        try { db.close() } catch { /* ignore */ }
      }
      if (release !== undefined) {
        try { await release() } catch { /* ignore */ }
      }
      throw error
    }
  }

  /**
   * Open an existing index without taking the writer lease or changing files.
   * This is the read-only view used for explicitly shared workspaces. It
   * trusts the last SQLite snapshot and does not settle pending intents;
   * writes and index maintenance always stay with the owning writer store.
   * @param {string} workspacePath
   */
  static async openReadOnly(workspacePath) {
    if (typeof workspacePath !== 'string' || workspacePath.trim() === '') {
      throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'a workspace directory is required')
    }
    const workspace = path.resolve(workspacePath)
    assertWorkspaceDirectory(workspace)
    const root = path.join(workspace, STORAGE_DIRECTORY)
    const dbPath = path.join(root, 'index.sqlite')
    if (!fs.existsSync(dbPath)) {
      throw new ForumMemoryError(ERROR_CODES.INDEX_MISSING, 'this shared workspace has no readable index.sqlite')
    }
    let db
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      assertSchemaVersion(db)
      db.exec('PRAGMA busy_timeout = 3000')
    } catch (error) {
      if (db !== undefined) {
        try { db.close() } catch { /* ignore */ }
      }
      if (error instanceof ForumMemoryError) throw error
      throw wrapIndexError(error, ERROR_CODES.INDEX_INVALID, 'Could not open shared index.sqlite')
    }
    return new MemoryStore({
      workspace, root,
      postsDir: path.join(root, 'posts'),
      archiveDir: path.join(root, 'archive'),
      db,
      release: undefined,
      options: { readOnly: true },
    })
  }

  constructor({ workspace, root, postsDir, archiveDir, db, release, options }) {
    this.workspace = workspace
    this.root = root
    this.postsDir = postsDir
    this.archiveDir = archiveDir
    this.db = db
    this.release = release
    this.now = options.now ?? (() => Date.now())
    this.readOnly = options.readOnly === true
    this.closed = false
  }

  _assertOpen() {
    if (this.closed) throw new Error('MemoryStore is closed')
  }

  _transaction(fn) {
    if (this.readOnly) throw new Error('MemoryStore is read-only')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
  }

  _activePath(id) {
    return path.join(this.postsDir, `${id}.md`)
  }

  _archivePath(id) {
    return path.join(this.archiveDir, `${id}.md`)
  }

  _hashFileOrNull(filePath) {
    try {
      return hashBytes(fs.readFileSync(filePath))
    } catch (error) {
      if (error && error.code === 'ENOENT') return null
      throw error
    }
  }

  _nextIso(afterIso) {
    let ms = nowMs(this.now)
    if (afterIso !== undefined) ms = Math.max(ms, Date.parse(afterIso) + 1)
    return new Date(ms).toISOString()
  }

  _hasPost(id) {
    return this.db.prepare('SELECT 1 AS present FROM posts WHERE id = ?').get(id) !== undefined ||
      this.db.prepare('SELECT 1 AS present FROM archived_posts WHERE id = ?').get(id) !== undefined
  }

  _pending() {
    return this.db.prepare('SELECT id,op,post_id,old_hash,new_hash,actor,started_at FROM pending_op WHERE id = 1').get()
  }

  _ensureHealthy() {
    this._assertOpen()
    if (this.readOnly) return
    const pending = this._pending()
    if (pending) this._settlePending(pending)
    this._verifyConsistency()
  }

  _verifyConsistency() {
    const scanned = scanTrackedFiles(this.postsDir, this.archiveDir)
    const activeRows = this.db.prepare(ACTIVE_SELECT).all()
    const archiveRows = this.db.prepare(ARCHIVED_SELECT).all()

    if (activeRows.length !== scanned.active.size) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'index.sqlite posts differ from posts/*.md; controlled rebuild required')
    }
    for (const row of activeRows) {
      const file = scanned.active.get(row.id)
      if (!file) throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `index row ${row.id} has no active Markdown file`)
      for (const key of ACTIVE_FIELDS) {
        if (row[key] !== file.record[key]) {
          throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `index metadata for ${row.id} differs from its Markdown file (${key})`)
        }
      }
      if (row.body !== file.body) {
        throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `index body for ${row.id} differs from its Markdown file`)
      }
      if (row.file_hash !== file.hash) {
        throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `file_hash for ${row.id} differs from its Markdown file`)
      }
    }

    if (archiveRows.length !== scanned.archive.size) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'archived_posts differs from archive/*.md; controlled rebuild required')
    }
    for (const row of archiveRows) {
      const file = scanned.archive.get(row.id)
      if (!file) throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `archive row ${row.id} has no archived Markdown file`)
      for (const key of ARCHIVE_FIELDS) {
        const fromRow = row[key] === null && key === 'archived_reason' ? undefined : row[key]
        if (fromRow !== file.record[key]) {
          throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `archive metadata for ${row.id} differs from its Markdown file (${key})`)
        }
      }
      if (row.file_hash !== file.hash) {
        throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `archive file_hash for ${row.id} differs from its Markdown file`)
      }
    }

    const indexed = this.db.prepare('SELECT id FROM posts').all().map(row => row.id).sort()
    const ftsIds = this.db.prepare('SELECT id FROM posts_fts').all().map(row => row.id).sort()
    if (JSON.stringify(indexed) !== JSON.stringify(ftsIds)) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'posts_fts does not match posts; controlled rebuild required')
    }
  }

  _classifyPending(pending, activeHash, archiveHash) {
    const { op, old_hash: oldHash, new_hash: newHash } = pending
    if (op === 'create') {
      if (activeHash === null && archiveHash === null) return 'old'
      if (activeHash === newHash && archiveHash === null) return 'new'
    } else if (op === 'update') {
      if (activeHash === oldHash && archiveHash === null) return 'old'
      if (activeHash === newHash && archiveHash === null) return 'new'
    } else if (op === 'archive') {
      if (activeHash === oldHash && archiveHash === null) return 'old'
      if (activeHash === oldHash && archiveHash === newHash) return 'intermediate'
      if (activeHash === null && archiveHash === newHash) return 'new'
    } else if (op === 'restore') {
      if (activeHash === null && archiveHash === oldHash) return 'old'
      if (activeHash === newHash && archiveHash === oldHash) return 'intermediate'
      if (activeHash === newHash && archiveHash === null) return 'new'
    }
    throw new ForumMemoryError(
      ERROR_CODES.INTEGRITY_ERROR,
      `pending ${op} for ${pending.post_id} matches neither its old, intermediate, nor new file state`,
    )
  }

  _settlePending(pending) {
    const id = pending.post_id
    const activeFile = this._activePath(id)
    const archiveFile = this._archivePath(id)
    const activeHash = this._hashFileOrNull(activeFile)
    const archiveHash = this._hashFileOrNull(archiveFile)
    let state = this._classifyPending(pending, activeHash, archiveHash)

    if (state === 'old') {
      this._transaction(() => {
        this.db.prepare('DELETE FROM pending_op WHERE id = 1').run()
      })
      return
    }

    if (state === 'intermediate') {
      const oldPath = pending.op === 'archive' ? activeFile : archiveFile
      try {
        fs.unlinkSync(oldPath)
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw error
      }
      state = 'new'
    }

    if (state !== 'new') {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `could not resolve pending ${pending.op} for ${id}`)
    }

    const resolvedActive = pathExists(activeFile) ? readPostFile(activeFile, 'active') : undefined
    const resolvedArchive = pathExists(archiveFile) ? readPostFile(archiveFile, 'archive') : undefined
    if ((resolvedActive === undefined) === (resolvedArchive === undefined)) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `pending ${pending.op} for ${id} did not leave exactly one file state`)
    }

    this._transaction(() => {
      this._deleteIndexRows(id)
      if (resolvedActive !== undefined) this._insertActive(resolvedActive)
      if (resolvedArchive !== undefined) this._insertArchived(resolvedArchive)
      this.db.prepare('DELETE FROM pending_op WHERE id = 1').run()
    })
  }

  _deleteIndexRows(id) {
    this.db.prepare('DELETE FROM posts_fts WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM posts WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM archived_posts WHERE id = ?').run(id)
  }

  _insertActive(file) {
    const r = file.record
    this.db.prepare(`
      INSERT INTO posts (id,title,body,author,created_at,updated_at,last_edited_by,file_hash)
      VALUES (?,?,?,?,?,?,?,?)
    `).run(r.id, r.title, file.body, r.author, r.created_at, r.updated_at, r.last_edited_by, file.hash)
    this.db.prepare('INSERT INTO posts_fts (id,title,body) VALUES (?,?,?)').run(r.id, r.title, file.body)
  }

  _insertArchived(file) {
    const r = file.record
    this.db.prepare(`
      INSERT INTO archived_posts
        (id,title,author,created_at,updated_at,last_edited_by,archived_at,archived_by,archived_reason,file_hash)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(
      r.id, r.title, r.author, r.created_at, r.updated_at, r.last_edited_by,
      r.archived_at, r.archived_by, r.archived_reason ?? null, file.hash,
    )
  }

  _insertPending({ op, post_id, old_hash, new_hash, actor, started_at }) {
    this._transaction(() => {
      if (this._pending() !== undefined) {
        throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'a pending operation already exists')
      }
      this.db.prepare(`
        INSERT INTO pending_op (id,op,post_id,old_hash,new_hash,actor,started_at)
        VALUES (1,?,?,?,?,?,?)
      `).run(op, post_id, old_hash ?? null, new_hash, actor, started_at)
    })
  }

  _clearPending() {
    this.db.prepare('DELETE FROM pending_op WHERE id = 1').run()
  }

  _listItemFromBody(row, terms) {
    return {
      id: row.id,
      title: row.title,
      author: row.author,
      created_at: row.created_at,
      updated_at: row.updated_at,
      last_edited_by: row.last_edited_by,
      excerpt: excerptFromMarkdown(row.body, terms),
    }
  }

  /**
   * @param {{ limit?: number, offset?: number }} [options]
   */
  list(options = {}) {
    this._ensureHealthy()
    const { limit, offset } = normalizePageOptions(options)
    const total = asNumber(this.db.prepare('SELECT COUNT(*) AS n FROM posts').get().n)
    const rows = this.db.prepare(`${ACTIVE_SELECT} ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`).all(limit, offset)
    return { items: rows.map(row => this._listItemFromBody(row, [])), total, limit, offset }
  }

  /**
   * @param {{ limit?: number, offset?: number }} [options]
   */
  listArchived(options = {}) {
    this._ensureHealthy()
    const { limit, offset } = normalizePageOptions(options)
    const total = asNumber(this.db.prepare('SELECT COUNT(*) AS n FROM archived_posts').get().n)
    const rows = this.db.prepare(`${ARCHIVED_SELECT} ORDER BY archived_at DESC, id ASC LIMIT ? OFFSET ?`).all(limit, offset)
    return {
      items: rows.map(row => {
        const record = postRecordFromArchiveRow(row)
        return { ...record, excerpt: '' }
      }),
      total,
      limit,
      offset,
    }
  }

  /**
   * @param {string} query
   * @param {{ limit?: number, offset?: number }} [options]
   */
  search(query, options = {}) {
    this._ensureHealthy()
    const raw = String(query ?? '').trim()
    if (raw === '') return this.list(options)
    const { limit, offset } = normalizePageOptions(options)
    const fts = ftsQueryFromText(raw)
    const terms = queryTerms(raw)
    try {
      const total = asNumber(this.db.prepare(
        'SELECT COUNT(*) AS n FROM posts_fts JOIN posts p ON p.id = posts_fts.id WHERE posts_fts MATCH ?',
      ).get(fts).n)
      const rows = this.db.prepare(`
        SELECT p.id,p.title,p.body,p.author,p.created_at,p.updated_at,p.last_edited_by,p.file_hash
        FROM posts_fts JOIN posts p ON p.id = posts_fts.id
        WHERE posts_fts MATCH ?
        ORDER BY bm25(posts_fts, 0.0, 5.0, 1.0) ASC, p.updated_at DESC, p.id ASC
        LIMIT ? OFFSET ?
      `).all(fts, limit, offset)
      return { items: rows.map(row => this._listItemFromBody(row, terms)), total, limit, offset, query: raw }
    } catch (error) {
      if (error instanceof ForumMemoryError) throw error
      if (error && typeof error.message === 'string' && /fts5|syntax|unterminated|no such column/i.test(error.message)) {
        throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'search query is not valid for the English full-text index')
      }
      throw error
    }
  }

  /**
   * First-pass retrieval for `/forum-recall`: OR the question's useful terms
   * with prefix matching, ranked by the same bm25 weights as exact search.
   * This returns candidate IDs only; it does not summarize or judge posts.
   *
   * @param {string} query
   * @param {{ limit?: number }} [options]
   */
  recall(query, options = {}) {
    this._ensureHealthy()
    const raw = String(query ?? '').trim()
    const limit = options.limit ?? RECALL_DEFAULT_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'recall limit must be an integer from 1 to 10')
    }
    const terms = recallTerms(raw)
    if (raw === '' || terms.length === 0) {
      return { items: [], total: 0, limit, offset: 0, query: raw, terms }
    }
    const fts = recallFtsQuery(terms)
    try {
      const total = asNumber(this.db.prepare(
        'SELECT COUNT(*) AS n FROM posts_fts JOIN posts p ON p.id = posts_fts.id WHERE posts_fts MATCH ?',
      ).get(fts).n)
      const rows = this.db.prepare(`
        SELECT p.id,p.title,p.body,p.author,p.created_at,p.updated_at,p.last_edited_by,p.file_hash
        FROM posts_fts JOIN posts p ON p.id = posts_fts.id
        WHERE posts_fts MATCH ?
        ORDER BY bm25(posts_fts, 0.0, 5.0, 1.0) ASC, p.updated_at DESC, p.id ASC
        LIMIT ? OFFSET 0
      `).all(fts, limit)
      return {
        items: rows.map(row => this._listItemFromBody(row, terms)),
        total,
        limit,
        offset: 0,
        query: raw,
        terms,
      }
    } catch (error) {
      if (error instanceof ForumMemoryError) throw error
      if (error && typeof error.message === 'string' && /fts5|syntax|unterminated|no such column/i.test(error.message)) {
        throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'search query is not valid for the English full-text index')
      }
      throw error
    }
  }

  /**
   * @param {string} id
   */
  get(id) {
    this._ensureHealthy()
    if (typeof id !== 'string' || id.length === 0) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'post id must be a non-empty string')
    }
    const active = this.db.prepare(`${ACTIVE_SELECT} WHERE id = ?`).get(id)
    if (active) return { state: 'active', post: { ...postRecordFromActiveRow(active), body: active.body } }
    const archived = this.db.prepare(`${ARCHIVED_SELECT} WHERE id = ?`).get(id)
    if (archived) {
      const file = readPostFile(this._archivePath(id), 'archive')
      return { state: 'archived', post: { ...postRecordFromArchiveRow(archived), body: file.body } }
    }
    throw new ForumMemoryError(ERROR_CODES.NOT_FOUND, `post ${id} was not found`)
  }

  /**
   * @param {{ title: string, body: string, actor: string }} input
   */
  create(input) {
    this._ensureHealthy()
    const title = normalizeTitleInput(input.title)
    const body = normalizeBodyInput(input.body)
    const actor = assertActor(input.actor)
    let id
    do { id = randomUUID() } while (this._hasPost(id))
    const timestamp = this._nextIso()
    const record = { id, title, author: actor, created_at: timestamp, updated_at: timestamp, last_edited_by: actor }
    const bytes = Buffer.from(serializePost(record, body), 'utf8')
    const newHash = hashBytes(bytes)

    this._insertPending({ op: 'create', post_id: id, old_hash: null, new_hash: newHash, actor, started_at: timestamp })
    atomicWrite(this._activePath(id), bytes)
    this._transaction(() => {
      this._insertActive({ record, body, hash: newHash })
      this._clearPending()
    })
    return { ...record, body }
  }

  /**
   * @param {{ id: string, title?: string, body?: string, actor: string }} input
   */
  update(input) {
    this._ensureHealthy()
    if (typeof input.id !== 'string' || input.id.length === 0) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'id must be a non-empty string')
    }
    if (input.title === undefined && input.body === undefined) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'title or body is required')
    }
    const actor = assertActor(input.actor)
    const row = this.db.prepare(`${ACTIVE_SELECT} WHERE id = ?`).get(input.id)
    if (!row) throw new ForumMemoryError(ERROR_CODES.NOT_FOUND, `active post ${input.id} was not found`)
    const current = { ...postRecordFromActiveRow(row), body: row.body }
    const title = input.title === undefined ? current.title : normalizeTitleInput(input.title)
    const body = input.body === undefined ? current.body : normalizeBodyInput(input.body)
    if (title === current.title && body === current.body) return current

    const readBack = readPostFile(this._activePath(input.id), 'active')
    if (readBack.hash !== row.file_hash) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'active file changed without a pending operation')
    }
    const timestamp = this._nextIso(current.updated_at)
    const record = {
      id: current.id,
      title,
      author: current.author,
      created_at: current.created_at,
      updated_at: timestamp,
      last_edited_by: actor,
    }
    const bytes = Buffer.from(serializePost(record, body), 'utf8')
    const newHash = hashBytes(bytes)

    this._insertPending({ op: 'update', post_id: input.id, old_hash: readBack.hash, new_hash: newHash, actor, started_at: timestamp })
    atomicWrite(this._activePath(input.id), bytes)
    this._transaction(() => {
      this.db.prepare(`
        UPDATE posts SET title = ?, body = ?, updated_at = ?, last_edited_by = ?, file_hash = ?
        WHERE id = ?
      `).run(record.title, body, record.updated_at, record.last_edited_by, newHash, record.id)
      this.db.prepare('DELETE FROM posts_fts WHERE id = ?').run(record.id)
      this.db.prepare('INSERT INTO posts_fts (id,title,body) VALUES (?,?,?)').run(record.id, record.title, body)
      this._clearPending()
    })
    return { ...record, body }
  }

  /**
   * @param {{ id: string, actor: string, reason?: string }} input
   */
  archive(input) {
    this._ensureHealthy()
    if (typeof input.id !== 'string' || input.id.length === 0) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'id must be a non-empty string')
    }
    const actor = assertActor(input.actor)
    const reason = normalizeReasonInput(input.reason)
    const row = this.db.prepare(`${ACTIVE_SELECT} WHERE id = ?`).get(input.id)
    if (!row) throw new ForumMemoryError(ERROR_CODES.NOT_FOUND, `active post ${input.id} was not found`)
    if (this.db.prepare('SELECT 1 AS present FROM archived_posts WHERE id = ?').get(input.id)) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `post ${input.id} is already archived`)
    }
    const current = { ...postRecordFromActiveRow(row), body: row.body }
    const readBack = readPostFile(this._activePath(input.id), 'active')
    if (readBack.hash !== row.file_hash) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'active file changed without a pending operation')
    }
    const timestamp = this._nextIso(current.updated_at)
    const record = {
      ...current,
      archived_at: timestamp,
      archived_by: actor,
      ...(reason === undefined ? {} : { archived_reason: reason }),
    }
    const bytes = Buffer.from(serializePost(record, current.body), 'utf8')
    const newHash = hashBytes(bytes)

    this._insertPending({ op: 'archive', post_id: input.id, old_hash: readBack.hash, new_hash: newHash, actor, started_at: timestamp })
    atomicWrite(this._archivePath(input.id), bytes)
    fs.unlinkSync(this._activePath(input.id))
    this._transaction(() => {
      this.db.prepare('DELETE FROM posts_fts WHERE id = ?').run(input.id)
      this.db.prepare('DELETE FROM posts WHERE id = ?').run(input.id)
      this._insertArchived({ record, body: current.body, hash: newHash })
      this._clearPending()
    })
    return { ...postRecordFromArchiveRow({
      id: record.id, title: record.title, author: record.author, created_at: record.created_at,
      updated_at: record.updated_at, last_edited_by: record.last_edited_by,
      archived_at: record.archived_at, archived_by: record.archived_by,
      archived_reason: record.archived_reason ?? null,
    }), body: current.body }
  }

  /**
   * @param {{ id: string, actor: string }} input
   */
  restore(input) {
    this._ensureHealthy()
    if (typeof input.id !== 'string' || input.id.length === 0) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'id must be a non-empty string')
    }
    const actor = assertActor(input.actor)
    const row = this.db.prepare(`${ARCHIVED_SELECT} WHERE id = ?`).get(input.id)
    if (!row) throw new ForumMemoryError(ERROR_CODES.NOT_FOUND, `archived post ${input.id} was not found`)
    if (this.db.prepare('SELECT 1 AS present FROM posts WHERE id = ?').get(input.id)) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, `post ${input.id} is already active`)
    }
    const file = readPostFile(this._archivePath(input.id), 'archive')
    if (file.hash !== row.file_hash) {
      throw new ForumMemoryError(ERROR_CODES.INTEGRITY_ERROR, 'archive file changed without a pending operation')
    }
    const activeRecord = stripArchiveFields(file.record)
    const timestamp = this._nextIso(file.record.updated_at)
    // Restoring is not a content edit: updated_at and last_edited_by stay unchanged.
    // `timestamp` here is only the intent's started_at diagnostic value.
    const activeBytes = Buffer.from(serializePost(activeRecord, file.body), 'utf8')
    const newHash = hashBytes(activeBytes)

    this._insertPending({ op: 'restore', post_id: input.id, old_hash: file.hash, new_hash: newHash, actor, started_at: timestamp })
    atomicWrite(this._activePath(input.id), activeBytes)
    fs.unlinkSync(this._archivePath(input.id))
    this._transaction(() => {
      this.db.prepare('DELETE FROM archived_posts WHERE id = ?').run(input.id)
      this._insertActive({ record: activeRecord, body: file.body, hash: newHash })
      this._clearPending()
    })
    return { ...activeRecord, body: file.body }
  }

  async close() {
    if (this.closed) return
    this.closed = true
    try { this.db.close() } catch { /* ignore */ }
    try { if (typeof this.release === 'function') await this.release() } catch { /* ignore */ }
  }

  /**
   * The explicit read-only sharing permission for this workspace.
   * @returns {{ shared: boolean, updated_at?: string, updated_by?: string }}
   */
  sharingState() {
    this._assertOpen()
    return readSharingState(this.root)
  }

  /**
   * Set whether Agents in other workspaces on this DSH Host may read/search
   * this workspace's active forum posts. The trusted user/Agent request is
   * recorded with the model selection that changed it.
   * @param {boolean} shared
   * @param {string} actor
   */
  setShared(shared, actor) {
    if (this.readOnly) throw new Error('MemoryStore is read-only')
    this._ensureHealthy()
    if (typeof shared !== 'boolean') {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'shared must be a boolean')
    }
    const state = {
      version: 1,
      shared,
      updated_at: this._nextIso(),
      updated_by: assertActor(actor),
    }
    atomicWrite(path.join(this.root, SHARING_FILE), Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf8'))
    return { ...state }
  }
}

/**
 * Controlled rebuild of index.sqlite from active and archived Markdown files.
 * The caller must be able to acquire the workspace writer lock.
 *
 * @param {string} workspacePath
 * @param {{ lock?: { staleMs?: number, updateMs?: number } }} [options]
 */
export async function rebuildWorkspaceIndex(workspacePath, options = {}) {
  const workspace = path.resolve(workspacePath)
  assertWorkspaceDirectory(workspace)
  const root = path.join(workspace, STORAGE_DIRECTORY)
  const postsDir = path.join(root, 'posts')
  const archiveDir = path.join(root, 'archive')
  const dbPath = path.join(root, 'index.sqlite')
  fs.mkdirSync(postsDir, { recursive: true })
  fs.mkdirSync(archiveDir, { recursive: true })
  const release = await acquireWriterLock(root, options.lock)
  let db
  const temporaryPath = path.join(root, `index.sqlite.rebuild-${randomUUID()}`)
  try {
    for (const directory of [postsDir, archiveDir]) {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.tmp')) {
          fs.rmSync(path.join(directory, entry.name), { force: true })
        }
      }
    }
    const scanned = scanTrackedFiles(postsDir, archiveDir)
    db = new DatabaseSync(temporaryPath)
    configureDatabase(db)
    initializeSchema(db)
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const file of scanned.active.values()) {
        const r = file.record
        db.prepare(`INSERT INTO posts (id,title,body,author,created_at,updated_at,last_edited_by,file_hash) VALUES (?,?,?,?,?,?,?,?)`)
          .run(r.id, r.title, file.body, r.author, r.created_at, r.updated_at, r.last_edited_by, file.hash)
        db.prepare('INSERT INTO posts_fts (id,title,body) VALUES (?,?,?)').run(r.id, r.title, file.body)
      }
      for (const file of scanned.archive.values()) {
        const r = file.record
        db.prepare(`INSERT INTO archived_posts (id,title,author,created_at,updated_at,last_edited_by,archived_at,archived_by,archived_reason,file_hash) VALUES (?,?,?,?,?,?,?,?,?,?)`)
          .run(r.id, r.title, r.author, r.created_at, r.updated_at, r.last_edited_by, r.archived_at, r.archived_by, r.archived_reason ?? null, file.hash)
      }
      db.exec('COMMIT')
    } catch (error) {
      try { db.exec('ROLLBACK') } catch { /* ignore */ }
      throw error
    }
    try { db.close() } catch { /* ignore */ }
    db = undefined
    for (const suffix of ['-wal', '-shm']) {
      try { fs.rmSync(dbPath + suffix, { force: true }) } catch { /* ignore */ }
    }
    fs.renameSync(temporaryPath, dbPath)
    for (const suffix of ['-wal', '-shm']) {
      try { fs.rmSync(temporaryPath + suffix, { force: true }) } catch { /* ignore */ }
    }
    return { active: scanned.active.size, archived: scanned.archive.size }
  } finally {
    if (db !== undefined) {
      try { db.close() } catch { /* ignore */ }
    }
    for (const suffix of ['', '-wal', '-shm']) {
      try { fs.rmSync(temporaryPath + suffix, { force: true }) } catch { /* ignore */ }
    }
    try { await release() } catch { /* ignore */ }
  }
}

/**
 * Cleanup only obvious temp files. Used by the rebuild CLI and tests.
 * @param {string} workspacePath
 */
export function removeOrphanTempFiles(workspacePath) {
  const root = path.join(path.resolve(workspacePath), STORAGE_DIRECTORY)
  for (const dir of [path.join(root, 'posts'), path.join(root, 'archive')]) {
    if (!fs.existsSync(dir)) continue
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.tmp')) {
        try { fs.unlinkSync(path.join(dir, name)) } catch { /* ignore */ }
      }
    }
  }
}

export { ACTIVE_FIELDS, ARCHIVE_FIELDS, ARCHIVE_ONLY_FIELDS, PENDING_MAX }
