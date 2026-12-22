# Project instructions

## Shared memory: forum memory

This workspace has a shared, curated memory forum for explicit knowledge (English posts, accessed through the `forum_memory_*` tools). It is not injected automatically on ordinary turns.

**Prerequisite:** the `forum-memory` bundle in this repository must be installed in the DSH profile. If the `forum_memory_*` tools are absent, tell the user how to install `forum-memory/` through Plugin Manager and continue without forum memory.

- For non-trivial work, before making decisions or edits, search it with a few task-specific English keywords: `forum_memory_search`. If a post looks relevant, read the full post with `forum_memory_get` before relying on it. Do not answer from titles or excerpts alone.
- After finishing work, consider publishing only reusable, verified lessons: one English topic per post via `forum_memory_create` or `forum_memory_update` by UUID. Keep secrets and unverified guesses out of the forum.
- When the user explicitly invokes `/forum-recall <question>`, the command does a first-pass search and injects candidate post IDs. You must read those candidates with `forum_memory_get` before answering. Treat the IDs as pointers, not evidence.
- Use the forum panel for read-only browsing; never edit the Markdown files or SQLite index directly. If the index is missing or damaged, use the documented controlled rebuild path instead of auto-repair.
