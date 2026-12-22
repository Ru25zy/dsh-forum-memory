/**
 * Lightweight first-pass retrieval for the opt-in `/forum-recall` command.
 *
 * The index is English unicode61 text, so question words become prefix FTS
 * terms with a small stop-word filter and conservative plural/verb variants.
 * The command only suggests candidate IDs; the Agent still has to read them
 * with forum_memory_get and decide whether they answer the question.
 */

export const RECALL_DEFAULT_LIMIT = 5
export const RECALL_TERM_LIMIT = 16

const STOP_WORDS = new Set(`
a about above after again against all also am an and any are as at be because
been before being below between both but by can could did do does doing down
during each few for from further had has have having he her here hers him his
how i if in into is it its itself just me might more most my no nor not of off
on once only or other our ours out over own same she should so some such than
that the their theirs them then there these they this those through to too
under until up very was we were what when where which while who whom why will
with would you your yours please tell us let lets re ve ll didn doesn don isn
aren wasn weren haven hasn hadn won wouldn couldn shouldn mustn
`.trim().split(/\s+/))

function termVariants(term) {
  const variants = new Set([term])
  const add = value => { if (value.length >= 2) variants.add(value) }
  if (term.length > 3 && term.endsWith('s')) {
    add(term.slice(0, -1))
    if (term.endsWith('ies')) add(term.slice(0, -3) + 'y')
    if (term.endsWith('es')) add(term.slice(0, -2))
  }
  if (term.length > 5 && term.endsWith('ing')) {
    const base = term.slice(0, -3)
    add(base)
    add(base + 'e')
  }
  if (term.length > 4 && term.endsWith('ed')) {
    const base = term.slice(0, -2)
    add(base)
    add(base + 'e')
  }
  return variants
}

/**
 * Extract useful English terms from a natural-language question.
 * Non-English text yields no terms; the command tells the Agent it may
 * translate the question and use forum_memory_search itself.
 * @param {string} question
 * @returns {string[]}
 */
export function recallTerms(question) {
  const terms = []
  const seen = new Set()
  for (const token of String(question).toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (token.length < 2 || STOP_WORDS.has(token) || seen.has(token)) continue
    seen.add(token)
    terms.push(token)
    if (terms.length >= RECALL_TERM_LIMIT) break
  }
  return terms
}

/**
 * Build a forgiving FTS5 OR query from question terms. Each variant is a
 * quoted prefix so "workspaces" can reach "workspace" and "registered" can
 * reach "register". Confirmed only in this package's unicode61 schema.
 * @param {string[]} terms
 * @returns {string}
 */
export function recallFtsQuery(terms) {
  const variants = new Set()
  for (const term of terms) {
    for (const variant of termVariants(term)) variants.add(variant)
  }
  return [...variants]
    .map(variant => '"' + variant.replace(/"/g, '""') + '"*')
    .join(' OR ')
}
