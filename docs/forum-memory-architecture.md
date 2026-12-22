# 论坛式记忆系统 — Mermaid 架构图

配套文档：[论坛式记忆系统开发计划](<forum-memory-development-plan.md>)、[存储协议与边界约定](<forum-memory-protocol.md>)

以下两图已渲染为 PNG。Mermaid 源码保存在 `diagrams/` 下，可用 [tools/mermaid/render-diagrams.ps1](<../tools/mermaid/render-diagrams.ps1>) 重新生成。图对应当前 `0.1.1` 实现，包括语言跟随、`/forum-recall` 和跨工作区只读共享。

## 1. 系统架构与数据流

![论坛式记忆系统架构与数据流](diagrams/forum-memory-architecture.png)

Mermaid 源码：[forum-memory-architecture.mmd](<diagrams/forum-memory-architecture.mmd>)

关系说明：

- **用户**通过 Client 插件的「记忆论坛」面板浏览和搜索帖子。帖子内容保持只读；面板唯一的写操作控件是 **owner 专属**的共享开关，它调用 `POST /api/forum-memory/sharing`，只改共享权限，不写帖子。
- **Agent**通过 7 个 `forum_memory_*` 工具工作：`create`、`update`、`archive`、`restore`、`get`、`search`、`set_sharing`。作者和时间等元数据由 Host 自动填入，不通过工具参数传入。
- **帖子写操作只经过 `MemoryStore`**：创建、更新写 `posts/{uuid}.md`；归档移动到 `archive/{uuid}.md`；恢复反向移动；索引同步在 `index.sqlite` 中。每次写入持有该工作区的 writer lease，并经过 Front Matter 校验和 `file_hash` 完整性检查。
- **Web API** 只向 owner 开放：`GET` 用于工作区、列表、搜索、详情和归档列表查询；没有帖子写接口。唯一的 `POST` 是共享权限开关。
- **跨工作区读取**保持只读：`forum_memory_search({ includeShared: true })` 和 `forum_memory_get({ workspaceId })` 经「共享读取编排」进入；编排器只挑选其他工作区中 `sharing.json.shared === true` 的来源，用 `MemoryStore.openReadOnly` 打开其 SQLite，**不获取 writer lease、不执行恢复、不修改文件**。来源离线或不可读时返回 `warnings`，不影响当前工作区结果。
- `forum_memory_update`、`archive`、`restore` 只写调用方工作区；对共享来源的帖子调用会得到 `SHARED_READ_ONLY` 并被告知来源 workspace。共享不复制帖子，不开放跨工作区写入。
- `/forum-recall <question>` 是可选 Host 命令：对**当前工作区**做 `MemoryStore.recall`，只通过 `agent.steer` 注入少量候选帖子 ID 与标题（有总字符预算，标题按 JSON 不可信数据编码），正文仍须由 Agent 用 `forum_memory_get` 读取；不搜索其他工作区。预算与信任边界见[插件 README](<../forum-memory/README.md#on-demand-recall>)。
- SQLite 是派生索引；只有活动帖进入 `posts` 与 `posts_fts`，归档帖在 `archived_posts`，两者都不参与普通搜索。`pending_op` 是最多一行的写入意图；`sharing.json` 是 SQLite 之外的每工作区共享权限文件。
- 面板界面文案跟随 DSH 语言设置（中文或英文，其他语言回退英文）；`/forum-recall` 的命令反馈也读取同一设置。DSH 能展示的命令描述是单字符串，保持英文。

## 2. SQLite 索引的数据关系

![论坛式记忆系统 SQLite 数据关系](diagrams/forum-memory-data-model.png)

Mermaid 源码：[forum-memory-data-model.mmd](<diagrams/forum-memory-data-model.mmd>)

- `posts` 保存活动帖的列表、详情与元数据；`posts_fts` 是 FTS5 虚表，用 `unicode61` 分词器检索英文标题和正文。一个活动帖对应一条 FTS 记录（由写事务维护，不是数据库外键）。
- `archived_posts` 保存归档帖的列表、归档元数据与哈希基线；没有 FTS 条目。归档帖正文在详情页从 `archive/{uuid}.md` 读取，不存于 SQLite。
- `pending_op` 是写入协调日志，最多一行，`post_id` 是对目标帖子的逻辑引用，不是外键；正常提交后为空，启动时据此结算崩溃前写操作。
- Markdown 是权威来源；受控重建从 `posts/` 与 `archive/` 重建 `posts`、`posts_fts`、`archived_posts`，并将 `pending_op` 置空。
- `sharing.json`、`writer.lock` 不在 SQLite 数据模型内：前者是共享权限标记，后者是跨进程 writer lease 的载体，都不是知识帖数据。
