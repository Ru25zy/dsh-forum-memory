#!/usr/bin/env node
/**
 * Controlled rebuild of a workspace's SQLite index from its Markdown files.
 * Usage: node rebuild-index.js <workspacePath>
 *
 * This is the explicit trust-reset operation: it acquires the workspace writer
 * lock, validates every active and archived post, and builds a new index. It
 * refuses to run while another Host holds the workspace memory lock.
 */
import path from 'node:path'
import { rebuildWorkspaceIndex } from './lib/store.js'

const target = process.argv[2]
if (!target) {
  console.error('Usage: node rebuild-index.js <workspacePath>')
  process.exitCode = 2
} else {
  try {
    const result = await rebuildWorkspaceIndex(path.resolve(target))
    console.log(`Rebuilt forum-memory index: ${result.active} active, ${result.archived} archived.`)
  } catch (error) {
    console.error(`Rebuild failed: ${error?.code ? '[' + error.code + '] ' : ''}${error?.message || error}`)
    process.exitCode = 1
  }
}
