# 论坛式记忆系统 — Mermaid 架构图

配套文档：[论坛式记忆系统开发计划](<forum-memory-development-plan.md>)

以下两图已渲染为 PNG。Mermaid 源码保存在 `diagrams/` 下，可用 [tools/mermaid/render-diagrams.ps1](<../tools/mermaid/render-diagrams.ps1>) 重新生成。

## 1. 系统架构与数据流

![论坛式记忆系统架构与数据流](diagrams/forum-memory-architecture.png)

Mermaid 源码：[forum-memory-architecture.mmd](<diagrams/forum-memory-architecture.mmd>)

关系说明：

- **用户**只能通过 Client 插件的 `Memory forum` 面板浏览和搜索。
- **Agent**通过 `forum_memory_*` 工具读写；作者和所有时间字段由 Host 自动填入，不通过工具参数传入。
- 写操作只经过 `MemoryStore`：创建、更新写 `posts/{uuid}.md`，归档移动到 `archive/{uuid}.md`，并同步 `index.sqlite`。
- `MemoryStore` 写入前做 Front Matter 校验，并用 `file_hash` 发现旁路修改。
- SQLite 是可重建的派生索引；只有活动帖进入索引，归档帖不进入。
- Client 只有只读查询服务，没有写接口。

## 2. SQLite 索引的数据关系

![论坛式记忆系统 SQLite 数据关系](diagrams/forum-memory-data-model.png)

Mermaid 源码：[forum-memory-data-model.mmd](<diagrams/forum-memory-data-model.mmd>)

- `posts` 保存活动帖的列表、详情与元数据；归档时连同对应的 `posts_fts` 记录一并移除。
- `posts_fts` 是 FTS5 虚表，用 `unicode61` 分词器检索英文标题和正文。
- Markdown 是权威来源：`posts/{uuid}.md` 是原始数据，这两张表都可以被重建。
