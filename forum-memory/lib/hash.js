import { createHash } from 'node:crypto'

/**
 * Hash the exact bytes of a complete Markdown file.
 * The prefix names the digest so stored values are self-describing.
 * @param {Buffer | Uint8Array | string} bytes
 * @returns {string}
 */
export function hashBytes(bytes) {
  const input = typeof bytes === 'string' ? Buffer.from(bytes, 'utf8') : Buffer.from(bytes)
  return 'sha256:' + createHash('sha256').update(input).digest('hex')
}
