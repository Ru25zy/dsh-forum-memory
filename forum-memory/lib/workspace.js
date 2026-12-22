import path from 'node:path'
import { stat } from 'node:fs/promises'
import { ERROR_CODES, ForumMemoryError } from './errors.js'
import { STORAGE_DIRECTORY, readSharingState } from './store.js'

function comparable(value) {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function isInside(root, candidate) {
  const relative = path.relative(comparable(root), comparable(candidate))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/**
 * Resolve a session to its registered DSH workspace. The membership list is
 * authoritative; cwd-prefix matching is only a fallback for pre-registration
 * sessions. The original workspace path is used, not a temporary worktree.
 *
 * @param {{ list: () => any[] }} registry
 * @param {{ id?: string, header?: { cwd?: string } } | undefined} session
 */
export function workspaceForSession(registry, session) {
  if (!session) {
    throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'this memory tool needs a calling Agent session')
  }
  const workspaces = registry.list()
  if (typeof session.id === 'string') {
    const member = workspaces.find(workspace => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(session.id))
    if (member) return member
  }
  const cwd = session.header?.cwd
  if (typeof cwd === 'string' && cwd.trim() !== '') {
    const candidates = workspaces
      .filter(workspace => typeof workspace.path === 'string' && isInside(workspace.path, cwd))
      .sort((a, b) => b.path.length - a.path.length)
    if (candidates[0]) return candidates[0]
    throw new ForumMemoryError(
      ERROR_CODES.WORKSPACE_UNAVAILABLE,
      'the calling session is not inside a registered DSH workspace',
    )
  }
  throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'the calling session has no usable workspace')
}

/**
 * @param {{ get: (id: string) => any | undefined }} registry
 * @param {string} workspaceId
 */
export function workspaceById(registry, workspaceId) {
  if (typeof workspaceId !== 'string' || workspaceId.length === 0) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'workspaceId is required')
  }
  const workspace = registry.get(workspaceId)
  if (!workspace) throw new ForumMemoryError(ERROR_CODES.WORKSPACE_NOT_FOUND, `workspace ${workspaceId} was not found`)
  return workspace
}

/**
 * Client-safe workspace descriptors. Session ids let the read-only page pick
 * the workspace of the current Session without consulting a filesystem path.
 * `online` and `unavailableReason` distinguish a missing workspace directory
 * from other failures so the page can say why a workspace cannot be opened.
 * @param {{ list: () => any[] }} registry
 */
export async function listWorkspaceDescriptors(registry) {
  const check = async workspace => {
    if (typeof workspace.status === 'function') {
      try {
        const status = await workspace.status()
        if (status === 'ok') return { online: true, unavailableReason: null }
        return { online: false, unavailableReason: typeof status === 'string' ? status : 'unavailable' }
      } catch {
        return { online: false, unavailableReason: 'stat-failed' }
      }
    }
    try {
      const info = await stat(workspace.path)
      if (info.isDirectory()) return { online: true, unavailableReason: null }
      return { online: false, unavailableReason: 'not-a-directory' }
    } catch (error) {
      return { online: false, unavailableReason: error?.code === 'ENOENT' ? 'missing-dir' : 'stat-failed' }
    }
  }
  return Promise.all(registry.list().map(async workspace => ({
    id: workspace.id,
    title: workspace.title,
    path: workspace.path,
    sessionIds: Array.isArray(workspace.sessionIds) ? [...workspace.sessionIds] : [],
    shared: readSharingState(path.join(workspace.path, STORAGE_DIRECTORY)).shared,
    ...(await check(workspace)),
  })))
}
