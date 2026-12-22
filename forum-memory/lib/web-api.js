import { ERROR_CODES, ForumMemoryError, errorJson } from './errors.js'
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './store.js'
import { listWorkspaceDescriptors, workspaceById } from './workspace.js'

export const FORUM_API_PREFIX = '/api/forum-memory'

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', String(body.length))
  res.end(body)
}

function statusFor(error) {
  if (!(error instanceof ForumMemoryError)) return 500
  switch (error.code) {
    case ERROR_CODES.INVALID_INPUT:
    case ERROR_CODES.WORKSPACE_UNAVAILABLE:
    case ERROR_CODES.WORKSPACE_PATH_INVALID:
      return 400
    case ERROR_CODES.WORKSPACE_NOT_FOUND:
    case ERROR_CODES.NOT_FOUND:
      return 404
    case ERROR_CODES.WORKSPACE_NOT_SHARED:
      return 403
    case ERROR_CODES.WORKSPACE_BUSY:
    case ERROR_CODES.WORKSPACE_OFFLINE:
    case ERROR_CODES.INTEGRITY_ERROR:
    case ERROR_CODES.INDEX_MISSING:
    case ERROR_CODES.INDEX_INVALID:
      return 409
    case ERROR_CODES.MODEL_UNAVAILABLE:
      return 503
    default:
      return 500
  }
}

function parseInteger(value, fallback, name, min, max) {
  if (value === null) return fallback
  if (!/^-?\d+$/.test(value)) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, `${name} must be an integer`)
  }
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, `${name} must be between ${min} and ${max}`)
  }
  return number
}

function pageFromUrl(url) {
  const limit = parseInteger(url.searchParams.get('limit'), DEFAULT_PAGE_SIZE, 'limit', 1, MAX_PAGE_SIZE)
  const offset = parseInteger(url.searchParams.get('offset'), 0, 'offset', 0, Number.MAX_SAFE_INTEGER)
  return { limit, offset }
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) {
      throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'request body is too large')
    }
    chunks.push(chunk)
  }
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'request body must be valid JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'request body must be a JSON object')
  }
  return parsed
}

/**
 * Build the HTTP handler for the forum-memory panel. Reads are GET; the sole
 * write endpoint is an owner-only POST that toggles read-only sharing for
 * the selected workspace. Post content remains Agent-tool-only.
 *
 * @param {{ registry: { list: () => any[], get: (id: string) => any | undefined }, getStore: (workspacePath: string) => Promise<any> }} deps
 */
export function createForumWebHandler({ registry, getStore }) {
  async function storeFor(url) {
    const workspaceId = url.searchParams.get('workspaceId')
    if (!workspaceId) throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'workspaceId is required')
    const workspace = workspaceById(registry, workspaceId)
    return getStore(workspace.path)
  }

  return async function handleForumRequest(req, res, peer) {
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'owner access required' } })
      return
    }

    let url
    try {
      url = new URL(String(req.url), 'http://localhost')
    } catch {
      sendJson(res, 400, { error: { code: ERROR_CODES.INVALID_INPUT, message: 'invalid request URL' } })
      return
    }
    if (!url.pathname.startsWith(FORUM_API_PREFIX)) {
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'unknown forum-memory endpoint' } })
      return
    }
    const action = url.pathname.slice(FORUM_API_PREFIX.length).replace(/^\/+|\/+$/g, '')

    try {
      if (action === 'sharing') {
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST')
          sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'only POST is supported for sharing' } })
          return
        }
        const body = await readJsonBody(req)
        if (typeof body.workspaceId !== 'string' || body.workspaceId.length === 0) {
          throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'workspaceId is required')
        }
        if (typeof body.shared !== 'boolean') {
          throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'shared must be a boolean')
        }
        const workspace = workspaceById(registry, body.workspaceId)
        const store = await getStore(workspace.path)
        const state = store.setShared(body.shared, 'dsh-ui/owner')
        sendJson(res, 200, {
          workspaceId: workspace.id,
          workspaceTitle: workspace.title,
          shared: state.shared,
          updatedAt: state.updated_at,
          updatedBy: state.updated_by,
        })
        return
      }
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'only GET is supported' } })
        return
      }
      if (action === 'workspaces') {
        sendJson(res, 200, { workspaces: await listWorkspaceDescriptors(registry) })
        return
      }
      if (action === 'posts') {
        const store = await storeFor(url)
        sendJson(res, 200, store.list(pageFromUrl(url)))
        return
      }
      if (action === 'search') {
        const store = await storeFor(url)
        const query = url.searchParams.get('query') ?? ''
        if (query.length > 300) {
          throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'query must be at most 300 characters')
        }
        sendJson(res, 200, store.search(query, pageFromUrl(url)))
        return
      }
      if (action === 'archived') {
        const store = await storeFor(url)
        sendJson(res, 200, store.listArchived(pageFromUrl(url)))
        return
      }
      if (action === 'post') {
        const store = await storeFor(url)
        const id = url.searchParams.get('id')
        if (!id) throw new ForumMemoryError(ERROR_CODES.INVALID_INPUT, 'id is required')
        sendJson(res, 200, store.get(id))
        return
      }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'unknown forum-memory endpoint' } })
    } catch (error) {
      sendJson(res, statusFor(error), { error: errorJson(error) })
    }
  }
}
