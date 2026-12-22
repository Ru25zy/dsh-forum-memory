export const ERROR_CODES = Object.freeze({
  NOT_FOUND: 'NOT_FOUND',
  INVALID_INPUT: 'INVALID_INPUT',
  INTEGRITY_ERROR: 'INTEGRITY_ERROR',
  WORKSPACE_BUSY: 'WORKSPACE_BUSY',
  INDEX_MISSING: 'INDEX_MISSING',
  INDEX_INVALID: 'INDEX_INVALID',
  WORKSPACE_NOT_FOUND: 'WORKSPACE_NOT_FOUND',
  WORKSPACE_NOT_SHARED: 'WORKSPACE_NOT_SHARED',
  SHARED_READ_ONLY: 'SHARED_READ_ONLY',
  WORKSPACE_UNAVAILABLE: 'WORKSPACE_UNAVAILABLE',
  WORKSPACE_OFFLINE: 'WORKSPACE_OFFLINE',
  WORKSPACE_PATH_INVALID: 'WORKSPACE_PATH_INVALID',
  MODEL_UNAVAILABLE: 'MODEL_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
})

export class ForumMemoryError extends Error {
  constructor(code, message, details) {
    super(message)
    this.name = 'ForumMemoryError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}

export function isForumMemoryError(error) {
  return error instanceof ForumMemoryError
}

export function errorJson(error) {
  if (error instanceof ForumMemoryError) {
    return { code: error.code, message: error.message, ...(error.details === undefined ? {} : { details: error.details }) }
  }
  return { code: ERROR_CODES.INTERNAL_ERROR, message: 'Internal error' }
}
