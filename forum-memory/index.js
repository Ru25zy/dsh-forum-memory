/**
 * forum-memory — DSH Host plugin.
 *
 * Registers the model-facing tools and the authenticated, read-only HTTP API
 * consumed by the browser half. Each workspace has one writer lease and its own
 * Markdown directory + SQLite index under `.dsh/forum-memory/`.
 */
import { createForumTools } from './lib/tools.js'
import { createForumWebHandler, FORUM_API_PREFIX } from './lib/web-api.js'
import { StoreManager } from './lib/store-manager.js'
import { createRecallCommand } from './lib/recall-command.js'
import { hostLocale } from './lib/host-locale.js'

export const name = 'forum-memory'
export const inject = ['tools', 'webServer', 'workspaceRegistry']

export function apply(ctx) {
  const stores = new StoreManager()
  const registry = ctx.workspaceRegistry
  const getStore = workspacePath => stores.get(workspacePath)

  for (const tool of createForumTools({ registry, getStore })) {
    ctx.effect(() => ctx.tools.register(tool), `forum-memory: tool ${tool.name}`)
  }

  const handler = createForumWebHandler({ registry, getStore })
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: FORUM_API_PREFIX,
      auth: 'required',
      handler,
    }),
    `forum-memory: read-only API ${FORUM_API_PREFIX}`,
  )

  // Optional: interactive UIs compose a command registry. The command is the
  // explicit, per-invocation path that injects candidate post IDs; it never
  // runs automatically on ordinary turns.
  ctx.inject(['commands'], commandCtx => {
    commandCtx.commands.register(createRecallCommand({
      registry,
      getStore,
      getLocale: () => hostLocale(ctx),
    }))
  })

  ctx.effect(() => () => stores.closeAll(), 'forum-memory: close workspace stores')
}
