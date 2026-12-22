/**
 * Human-triggered `/forum-recall <question>` command.
 *
 * A slash command runs outside model history. This handler performs a
 * lightweight active-post recall, then steers one model-visible user message
 * containing the original question and a few candidate post IDs. The Agent
 * must call forum_memory_get and read the relevant bodies before answering.
 * Nothing is injected automatically; only an explicit invocation does this.
 */
import { randomUUID } from 'node:crypto'
import { workspaceForSession } from './workspace.js'

const MAX_QUESTION_CHARS = 4000

function userMessage(text) {
  // Same shape as @deepseek-ai/dsh-llm createUserMessage: a fresh branded
  // (string) MessageId, user-role blocks, and a user source, kept immutable.
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([{ type: 'text', text }]),
    source: Object.freeze({ kind: 'user' }),
  })
}

function errorSummary(error) {
  const code = error && typeof error.code === 'string' ? '[' + error.code + '] ' : ''
  const message = error && typeof error.message === 'string' ? error.message : String(error)
  return code + message
}

/**
 * Build the model-visible text. Only IDs and titles are injected; bodies are
 * left for the Agent's own forum_memory_get calls.
 *
 * @param {string} question
 * @param {{ title: string }} workspace
 * @param {{ items: Array<{ id: string, title: string }>, total: number, terms?: string[] }} recall
 * @returns {string}
 */
export function buildRecallTurn(question, workspace, recall) {
  const lines = [
    'Forum-memory recall was requested with `/forum-recall`.',
    '',
    'User question:',
    question,
    '',
  ]
  if (recall.items.length > 0) {
    lines.push(`Candidate posts (top ${recall.items.length} of ${recall.total} matches) from active forum memory in workspace "${workspace.title}". These are pointers only:`)
    for (const item of recall.items) lines.push(`- ${item.id} — ${item.title}`)
    lines.push('')
    lines.push('Before answering, call `forum_memory_get` for every candidate you intend to rely on and read its full body. Titles are not evidence. If none is relevant, ignore it and say that no relevant memory was found. Do not claim to have read a post you did not retrieve.')
  } else {
    lines.push(`No active forum-memory candidates matched in workspace "${workspace.title}" (the index is English-only).`)
    if (!recall.terms || recall.terms.length === 0) {
      lines.push('The question contained no usable English search terms. Translate its key terms and call `forum_memory_search` yourself if the forum may hold something useful.')
    }
    lines.push('Do not invent forum knowledge. Continue with the user question normally.')
  }
  lines.push('')
  lines.push('Then answer the user question above.')
  return lines.join('\n')
}

/**
 * @param {{ registry: { list: () => any[] }, getStore: (workspacePath: string) => Promise<any> }} deps
 */
export function createRecallCommand({ registry, getStore }) {
  return {
    name: 'forum-recall',
    description: 'Search forum memory with your question and inject a few candidate post IDs for the Agent to read',
    input: { hint: '<question or English keywords>' },
    handler: async ({ agent, rawInput }) => {
      const question = String(rawInput ?? '').trim()
      if (question === '') {
        return { kind: 'error', text: 'Usage: /forum-recall <question or English keywords>' }
      }
      if (question.length > MAX_QUESTION_CHARS) {
        return { kind: 'error', text: `The question is too long for /forum-recall (maximum ${MAX_QUESTION_CHARS} characters).` }
      }

      let workspace
      let recall
      try {
        workspace = workspaceForSession(registry, agent.session)
        const store = await getStore(workspace.path)
        recall = store.recall(question, { limit: 5 })
      } catch (error) {
        return { kind: 'error', text: 'Forum memory recall failed: ' + errorSummary(error) }
      }

      const text = buildRecallTurn(question, workspace, recall)
      try {
        agent.steer(userMessage(text))
      } catch (error) {
        return { kind: 'error', text: 'The recall message could not be injected: ' + errorSummary(error) }
      }

      if (recall.items.length > 0) {
        return {
          kind: 'success',
          text: `已注入 ${recall.items.length} 篇候选帖子 ID（共命中 ${recall.total} 篇）。Agent 将先用 forum_memory_get 阅读相关帖子，再回答你的问题。`,
        }
      }
      return {
        kind: 'success',
        text: '没有检索到候选帖子；已把问题注入上下文，并提示 Agent 可用英文关键词再搜。',
      }
    },
  }
}
