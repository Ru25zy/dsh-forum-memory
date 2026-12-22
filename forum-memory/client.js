window.__ModuleLoader__.load({
  id: '@mugustz/forum-memory',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, useCallback } = React

    const NS = 'forum.memory'
    const API_BASE = '/api/forum-memory'
    const PAGE_SIZE = 10
    const PANEL_ID = 'forum-memory'

    const MESSAGES = {
      en: {
        title: 'Memory forum',
        readonly: 'Read-only',
        eyebrow: 'Shared knowledge',
        subtitle: 'Explicit knowledge shared by Agents. Each workspace stores its own posts; shared workspaces can be referenced read-only.',
        workspace: 'Workspace',
        'tabs.posts': 'Posts',
        'tabs.archive': 'Recycle bin',
        'search.placeholder': 'Search English titles and bodies…',
        'search.button': 'Search',
        'search.results': '{count} results for “{query}”',
        'search.clear': 'Clear search',
        'sort.recent': 'Recently updated',
        'sort.relevance': 'Relevant first',
        'sort.archived': 'Newest archived',
        'count.active': '{count} posts',
        'count.archived': '{count} archived posts',
        'load.moreCount': 'Load more ({remaining} left)',
        'all.shown': 'All {count} results shown',
        loading: 'Loading…',
        'loading.more': 'Loading more…',
        retry: 'Retry',
        back: 'Back',
        'empty.posts': 'No posts in this workspace yet',
        'empty.posts.body': 'Agents can create the first post with forum_memory_create.',
        'empty.search': 'No posts matched your search',
        'empty.search.body': 'Try shorter English keywords, or clear the search.',
        'empty.archive': 'The recycle bin is empty',
        'empty.archive.body': 'Archived posts are kept here and are excluded from normal search.',
        'empty.workspaces': 'No DSH workspaces yet',
        'empty.workspaces.body': 'Open a workspace in DSH first, then come back to the memory forum.',
        'empty.workspaces.action': 'Reload',
        'created': 'Created {time}',
        'updated': 'Updated {time}',
        'editedBy': 'Last edited by {actor}',
        'archivedAt': 'Archived {time}',
        'archivedBy': 'Archived by {actor}',
        'archivedReason': 'Reason: {reason}',
        'archivedBadge': 'Archived',
        'uuidLabel': 'UUID',
        'restore.hint': 'To restore this post, ask an Agent to call forum_memory_restore with this UUID:',
        'openPost': 'Open post: {title}',
        'footer.note': 'Read-only · content written by Agent tools',
        'load.failed': 'Could not load the memory forum',
        'error.generic': 'Something went wrong while loading memory.',
        'error.NETWORK': 'Cannot reach the DSH Host that serves the memory index.',
        'error.WORKSPACE_BUSY': 'This workspace memory is open for writing in another DSH Host.',
        'error.WORKSPACE_NOT_FOUND': 'This workspace is no longer registered in DSH.',
        'error.WORKSPACE_UNAVAILABLE': 'This workspace is not available for the memory forum.',
        'error.WORKSPACE_OFFLINE': 'This workspace is offline: its registered directory is missing or inaccessible. Reconnect or mount it, then retry.',
        'error.WORKSPACE_PATH_INVALID': 'This workspace path is not a directory.',
        'error.INDEX_MISSING': 'The memory index is missing. A controlled rebuild is required.',
        'error.INDEX_INVALID': 'The memory index is incompatible or damaged. A controlled rebuild is required.',
        'error.INTEGRITY_ERROR': 'The memory files and index disagree. The store refused to apply the change.',
        'error.INVALID_INPUT': 'The request was invalid.',
        'error.NOT_FOUND': 'The post was not found.',
        'error.MODEL_UNAVAILABLE': 'The calling Agent has no current model selection.',
        'workspace.offline': ' (offline)',
        'workspace.shared': ' (shared)',
        'sharing.label': 'Allow other workspaces to search and read this forum (read-only)',
      },
      zh: {
        title: '记忆论坛',
        readonly: '只读',
        eyebrow: '共享知识',
        subtitle: 'Agent 共享的显式知识。各工作区独立存储；已显式共享的工作区可被只读引用。',
        workspace: '工作区',
        'tabs.posts': '帖子',
        'tabs.archive': '回收站',
        'search.placeholder': '搜索英文标题或正文…',
        'search.button': '搜索',
        'search.results': '找到 {count} 篇匹配 “{query}” 的帖子',
        'search.clear': '清除搜索',
        'sort.recent': '按最近更新排序',
        'sort.relevance': '按相关度排序',
        'sort.archived': '按归档时间排序',
        'count.active': '共 {count} 篇帖子',
        'count.archived': '共 {count} 篇已归档帖子',
        'load.moreCount': '加载更多（还有 {remaining} 篇）',
        'all.shown': '已显示全部 {count} 项',
        loading: '加载中…',
        'loading.more': '正在加载…',
        retry: '重试',
        back: '返回',
        'empty.posts': '这个工作区还没有帖子',
        'empty.posts.body': 'Agent 可以使用 forum_memory_create 创建第一篇帖子。',
        'empty.search': '没有找到匹配的帖子',
        'empty.search.body': '试试更短的英文关键词，或清除搜索。',
        'empty.archive': '回收站是空的',
        'empty.archive.body': '归档帖子会保存在这里，不参与普通搜索。',
        'empty.workspaces': '还没有 DSH 工作区',
        'empty.workspaces.body': '先在 DSH 中打开或创建一个工作区，再回到记忆论坛。',
        'empty.workspaces.action': '重新加载',
        'created': '创建于 {time}',
        'updated': '更新于 {time}',
        'editedBy': '最后编辑者 {actor}',
        'archivedAt': '归档于 {time}',
        'archivedBy': '归档者 {actor}',
        'archivedReason': '原因：{reason}',
        'archivedBadge': '已归档',
        'uuidLabel': 'UUID',
        'restore.hint': '如需恢复，请让 Agent 使用这个 UUID 调用 forum_memory_restore：',
        'openPost': '打开帖子：{title}',
        'footer.note': '只读 · 内容由 Agent 工具写入',
        'load.failed': '无法加载记忆论坛',
        'error.generic': '加载记忆时发生错误。',
        'error.NETWORK': '无法连接提供记忆索引的 DSH Host。',
        'error.WORKSPACE_BUSY': '这个工作区的记忆正在另一个 DSH Host 中写入。',
        'error.WORKSPACE_NOT_FOUND': '这个工作区已不在 DSH 中注册。',
        'error.WORKSPACE_UNAVAILABLE': '这个工作区目前无法使用记忆论坛。',
        'error.WORKSPACE_OFFLINE': '这个工作区不在线：注册的目录不存在或无法访问。请重新连接或挂载工作区后重试。',
        'error.WORKSPACE_PATH_INVALID': '这个工作区的路径不是目录。',
        'error.INDEX_MISSING': '记忆索引缺失，需要执行受控重建。',
        'error.INDEX_INVALID': '记忆索引不兼容或已损坏，需要执行受控重建。',
        'error.INTEGRITY_ERROR': '记忆文件和索引不一致，存储拒绝了这次改动。',
        'error.INVALID_INPUT': '请求参数无效。',
        'error.NOT_FOUND': '没有找到这篇帖子。',
        'error.MODEL_UNAVAILABLE': '当前 Agent 没有可用的模型选择。',
        'workspace.offline': '（不在线）',
        'workspace.shared': '（已共享）',
        'sharing.label': '允许其他工作区搜索并只读引用本工作区论坛',
      },
    }

    const CSS = `
.fm-page { height:100%; overflow-y:auto; box-sizing:border-box; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); }
.fm-page * { box-sizing:border-box; }
.fm-shell { max-width:980px; margin:0 auto; padding:calc(var(--dsh-frame-top-clearance, 0px) + 28px) clamp(20px, 4vw, 44px) 56px; }
.fm-header { display:flex; justify-content:space-between; align-items:flex-start; gap:24px; margin-bottom:18px; }
.fm-head-main { min-width:0; }
.fm-eyebrow { margin-bottom:7px; color:var(--dsw-alias-label-secondary); font-size:11px; font-weight:600; line-height:1.4; letter-spacing:.12em; text-transform:uppercase; }
.fm-title-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.fm-title { margin:0; color:var(--dsw-alias-label-primary); font-size:26px; font-weight:650; line-height:1.25; letter-spacing:-.025em; }
.fm-badge { display:inline-flex; align-items:center; padding:2px 8px; border:1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); border-radius:999px; background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color:var(--dsw-alias-brand-primary); font-size:11px; font-weight:600; line-height:1.5; white-space:nowrap; }
.fm-badge-archived { border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 15%, transparent); color:var(--dsw-alias-label-primary); }
.fm-subtitle { margin:9px 0 0; color:var(--dsw-alias-label-secondary); font-size:14px; line-height:1.55; }
.fm-sharing-row { display:flex; align-items:flex-start; justify-content:space-between; flex-wrap:wrap; gap:6px 12px; margin:0 0 14px; padding:10px 12px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); font-size:13px; line-height:1.5; }
.fm-sharing-label { display:flex; align-items:flex-start; gap:8px; min-width:0; color:var(--dsw-alias-label-primary); cursor:pointer; }
.fm-sharing-label input { flex:0 0 auto; margin:3px 0 0; accent-color:var(--dsw-alias-brand-primary); }
.fm-sharing-label input:disabled { cursor:default; }
.fm-sharing-text { overflow-wrap:anywhere; }
.fm-sharing-error { flex-basis:100%; color:var(--dsw-alias-state-error-primary); font-size:12.5px; overflow-wrap:anywhere; }
.fm-workspace-picker { flex:0 0 auto; display:flex; flex-direction:column; align-items:flex-end; gap:6px; margin-top:8px; max-width:100%; }
.fm-picker-label { color:var(--dsw-alias-label-secondary); font-size:11px; font-weight:600; letter-spacing:.04em; }
.fm-select-wrap { position:relative; display:inline-flex; align-items:center; max-width:100%; }
.fm-select { appearance:none; -webkit-appearance:none; min-width:160px; max-width:100%; height:38px; padding:0 34px 0 12px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; font-weight:600; cursor:pointer; outline:none; }
.fm-select:focus-visible { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.fm-select:disabled { opacity:.6; cursor:default; }
.fm-select-chevron { position:absolute; right:11px; top:50%; margin-top:-7px; color:var(--dsw-alias-label-secondary); pointer-events:none; display:flex; }
.fm-tabs-row { display:flex; align-items:center; justify-content:space-between; gap:16px; margin-bottom:14px; }
.fm-tabs { display:inline-flex; gap:2px; padding:3px; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-2); }
.fm-tab { border:0; border-radius:7px; padding:6px 14px; background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:13px; font-weight:600; cursor:pointer; }
.fm-tab:hover { color:var(--dsw-alias-label-primary); }
.fm-tab[aria-pressed="true"] { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); box-shadow:0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent); }
.fm-tab:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.fm-search { display:flex; gap:10px; margin-bottom:10px; }
.fm-search-field { position:relative; flex:1; min-width:0; display:flex; align-items:center; }
.fm-search-icon { position:absolute; left:13px; color:var(--dsw-alias-label-secondary); pointer-events:none; display:flex; }
.fm-search-input { width:100%; height:42px; padding:0 12px 0 38px; border:1px solid var(--dsw-alias-border-l1); border-radius:11px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; font-size:14px; outline:none; min-width:0; }
.fm-search-input::placeholder { color:var(--dsw-alias-label-secondary); opacity:1; }
.fm-search-input:focus { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.fm-button { height:42px; padding:0 20px; border:1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 34%, transparent); border-radius:11px; background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color:var(--dsw-alias-brand-primary); font:inherit; font-size:14px; font-weight:600; cursor:pointer; white-space:nowrap; }
.fm-button:hover { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.fm-button:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.fm-button:disabled { opacity:.55; cursor:default; }
.fm-summary { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 12px; min-height:24px; margin:12px 2px 10px; color:var(--dsw-alias-label-secondary); font-size:13px; }
.fm-summary-main { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; }
.fm-summary strong { color:var(--dsw-alias-label-primary); font-weight:650; }
.fm-sort { margin-left:auto; color:var(--dsw-alias-label-secondary); font-size:12px; }
.fm-link { border:0; padding:0; background:none; color:var(--dsw-alias-brand-primary); font:inherit; font-size:13px; font-weight:600; cursor:pointer; }
.fm-link:hover { text-decoration:underline; }
.fm-link:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.fm-list { overflow:hidden; border:1px solid var(--dsw-alias-border-l1); border-radius:14px; background:var(--dsw-alias-bg-layer-1); }
.fm-row { position:relative; display:flex; align-items:flex-start; gap:14px; width:100%; padding:18px 20px 17px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1); background:transparent; text-align:left; color:inherit; font:inherit; cursor:pointer; outline:none; }
.fm-row:last-child { border-bottom:0; }
.fm-row:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.fm-row:has(.fm-row-open:focus-visible) { box-shadow:inset 0 0 0 2px var(--dsw-alias-brand-primary); }
.fm-row-main { flex:1; min-width:0; overflow-wrap:anywhere; }
.fm-row-title { margin:0 0 6px; color:var(--dsw-alias-label-primary); font-size:17px; font-weight:650; line-height:1.4; letter-spacing:-.01em; overflow-wrap:anywhere; }
.fm-row:hover .fm-row-title { color:var(--dsw-alias-brand-primary); }
.fm-row-open { display:inline; margin:0; padding:0; border:0; border-radius:4px; background:none; color:inherit; font:inherit; font-weight:inherit; line-height:inherit; letter-spacing:inherit; text-align:left; cursor:pointer; }
.fm-row-open::after { content:''; position:absolute; inset:0; }
.fm-row-open:focus-visible { outline:none; }
.fm-excerpt { margin:0 0 12px; color:var(--dsw-alias-label-secondary); font-size:13.5px; line-height:1.65; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.fm-meta { display:flex; flex-wrap:wrap; align-items:center; gap:6px 7px; color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:1.4; overflow-wrap:anywhere; }
.fm-row-uuid { position:relative; z-index:1; display:block; margin-top:8px; padding:2px 0; color:var(--dsw-alias-label-secondary); font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:11.5px; line-height:1.5; overflow-wrap:anywhere; user-select:text; cursor:text; }
.fm-avatar { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:20px; height:20px; border:1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent); border-radius:6px; background:color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); color:var(--dsw-alias-brand-primary); font-size:10.5px; font-weight:700; line-height:1; }
.fm-author { color:var(--dsw-alias-label-primary); font-weight:600; }
.fm-dot { color:var(--dsw-alias-state-idle-primary); }
.fm-arrow { display:flex; flex:0 0 auto; margin-top:5px; color:var(--dsw-alias-label-secondary); transition:transform .15s ease, color .15s ease; }
.fm-row:hover .fm-arrow { color:var(--dsw-alias-brand-primary); transform:translateX(2px); }
.fm-list-footer { display:flex; justify-content:center; padding:16px 0 0; }
.fm-secondary-button { padding:8px 16px; border:1px solid var(--dsw-alias-border-l2); border-radius:10px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; font-weight:600; cursor:pointer; }
.fm-secondary-button:hover { background:var(--dsw-alias-bg-layer-2); }
.fm-secondary-button:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.fm-secondary-button:disabled { opacity:.55; cursor:default; }
.fm-end { color:var(--dsw-alias-label-secondary); font-size:12px; }
.fm-state-card { padding:56px 24px 52px; border:1px solid var(--dsw-alias-border-l1); border-radius:14px; background:var(--dsw-alias-bg-layer-1); text-align:center; }
.fm-state-icon { display:flex; justify-content:center; margin:0 auto 14px; color:var(--dsw-alias-label-secondary); }
.fm-state-title { margin:0 0 8px; color:var(--dsw-alias-label-primary); font-size:18px; font-weight:650; letter-spacing:-.01em; }
.fm-state-text { max-width:480px; margin:0 auto; color:var(--dsw-alias-label-secondary); font-size:14px; line-height:1.7; }
.fm-state-text code { padding:1px 5px; border:1px solid var(--dsw-alias-border-l1); border-radius:5px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12.5px; }
.fm-state-actions { display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-top:14px; }
.fm-back-row { display:flex; align-items:center; justify-content:space-between; gap:16px; margin-bottom:25px; }
.fm-back-row .fm-workspace-picker { margin-top:0; }
.fm-back { display:inline-flex; align-items:center; gap:6px; padding:4px 2px; border:0; border-radius:6px; background:none; color:var(--dsw-alias-label-secondary); font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; }
.fm-back:hover { color:var(--dsw-alias-brand-primary); }
.fm-back:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:3px; }
.fm-detail-title { max-width:900px; margin:0 0 16px; color:var(--dsw-alias-label-primary); font-size:28px; font-weight:700; line-height:1.3; letter-spacing:-.025em; overflow-wrap:anywhere; }
.fm-detail-title:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:4px; border-radius:4px; }
.fm-detail-title-row { display:flex; align-items:flex-start; flex-wrap:wrap; gap:8px 12px; }
.fm-detail-title-row .fm-badge { margin-top:7px; }
.fm-detail-meta { display:flex; align-items:flex-start; gap:10px; padding-bottom:18px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.fm-avatar-lg { width:28px; height:28px; border-radius:8px; font-size:12.5px; }
.fm-meta-stack { display:flex; flex-direction:column; gap:4px; min-width:0; }
.fm-meta-author { color:var(--dsw-alias-label-primary); font-size:13.5px; font-weight:650; }
.fm-meta-line { display:flex; flex-wrap:wrap; gap:2px 8px; color:var(--dsw-alias-label-secondary); font-size:12.5px; overflow-wrap:anywhere; }
.fm-meta-editor { color:var(--dsw-alias-label-primary); font-weight:600; }
.fm-archive-note { margin-top:16px; padding:12px 14px; border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 24%, transparent); border-radius:10px; background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 9%, var(--dsw-alias-bg-layer-1)); color:var(--dsw-alias-label-secondary); font-size:12.5px; line-height:1.65; overflow-wrap:anywhere; }
.fm-archive-note code { color:var(--dsw-alias-label-primary); font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; overflow-wrap:anywhere; }
.fm-article { padding:24px 2px 4px; color:var(--dsw-alias-label-primary); font-size:15.5px; line-height:1.8; overflow-wrap:anywhere; }
.fm-article h2 { margin:24px 0 9px; color:var(--dsw-alias-label-primary); font-size:20px; font-weight:650; line-height:1.4; letter-spacing:-.015em; }
.fm-article h2:first-child { margin-top:0; }
.fm-article h3 { margin:20px 0 8px; color:var(--dsw-alias-label-primary); font-size:17px; font-weight:650; line-height:1.45; }
.fm-article p { margin:0 0 14px; }
.fm-article ul, .fm-article ol { margin:0 0 14px; padding-left:24px; }
.fm-article li { margin:4px 0; padding-left:2px; }
.fm-article li::marker { color:var(--dsw-alias-state-idle-primary); }
.fm-article code { padding:1px 5px; border:1px solid var(--dsw-alias-border-l1); border-radius:5px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:.88em; }
.fm-article pre { margin:16px 0 20px; padding:14px 16px; overflow-x:auto; border:1px solid var(--dsw-alias-border-l1); border-radius:10px; background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); font-size:13px; line-height:1.62; }
.fm-article pre code { padding:0; border:0; border-radius:0; background:transparent; color:inherit; font-size:inherit; white-space:pre; }
.fm-article a { color:var(--dsw-alias-brand-primary); text-decoration:underline; text-underline-offset:2px; }
.fm-article strong { color:var(--dsw-alias-label-primary); font-weight:650; }
.fm-article blockquote { margin:16px 0; padding:10px 16px; border-left:3px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); border-radius:0 8px 8px 0; background:color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.fm-article hr { margin:24px 0; border:0; border-top:1px solid var(--dsw-alias-border-l1); }
.fm-detail-footer { margin-top:26px; padding-top:16px; border-top:1px solid var(--dsw-alias-border-l1); }
.fm-footer { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; margin-top:30px; padding-top:14px; border-top:1px solid var(--dsw-alias-border-l1); color:var(--dsw-alias-label-secondary); font-size:12px; }
.mark, .fm-mark { padding:0 1px; border-radius:3px; background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 28%, transparent); color:inherit; }
@media (max-width:700px) {
  .fm-shell { padding-top:calc(var(--dsh-frame-top-clearance, 0px) + 20px); }
  .fm-header { flex-direction:column; gap:14px; }
  .fm-workspace-picker { align-items:flex-start; margin-top:0; }
  .fm-title { font-size:23px; }
  .fm-search { flex-direction:column; }
  .fm-button { width:100%; }
  .fm-row { gap:8px; padding:16px 15px; }
  .fm-row-title { font-size:16px; }
  .fm-detail-title { font-size:25px; }
  .fm-article { font-size:15px; }
  .fm-back-row { align-items:flex-start; gap:10px; flex-wrap:wrap; }
}
`

    function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
    }

    function escapeRegExp(value) {
      return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }

    function inlineMarkdown(text) {
      const segments = String(text).split(/(`[^`]*`)/g)
      return segments.map(segment => {
        if (segment.length >= 2 && segment.charAt(0) === '`' && segment.charAt(segment.length - 1) === '`') {
          return '<code>' + escapeHtml(segment.slice(1, -1)) + '</code>'
        }
        let out = escapeHtml(segment)
        out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
        return out
      }).join('')
    }

    function isBlockStart(line) {
      return /^\s*(#{1,4}\s|[-*]\s|\d+\.\s|>|```)/.test(line) || /^---+$/.test(line.trim())
    }

    function renderMarkdown(source) {
      const lines = String(source).replace(/\r\n?/g, '\n').split('\n')
      let html = ''
      let i = 0
      while (i < lines.length) {
        const line = lines[i]
        if (!line.trim()) { i++; continue }
        if (line.trimStart().indexOf('```') === 0) {
          const lang = line.trim().slice(3).trim()
          i++
          let code = ''
          while (i < lines.length && lines[i].trimStart().indexOf('```') !== 0) {
            code += lines[i] + '\n'
            i++
          }
          if (i < lines.length) i++
          html += '<pre><code' + (lang ? ' class="language-' + escapeHtml(lang) + '"' : '') + '>' +
            escapeHtml(code.replace(/\n$/, '')) + '</code></pre>'
          continue
        }
        const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line)
        if (heading) {
          const level = Math.min(6, Math.max(2, heading[1].length))
          html += '<h' + level + '>' + inlineMarkdown(heading[2]) + '</h' + level + '>'
          i++
          continue
        }
        if (/^\s*[-*]\s+/.test(line)) {
          let items = ''
          while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
            items += '<li>' + inlineMarkdown(lines[i].replace(/^\s*[-*]\s+/, '')) + '</li>'
            i++
          }
          html += '<ul>' + items + '</ul>'
          continue
        }
        if (/^\s*\d+\.\s+/.test(line)) {
          let items = ''
          while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
            items += '<li>' + inlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, '')) + '</li>'
            i++
          }
          html += '<ol>' + items + '</ol>'
          continue
        }
        if (/^\s*>\s?/.test(line)) {
          let quote = ''
          while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
            quote += lines[i].replace(/^\s*>\s?/, '') + ' '
            i++
          }
          html += '<blockquote>' + inlineMarkdown(quote.trim()) + '</blockquote>'
          continue
        }
        if (/^---+$/.test(line.trim())) {
          html += '<hr>'
          i++
          continue
        }
        const paragraphStart = i
        let paragraph = ''
        while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
          paragraph += (paragraph ? ' ' : '') + lines[i].trim()
          i++
        }
        if (i === paragraphStart) {
          html += '<p>' + inlineMarkdown(line.trim()) + '</p>'
          i++
          continue
        }
        html += '<p>' + inlineMarkdown(paragraph) + '</p>'
      }
      return html
    }

    function Highlighted({ text, query }) {
      const terms = String(query || '').trim().split(/\s+/).filter(Boolean)
      if (terms.length === 0) return text
      const pattern = new RegExp('(' + terms.map(escapeRegExp).join('|') + ')', 'gi')
      const parts = String(text).split(pattern)
      return h(React.Fragment, null, parts.map((part, index) => index % 2 === 1
        ? h('mark', { key: index, className: 'fm-mark' }, part)
        : part))
    }

    function authorInitial(author) {
      const provider = String(author || '').split('/')[0] || '?'
      return provider.trim().charAt(0).toUpperCase() || '?'
    }

    function formatTime(iso) {
      if (!iso) return ''
      const value = new Date(iso)
      if (Number.isNaN(value.getTime())) return String(iso)
      try {
        const language = typeof document !== 'undefined' && document.documentElement && document.documentElement.lang
          ? document.documentElement.lang
          : undefined
        return new Intl.DateTimeFormat(language, {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(value)
      } catch {
        return String(iso)
      }
    }

    function IconSearch() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': true },
        h('circle', { cx: 11, cy: 11, r: 7 }),
        h('path', { d: 'm20 20-3.5-3.5' }))
    }

    function IconChevronDown() {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'm6 9 6 6 6-6' }))
    }

    function IconArrow({ right }) {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: right ? 'm9 18 6-6-6-6' : 'M19 12H5' }),
        right ? null : h('path', { d: 'm12 19-7-7 7-7' }))
    }

    function StateIcon({ kind }) {
      if (kind === 'search') {
        return h('svg', { width: 46, height: 46, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': true },
          h('circle', { cx: 10.5, cy: 10.5, r: 6.5 }),
          h('path', { d: 'm16 16 4.5 4.5' }),
          h('path', { d: 'M8 10.5h5' }))
      }
      return h('svg', { width: 46, height: 46, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M20 11.2a7 7 0 0 1-7 7H5l-1.5 1.8V11.2a7 7 0 0 1 7-7h1.5a7 7 0 0 1 8 7Z' }),
        h('path', { d: 'M8.5 9.5h7M8.5 13h4.5' }))
    }

    function ForumPanelIcon({ size = 18 } = {}) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M20.5 11.6a7.5 7.5 0 0 1-7.5 7.5H5.2L3.5 21v-9.4a7.5 7.5 0 0 1 7.5-7.5h2a7.5 7.5 0 0 1 7.5 7.5Z' }),
        h('path', { d: 'M8.5 10h7M8.5 13.5h4.5' }))
    }

    function createClientApi() {
      return async function api(action, params, options) {
        const method = options?.method || 'GET'
        const search = new URLSearchParams()
        if (params && method === 'GET') {
          for (const [key, value] of Object.entries(params)) {
            if (value !== undefined && value !== null) search.set(key, String(value))
          }
        }
        const query = search.toString()
        const url = API_BASE + '/' + action + (query ? '?' + query : '')
        const headers = { accept: 'application/json' }
        if (method !== 'GET') headers['content-type'] = 'application/json'
        let response
        try {
          response = await fetch(url, {
            method,
            credentials: 'same-origin',
            headers,
            cache: 'no-store',
            signal: options?.signal,
            ...(method === 'GET' ? {} : { body: JSON.stringify(options?.body ?? null) }),
          })
        } catch (error) {
          if (error?.name === 'AbortError') throw error
          const failed = new Error('Network request to forum-memory failed')
          failed.code = 'NETWORK'
          throw failed
        }
        let payload = null
        try {
          payload = await response.json()
        } catch {
          const failed = new Error('The forum-memory API returned a non-JSON response')
          failed.code = 'NETWORK'
          throw failed
        }
        if (!response.ok) {
          const error = new Error(payload?.error?.message || response.statusText || 'Request failed')
          error.code = payload?.error?.code || 'HTTP_' + response.status
          error.status = response.status
          throw error
        }
        return payload
      }
    }

    function ForumMemoryPage(props) {
      const { t, api, getCurrentSessionId } = props
      const [boot, setBoot] = useState({ status: 'loading', workspaces: [], error: null })
      const [bootReload, setBootReload] = useState(0)
      const [workspaceId, setWorkspaceId] = useState(null)
      const [view, setView] = useState('list')
      const [section, setSection] = useState('active')
      const [query, setQuery] = useState('')
      const [draft, setDraft] = useState('')
      const [limit, setLimit] = useState(PAGE_SIZE)
      const [list, setList] = useState({ status: 'idle', items: [], total: 0, ctxKey: '' })
      const [listReload, setListReload] = useState(0)
      const [detailId, setDetailId] = useState(null)
      const [detail, setDetail] = useState({ status: 'idle' })
      const [detailReload, setDetailReload] = useState(0)
      const [sharingBusy, setSharingBusy] = useState(false)
      const [sharingError, setSharingError] = useState(null)
      const pageRef = useRef(null)
      const savedScroll = useRef(0)
      const restoreScrollPending = useRef(false)
      const lastOpenedIdRef = useRef(null)
      const detailTitleRef = useRef(null)

      const chooseDefaultWorkspace = useCallback(workspaces => {
        let current = null
        try { current = getCurrentSessionId() } catch { /* ignore */ }
        if (current) {
          const found = workspaces.find(workspace => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(current))
          if (found) return found.id
        }
        return workspaces.length > 0 ? workspaces[0].id : null
      }, [getCurrentSessionId])

      useEffect(() => {
        let alive = true
        setBoot(previous => ({ ...previous, status: 'loading', error: null }))
        api('workspaces').then(payload => {
          if (!alive) return
          const workspaces = Array.isArray(payload.workspaces) ? payload.workspaces : []
          setBoot({ status: 'ready', workspaces, error: null })
          setWorkspaceId(previous => (previous && workspaces.some(workspace => workspace.id === previous))
            ? previous
            : chooseDefaultWorkspace(workspaces))
        }).catch(error => {
          if (!alive) return
          setBoot({ status: 'error', workspaces: [], error })
        })
        return () => { alive = false }
      }, [bootReload, api, chooseDefaultWorkspace])

      useEffect(() => {
        if (!workspaceId) return
        const controller = new AbortController()
        const ctxKey = workspaceId + '|' + section + '|' + query
        setList(previous => previous.ctxKey === ctxKey
          ? { ...previous, status: 'loading' }
          : { status: 'loading', items: [], total: 0, ctxKey })
        const firstPage = limit === PAGE_SIZE
        const params = { workspaceId, limit: PAGE_SIZE, offset: firstPage ? 0 : limit - PAGE_SIZE }
        let action = 'posts'
        if (section === 'archived') {
          action = 'archived'
        } else if (query) {
          action = 'search'
          params.query = query
        }
        api(action, params, { signal: controller.signal }).then(payload => {
          if (controller.signal.aborted) return
          setList(previous => {
            const base = firstPage ? [] : (previous.ctxKey === ctxKey ? previous.items : [])
            return { status: 'ready', items: base.concat(payload.items || []), total: payload.total || 0, ctxKey }
          })
        }).catch(error => {
          if (controller.signal.aborted || error?.name === 'AbortError') return
          setList(previous => previous.ctxKey === ctxKey
            ? { ...previous, status: 'error', error }
            : { status: 'error', items: [], total: 0, ctxKey, error })
        })
        return () => controller.abort()
      }, [workspaceId, section, query, limit, listReload, api])

      useEffect(() => {
        if (view !== 'detail' || !detailId || !workspaceId) return
        const controller = new AbortController()
        setDetail({ status: 'loading', id: detailId })
        api('post', { workspaceId, id: detailId }, { signal: controller.signal }).then(payload => {
          if (controller.signal.aborted) return
          setDetail({ status: 'ready', id: detailId, state: payload.state, post: payload.post })
        }).catch(error => {
          if (controller.signal.aborted || error?.name === 'AbortError') return
          setDetail({ status: 'error', id: detailId, error })
        })
        return () => controller.abort()
      }, [view, detailId, workspaceId, detailReload, api])

      useEffect(() => {
        if (view !== 'list' || !restoreScrollPending.current) return
        restoreScrollPending.current = false
        const handle = window.requestAnimationFrame(() => {
          if (!pageRef.current) return
          pageRef.current.scrollTop = savedScroll.current
          const openId = lastOpenedIdRef.current
          if (!openId) return
          const escaped = String(openId).replace(/["\\]/g, '\\$&')
          const target = pageRef.current.querySelector('[data-post-id="' + escaped + '"] .fm-row-open')
          if (target) target.focus({ preventScroll: true })
        })
        return () => window.cancelAnimationFrame(handle)
      }, [view])

      useEffect(() => {
        if (view !== 'detail' || detail.status !== 'ready') return
        if (detailTitleRef.current) detailTitleRef.current.focus({ preventScroll: true })
      }, [view, detail.status, detailId])

      const scrollTop = () => {
        if (pageRef.current) pageRef.current.scrollTop = 0
      }

      const switchSection = next => {
        if (next === section) return
        setSection(next)
        setQuery('')
        setDraft('')
        setLimit(PAGE_SIZE)
        setView('list')
        setDetailId(null)
        savedScroll.current = 0
        restoreScrollPending.current = false
        scrollTop()
      }

      const changeWorkspace = next => {
        if (next === workspaceId) return
        setWorkspaceId(next)
        setSharingError(null)
        setSection('active')
        setQuery('')
        setDraft('')
        setLimit(PAGE_SIZE)
        setView('list')
        setDetailId(null)
        savedScroll.current = 0
        restoreScrollPending.current = false
        scrollTop()
      }

      const changeSharing = async shared => {
        if (!workspaceId) return
        const targetWorkspaceId = workspaceId
        setSharingBusy(true)
        setSharingError(null)
        try {
          const payload = await api('sharing', null, {
            method: 'POST',
            body: { workspaceId: targetWorkspaceId, shared },
          })
          setBoot(previous => ({
            ...previous,
            workspaces: previous.workspaces.map(workspace =>
              workspace.id === targetWorkspaceId
                ? { ...workspace, shared: payload.shared }
                : workspace),
          }))
        } catch (error) {
          setSharingError(error)
        } finally {
          setSharingBusy(false)
        }
      }

      const submitSearch = event => {
        if (event) event.preventDefault()
        setSection('active')
        setQuery(draft.trim())
        setLimit(PAGE_SIZE)
        setView('list')
        setDetailId(null)
        savedScroll.current = 0
        restoreScrollPending.current = false
        scrollTop()
      }

      const clearSearch = () => {
        setDraft('')
        setQuery('')
        setLimit(PAGE_SIZE)
        scrollTop()
      }

      const openPost = id => {
        if (pageRef.current) savedScroll.current = pageRef.current.scrollTop
        restoreScrollPending.current = false
        lastOpenedIdRef.current = id
        setDetailId(id)
        setDetail({ status: 'loading', id })
        setView('detail')
        scrollTop()
      }

      const goBack = () => {
        restoreScrollPending.current = true
        setView('list')
      }

      const loadMore = () => setLimit(previous => previous + PAGE_SIZE)
      const retryList = () => {
        setListReload(value => value + 1)
        setBootReload(value => value + 1)
      }

      const workspace = workspaceId ? boot.workspaces.find(item => item.id === workspaceId) : undefined
      const workspacePicker = h('label', { className: 'fm-workspace-picker' },
        h('span', { className: 'fm-picker-label' }, t('workspace')),
        h('span', { className: 'fm-select-wrap' },
          h('select', {
            className: 'fm-select',
            value: workspaceId || '',
            disabled: boot.workspaces.length === 0,
            'aria-label': t('workspace'),
            onChange: event => changeWorkspace(event.target.value),
          }, boot.workspaces.map(item => h('option', { key: item.id, value: item.id },
            item.title + (item.online === false ? t('workspace.offline') : item.shared === true ? t('workspace.shared') : '')))),
          h('span', { className: 'fm-select-chevron' }, h(IconChevronDown))))

      const errorMessage = error => {
        const code = error?.code
        const raw = typeof error?.message === 'string' ? error.message : ''
        // Older Host builds used WORKSPACE_UNAVAILABLE for a missing directory.
        if (code === 'WORKSPACE_UNAVAILABLE' && /directory does not exist/i.test(raw)) return t('error.WORKSPACE_OFFLINE')
        if (code === 'WORKSPACE_UNAVAILABLE' && /not a directory/i.test(raw)) return t('error.WORKSPACE_PATH_INVALID')
        if (code) {
          const key = 'error.' + code
          const translated = t(key)
          if (translated && translated !== key) return translated
        }
        return error?.message || t('error.generic')
      }

      const errorCard = (error, retry) => h('section', { className: 'fm-state-card', role: 'alert' },
        h('div', { className: 'fm-state-icon' }, h(StateIcon, { kind: 'search' })),
        h('h2', { className: 'fm-state-title' }, t('load.failed')),
        h('p', { className: 'fm-state-text' }, errorMessage(error)),
        h('div', { className: 'fm-state-actions' },
          h('button', { type: 'button', className: 'fm-secondary-button', onClick: retry }, t('retry'))))

      const emptyCard = (title, body, kind = 'forum', extra = null) => h('section', { className: 'fm-state-card' },
        h('div', { className: 'fm-state-icon' }, h(StateIcon, { kind })),
        h('h2', { className: 'fm-state-title' }, title),
        h('p', { className: 'fm-state-text' }, body),
        extra)

      const loadingCard = () => h('div', { className: 'fm-state-card', role: 'status', 'aria-live': 'polite' },
        h('p', { className: 'fm-state-text' }, t('loading')))

      const footer = h('footer', { className: 'fm-footer' }, t('footer.note'))

      const loadingShell = content => h('div', { className: 'fm-page', ref: pageRef },
        h('style', null, CSS),
        h('div', { className: 'fm-shell' }, content))

      if (boot.status === 'loading' && boot.workspaces.length === 0) {
        return loadingShell(loadingCard())
      }
      if (boot.status === 'error') {
        return loadingShell(errorCard(boot.error, () => setBootReload(value => value + 1)))
      }
      if (boot.workspaces.length === 0) {
        return loadingShell(h(React.Fragment, null,
          h('header', { className: 'fm-header' },
            h('div', { className: 'fm-head-main' },
              h('div', { className: 'fm-eyebrow' }, t('eyebrow')),
              h('div', { className: 'fm-title-row' }, h('h1', { className: 'fm-title' }, t('title')), h('span', { className: 'fm-badge' }, t('readonly'))),
              h('p', { className: 'fm-subtitle' }, t('subtitle'))),
            workspacePicker),
          emptyCard(t('empty.workspaces'), t('empty.workspaces.body'), 'forum',
            h('div', { className: 'fm-state-actions' },
              h('button', { type: 'button', className: 'fm-secondary-button', onClick: () => setBootReload(value => value + 1) }, t('empty.workspaces.action')))),
          footer))
      }
      if (!workspaceId) {
        return loadingShell(loadingCard())
      }

      if (view === 'detail') {
        let content
        if (detail.status === 'error') {
          content = errorCard(detail.error, () => setDetailReload(value => value + 1))
        } else if (detail.status !== 'ready' || detail.id !== detailId) {
          content = loadingCard()
        } else {
          const post = detail.post
          const archived = detail.state === 'archived'
          const metaLine = h(React.Fragment, null,
            h('span', null, t('created', { time: formatTime(post.created_at) })),
            h('span', { className: 'fm-dot', 'aria-hidden': true }, '·'),
            h('span', null, t('updated', { time: formatTime(post.updated_at) })),
            h('span', { className: 'fm-dot', 'aria-hidden': true }, '·'),
            h('span', null, t('editedBy', { actor: post.last_edited_by })))
          content = h(React.Fragment, null,
            h('article', null,
              h('div', { className: 'fm-detail-title-row' },
                archived ? h('span', { className: 'fm-badge fm-badge-archived' }, t('archivedBadge')) : null,
                h('h1', { className: 'fm-detail-title', ref: detailTitleRef, tabIndex: -1 }, post.title)),
              h('div', { className: 'fm-detail-meta' },
                h('span', { className: 'fm-avatar fm-avatar-lg', 'aria-hidden': true }, authorInitial(post.author)),
                h('div', { className: 'fm-meta-stack' },
                  h('div', { className: 'fm-meta-author' }, post.author),
                  h('div', { className: 'fm-meta-line' }, metaLine))),
              archived ? h('div', { className: 'fm-archive-note' },
                h('div', null, t('archivedAt', { time: formatTime(post.archived_at) }) + ' · ' + t('archivedBy', { actor: post.archived_by })),
                post.archived_reason ? h('div', null, t('archivedReason', { reason: post.archived_reason })) : null,
                h('div', { className: 'fm-meta-line' }, h('span', null, t('restore.hint')), ' ', h('code', null, post.id))) : null,
              h('div', { className: 'fm-article', dangerouslySetInnerHTML: { __html: renderMarkdown(post.body) } })),
            h('div', { className: 'fm-detail-footer' },
              h('button', { type: 'button', className: 'fm-back', onClick: goBack },
                h(IconArrow, { right: false }), h('span', null, t('back')))))
        }
        return loadingShell(h(React.Fragment, null,
          h('div', { className: 'fm-back-row' },
            h('button', { type: 'button', className: 'fm-back', onClick: goBack },
              h(IconArrow, { right: false }), h('span', null, t('back'))),
            workspacePicker),
          content,
          footer))
      }

      const activeCountText = section === 'archived'
        ? t('count.archived', { count: list.total })
        : query
          ? t('search.results', { count: list.total, query })
          : t('count.active', { count: list.total })
      const sortText = section === 'archived' ? t('sort.archived') : query ? t('sort.relevance') : t('sort.recent')

      let listContent
      if (list.status === 'error') {
        listContent = errorCard(list.error, retryList)
      } else if (list.items.length === 0) {
        if (list.status !== 'ready') {
          listContent = loadingCard()
        } else if (section === 'archived') {
          listContent = emptyCard(t('empty.archive'), t('empty.archive.body'), 'forum')
        } else if (query) {
          listContent = emptyCard(t('empty.search'), t('empty.search.body'), 'search',
            h('div', { className: 'fm-state-actions' },
              h('button', { type: 'button', className: 'fm-link', onClick: clearSearch }, t('search.clear'))))
        } else {
          listContent = emptyCard(t('empty.posts'), t('empty.posts.body'), 'forum')
        }
      } else {
        const rows = list.items.map(item => {
          const archived = section === 'archived'
          const metaChildren = [
            h('span', { key: 'avatar', className: 'fm-avatar', 'aria-hidden': true }, authorInitial(item.author)),
            h('span', { key: 'author', className: 'fm-author' }, item.author),
          ]
          if (archived) {
            metaChildren.push(h('span', { key: 'dot1', className: 'fm-dot', 'aria-hidden': true }, '·'))
            metaChildren.push(h('span', { key: 'archived', className: 'fm-meta-line' }, t('archivedAt', { time: formatTime(item.archived_at) })))
            metaChildren.push(h('span', { key: 'by', className: 'fm-meta-line' }, t('archivedBy', { actor: item.archived_by })))
            if (item.archived_reason) {
              metaChildren.push(h('span', { key: 'reason', className: 'fm-meta-line' }, t('archivedReason', { reason: item.archived_reason })))
            }
          } else {
            metaChildren.push(h('span', { key: 'dot1', className: 'fm-dot', 'aria-hidden': true }, '·'))
            metaChildren.push(h('span', { key: 'updated' }, t('updated', { time: formatTime(item.updated_at) })))
          }
          return h('article', {
            key: item.id,
            className: 'fm-row',
            'data-post-id': item.id,
          },
            h('div', { className: 'fm-row-main' },
              h('h2', { className: 'fm-row-title' },
                h('button', {
                  type: 'button',
                  className: 'fm-row-open',
                  onClick: () => openPost(item.id),
                }, archived ? item.title : h(Highlighted, { text: item.title, query }))),
              archived
                ? null
                : h('p', { className: 'fm-excerpt' }, h(Highlighted, { text: item.excerpt, query })),
              h('div', { className: 'fm-meta' }, metaChildren),
              archived ? h('div', { className: 'fm-row-uuid' }, t('uuidLabel') + ': ' + item.id) : null),
            h('span', { className: 'fm-arrow', 'aria-hidden': true }, h(IconArrow, { right: true })))
        })
        const footerChildren = []
        if (list.items.length < list.total) {
          const remaining = list.total - list.items.length
          footerChildren.push(h('button', {
            key: 'more',
            type: 'button',
            className: 'fm-secondary-button',
            disabled: list.status === 'loading',
            onClick: loadMore,
          }, list.status === 'loading' ? t('loading.more') : t('load.moreCount', { remaining })))
        } else {
          footerChildren.push(h('div', { key: 'end', className: 'fm-end' }, t('all.shown', { count: list.total })))
        }
        listContent = h(React.Fragment, null,
          h('div', { className: 'fm-list', 'aria-busy': list.status === 'loading' }, rows),
          h('div', { className: 'fm-list-footer' }, footerChildren))
      }

      const summary = (list.status === 'idle' || list.status === 'error' || (list.status === 'loading' && list.items.length === 0))
        ? null
        : h('div', { className: 'fm-summary', 'aria-live': 'polite' },
          h('div', { className: 'fm-summary-main' },
            h('span', null, activeCountText),
            query && list.status === 'ready'
              ? h('button', { type: 'button', className: 'fm-link', onClick: clearSearch }, t('search.clear'))
              : null),
          h('span', { className: 'fm-sort' }, sortText))

      return loadingShell(h(React.Fragment, null,
        h('header', { className: 'fm-header' },
          h('div', { className: 'fm-head-main' },
            h('div', { className: 'fm-eyebrow' }, t('eyebrow')),
            h('div', { className: 'fm-title-row' },
              h('h1', { className: 'fm-title' }, t('title')),
              h('span', { className: 'fm-badge' }, t('readonly'))),
            h('p', { className: 'fm-subtitle' }, t('subtitle'))),
          workspacePicker),
        h('div', { className: 'fm-sharing-row' },
          h('label', { className: 'fm-sharing-label' },
            h('input', {
              type: 'checkbox',
              checked: workspace?.shared === true,
              disabled: sharingBusy || workspace?.online === false,
              onChange: event => changeSharing(event.target.checked),
            }),
            h('span', { className: 'fm-sharing-text' }, t('sharing.label'))),
          sharingError
            ? h('div', { className: 'fm-sharing-error', role: 'alert' }, errorMessage(sharingError))
            : null),
        h('div', { className: 'fm-tabs-row' },
          h('div', { className: 'fm-tabs', role: 'group', 'aria-label': t('title') },
            h('button', { type: 'button', className: 'fm-tab', 'aria-pressed': section === 'active', onClick: () => switchSection('active') }, t('tabs.posts')),
            h('button', { type: 'button', className: 'fm-tab', 'aria-pressed': section === 'archived', onClick: () => switchSection('archived') }, t('tabs.archive')))),
        section === 'active'
          ? h('form', { className: 'fm-search', role: 'search', onSubmit: submitSearch },
            h('div', { className: 'fm-search-field' },
              h('span', { className: 'fm-search-icon' }, h(IconSearch)),
              h('input', {
                className: 'fm-search-input',
                type: 'search',
                value: draft,
                onChange: event => setDraft(event.target.value),
                placeholder: t('search.placeholder'),
                'aria-label': t('search.button'),
                spellCheck: false,
                autoComplete: 'off',
              })),
            h('button', { type: 'submit', className: 'fm-button' }, t('search.button')))
          : null,
        summary,
        listContent,
        footer))
    }

    function apply(ctx) {
      const api = createClientApi()
      ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'forum-memory: locale dictionaries')
      const t = ctx.locale.bind(NS)
      const getCurrentSessionId = () => {
        try {
          const key = ctx.uiSession.adapter.current.getSnapshot().key
          return typeof key === 'string' && key.length > 0 ? key : null
        } catch {
          return null
        }
      }

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ api, getCurrentSessionId }),
      }, ForumMemoryPage))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 20,
        locale: NS,
        label: () => t('title'),
      }, ForumPanelIcon))
    }

    return { inject: ['slots', 'locale', 'uiSession'], apply, __test: { renderMarkdown, messages: MESSAGES } }
  },
})
