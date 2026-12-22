/**
 * Cross-workspace, read-only access to explicitly shared forum stores.
 *
 * Sharing is a one-bit per-workspace permission (`sharing.json`). It never
 * grants write access. Readers use MemoryStore.openReadOnly, so they do not
 * take another workspace's writer lease or run recovery on its index.
 */
import path from 'node:path'
import { MemoryStore, STORAGE_DIRECTORY, readSharingState } from './store.js'
import { ERROR_CODES, ForumMemoryError } from './errors.js'

function permissionFor(workspace) {
  return readSharingState(path.join(workspace.path, STORAGE_DIRECTORY)).shared === true
}

/**
 * Explicitly shared workspaces other than the caller's own workspace.
 * Sorted by title then id for deterministic merged ordering.
 */
export function sharedWorkspacesFor(registry, currentWorkspace) {
  return registry.list()
    .filter(workspace => workspace.id !== currentWorkspace.id && permissionFor(workspace))
    .sort((a, b) => String(a.title).localeCompare(String(b.title), 'en') || String(a.id).localeCompare(String(b.id)))
}

/**
 * Reject a cross-workspace read unless the source explicitly enabled sharing.
 * Returns the source workspace; the current workspace is always readable.
 */
export function assertReadableWorkspace(registry, currentWorkspace, workspaceId) {
  if (!workspaceId || workspaceId === currentWorkspace.id) return currentWorkspace
  const workspace = registry.get(workspaceId)
  if (!workspace) {
    throw new ForumMemoryError(ERROR_CODES.WORKSPACE_NOT_FOUND, `workspace ${workspaceId} was not found`)
  }
  if (!permissionFor(workspace)) {
    throw new ForumMemoryError(
      ERROR_CODES.WORKSPACE_NOT_SHARED,
      `workspace ${workspaceId} has not enabled read-only sharing`,
    )
  }
  return workspace
}

function pageOptions(limit, offset) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'limit must be an integer from 1 to 50')
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'offset must be a non-negative integer')
  }
  return { limit, offset }
}

function collect(store, query, needed) {
  let items = []
  let total = 0
  while (items.length < needed) {
    const page = store.search(query, { limit: Math.min(50, needed - items.length), offset: items.length })
    total = page.total
    items = items.concat(page.items)
    if (page.items.length === 0 || items.length >= total) break
  }
  return { items, total }
}

/**
 * Search the current workspace plus every explicitly shared workspace.
 * Results are merged round-robin by per-store rank for keyword searches, and
 * by updated_at desc for an empty query. Shared workspace read failures are
 * reported in `warnings` instead of making the caller's own results unusable.
 *
 * @param {{
 *   registry: { list: () => any[] },
 *   currentWorkspace: any,
 *   currentStore: any,
 *   query: string,
 *   limit: number,
 *   offset: number,
 * }} input
 */
export async function searchAcrossShared({ registry, currentWorkspace, currentStore, query, limit, offset }) {
  const raw = String(query ?? '').trim()
  const page = pageOptions(limit, offset)
  const needed = page.offset + page.limit
  const groups = []
  const warnings = []

  const currentItems = collect(currentStore, raw, needed)
  groups.push({
    workspaceId: currentWorkspace.id,
    workspaceTitle: currentWorkspace.title,
    items: currentItems.items,
    total: currentItems.total,
  })

  for (const workspace of sharedWorkspacesFor(registry, currentWorkspace)) {
    let reader
    try {
      reader = await MemoryStore.openReadOnly(workspace.path)
      const found = collect(reader, raw, needed)
      groups.push({
        workspaceId: workspace.id,
        workspaceTitle: workspace.title,
        items: found.items,
        total: found.total,
      })
    } catch (error) {
      warnings.push({
        workspaceId: workspace.id,
        workspaceTitle: workspace.title,
        code: error?.code || 'ERROR',
        message: error instanceof Error ? error.message : String(error),
      })
    } finally {
      if (reader) await reader.close()
    }
  }

  let items = []
  if (raw === '') {
    items = groups.flatMap(group => group.items.map(item => ({
      ...item,
      workspaceId: group.workspaceId,
      workspaceTitle: group.workspaceTitle,
    }))).sort((a, b) =>
      String(b.updated_at).localeCompare(String(a.updated_at)) ||
      String(a.id).localeCompare(String(b.id)) ||
      String(a.workspaceId).localeCompare(String(b.workspaceId)))
  } else {
    const longest = groups.reduce((max, group) => Math.max(max, group.items.length), 0)
    for (let rank = 0; rank < longest && items.length < needed; rank++) {
      for (const group of groups) {
        const item = group.items[rank]
        if (item) items.push({ ...item, workspaceId: group.workspaceId, workspaceTitle: group.workspaceTitle })
      }
    }
  }

  const total = groups.reduce((sum, group) => sum + group.total, 0)
  return {
    items: items.slice(page.offset, page.offset + page.limit),
    total,
    limit: page.limit,
    offset: page.offset,
    ...(raw === '' ? {} : { query: raw }),
    scope: 'shared',
    sources: groups.map(group => ({
      workspaceId: group.workspaceId,
      workspaceTitle: group.workspaceTitle,
      total: group.total,
    })),
    ...(warnings.length === 0 ? {} : { warnings }),
  }
}

/**
 * Open one explicitly shared workspace read-only and close it after use.
 * @template T
 * @param {{ path: string }} workspace
 * @param {(store: MemoryStore) => T | Promise<T>} callback
 * @returns {Promise<T>}
 */
export async function withSharedReader(workspace, callback) {
  const reader = await MemoryStore.openReadOnly(workspace.path)
  try {
    return await callback(reader)
  } finally {
    await reader.close()
  }
}

/**
 * Find the explicitly shared source workspace that owns a post id. Used to
 * turn a write attempt from another workspace into a clear read-only error.
 * Unavailable shared workspaces are skipped; the normal NOT_FOUND remains.
 */
export async function sharedOwnerForPost(registry, currentWorkspace, id) {
  for (const workspace of sharedWorkspacesFor(registry, currentWorkspace)) {
    let reader
    try {
      reader = await MemoryStore.openReadOnly(workspace.path)
      const result = reader.get(id)
      return { workspace, state: result.state }
    } catch {
      // Not found, offline, or unreadable: continue looking at other shared sources.
    } finally {
      if (reader) await reader.close()
    }
  }
  return null
}
