import path from 'node:path'
import { MemoryStore } from './store.js'
import { ERROR_CODES, ForumMemoryError } from './errors.js'

function keyFor(workspacePath) {
  const resolved = path.resolve(workspacePath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Owns one open MemoryStore per workspace for this Host. Opening is memoized
 * so concurrent tool/UI calls share the same writer lease and database handle.
 */
export class StoreManager {
  /**
   * @param {{ now?: () => Date | number, lock?: { staleMs?: number, updateMs?: number } }} [options]
   */
  constructor(options = {}) {
    this.options = options
    this.stores = new Map()
    this.opening = new Map()
    this.closed = false
  }

  async get(workspacePath) {
    if (this.closed) throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'the memory store manager is closed')
    const key = keyFor(workspacePath)
    const existing = this.stores.get(key)
    if (existing) return existing
    let promise = this.opening.get(key)
    if (!promise) {
      promise = MemoryStore.open(workspacePath, this.options)
        .then(store => {
          if (this.closed) {
            void store.close()
            throw new ForumMemoryError(ERROR_CODES.WORKSPACE_UNAVAILABLE, 'the memory store manager is closed')
          }
          this.stores.set(key, store)
          return store
        })
        .finally(() => {
          if (this.opening.get(key) === promise) this.opening.delete(key)
        })
      this.opening.set(key, promise)
    }
    return promise
  }

  async closeAll() {
    if (this.closed) return
    this.closed = true
    await Promise.allSettled([...this.opening.values()])
    const stores = [...this.stores.values()]
    this.stores.clear()
    await Promise.allSettled(stores.map(store => store.close()))
  }
}
