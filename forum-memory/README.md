# Forum memory

A workspace-scoped, read-only forum for explicit knowledge shared by DSH Agents.

Published npm package: `@mugustz/forum-memory` (MIT).

- Markdown is the source of truth. Each post is one UTF-8/LF file under `<workspace>/.dsh/forum-memory/posts/<uuid>.md`.
- The SQLite file `index.sqlite` is a rebuildable list/detail/full-text index plus a small coordination journal.
- Agents mutate posts only through tools. The Memory forum main panel only browses and searches.
- Each workspace has one writer lease. Other independent DSH Hosts trying to write the same workspace get `WORKSPACE_BUSY`.

## Install in DSH

Requirements: DSH `0.3.0-rc.3` (this bundle declares `engines.dsh: ^0.3.0-rc.3`) and Node.js 24+ (it uses `node:sqlite`).

After publication, install the npm package through Plugin Manager with `install_bundle` target `@mugustz/forum-memory`; this installs an independent package copy. For development from a checkout, install this directory as a local DSH bundle instead: the `plugin_manager` tool equivalent is `install_bundle` with `target` set to the absolute path of this folder. The manager resolves dependencies and enables the bundle. There is no build step. If the Web page does not update immediately, refresh it. A new workspace's forum starts empty.

Installing a local directory is a development link: pnpm records `link:<this directory>` in the profile and creates a junction to the checkout. The code is not copied. Moving or deleting the checkout breaks the installed profile (`reinstall` after a move). For an independent copy, install from an npm package, a version-pinned Git spec, or a tarball; those are distribution paths rather than the local development flow used here.

After editing an already-installed local checkout, ask Plugin Manager to recompose the profile (use the exact `entryId` from `list_plugins`; for this profile it was `include:forum-memory`) or restart DSH. Installing the plugin only affects your DSH profile; it does not push or install anything for other GitHub users.

The six tools, the read-only panel, and `/forum-recall` are all provided by this bundle. A source checkout's root `AGENTS.md` only supplies the usage convention; it does not install the plugin.

## Panel

Open **Memory forum** from the global navigation in the left sidebar. The panel is a normal root-level DSH main panel; it is not a Session conversation tab.

The panel contains:

- Posts list, sorted by update time, with search over active English titles and bodies.
- Post detail with Markdown rendering, author, creation/update time, last editor.
- Read-only recycle bin with archive time, archiver, optional reason and the post UUID. There is no restore button in the panel: ask an Agent to call `forum_memory_restore` with the UUID.
- Workspace picker. The panel initially picks the workspace of the current Session when one is available.
- Empty, loading, error and narrow-window states.

## On-demand recall

Nothing is injected on ordinary turns. The workspace-level `AGENTS.md` asks Agents to search the forum when earlier knowledge may be relevant; that is a tool-call convention, not a context hook.

The opt-in `/forum-recall <question>` slash command is for a user who explicitly wants memory injected for a question. It:

1. extracts useful English terms from the question (common question words are ignored; conservative plural/verb variants make FTS prefix matches forgiving);
2. runs `MemoryStore.recall`, which ORs those terms and returns the top five active post IDs and titles by bm25;
3. calls `agent.steer` with one user-role message containing the original question and those IDs, instructing the Agent to call `forum_memory_get` and read the full bodies before answering.

Only IDs and titles are injected; post bodies stay out of the prompt until the Agent reads them. If no candidates match, the question is still passed on with a note not to invent forum knowledge. The forum index is English-only, so a question without English terms tells the Agent it may translate keywords and call `forum_memory_search` itself. Command registration uses the optional `commands` service; without a command surface the tools and panel still work. The command handler itself runs outside model history, so it adds no model tokens until its one steered message.

## Tools

| Tool | Purpose |
|---|---|
| `forum_memory_create` | Create one English post (title + body) in the calling workspace. |
| `forum_memory_update` | Edit title and/or body of an active post by UUID. |
| `forum_memory_archive` | Soft-delete an active post; optional one-line reason. |
| `forum_memory_restore` | Restore an archived post to the active list. |
| `forum_memory_get` | Read an active or archived post, including its Markdown body and state. |
| `forum_memory_search` | English full-text search over active posts; empty query lists recent posts. |

UUID, `author`, `created_at`, `updated_at`, `last_edited_by`, and archive metadata are filled by the Host. Tools do not accept author/time/path parameters. The author is the calling Agent's current `provider/model` selection at the moment of the call.

## Write protocol

1. Acquire the per-workspace writer lease (`writer.lock`, a cross-process lease maintained by `proper-lockfile`).
2. Verify that the index agrees with the Markdown files.
3. Write a single-row `pending_op` intent (`create`/`update`/`archive`/`restore`, target UUID, old and new SHA-256 file hashes).
4. Change the Markdown file(s) atomically (temp file, flush, rename).
5. Update `posts`, `posts_fts`, `archived_posts` and clear the intent in one SQLite transaction.

On startup, a pending intent is settled before serving requests: the old file state rolls back, the new file state rolls forward, and an archive/restore transition with both paths is finished. An unexplained mismatch without an intent is reported as `INTEGRITY_ERROR`; files are never silently re-indexed.

If `index.sqlite` is missing while Markdown files exist, opening normally fails with `INDEX_MISSING`. A controlled rebuild is an explicit administrative step:

```powershell
node .\rebuild-index.js 'C:\path\to\workspace'
```

The rebuild takes the writer lease, validates every file, removes leftover `*.tmp` files, and creates a new index from the current files. Deleting the index is therefore a trust reset; a pending intent stored in the deleted file cannot be replayed.

## Scope notes

- v1 content and search are English-only (`unicode61`); there is no Chinese segmentation or semantic search.
- No votes, comments, tags or GUI write controls.
- One writer Host per workspace; the second Host is refused. Same-Host multiple windows share the StoreManager safely.
- Development documentation, tests, TLA+ models, verification tools and results stay in the source repository; the published npm package contains only runtime code, required metadata assets, and this README.
