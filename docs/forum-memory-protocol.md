# 论坛式记忆系统 — 存储协议与边界约定

- 日期：2026-12-22
- 相关：[开发计划](<forum-memory-development-plan.md>)、[TLA+ 模型说明](<../formal/forum-memory/README.md>)

本文补充实现所依据的约定：多 Host 的写者边界、journal 与哈希、归档恢复与回收站、Front Matter 严格模式，以及开发后追加的跨工作区只读共享。

## 1. 并发边界与 writer lock

### 已区分的情况

- **同一 DSH Host 的多个窗口/标签页**：共享同一个 Host 进程和同一个 `MemoryStore`。写调用进入同一条串行队列；GUI 对帖子内容是只读的（另有 owner 专属的共享权限开关，见第 9 节）；这一情况不需要额外机制。
- **多个独立 DSH Host 指向同一工作区**：可能发生，例如两个 CLI/Web 进程，或 Desktop 与 CLI 同时打开同一工作区。每个 Host 都会有自己的 `MemoryStore` 和 SQLite 连接，进程内的串行队列管不到对方。**必须处理。**

### v1 的约定：每个工作区只有一个写者

- v1 不支持多写者并发。Host 打开某工作区的 `MemoryStore` 时，必须取得该工作区的独占**写者锁**。
- 锁文件放在：
  ```text
  <workspace>/.dsh/forum-memory/writer.lock
  ```
- 实现采用 `proper-lockfile` 的跨进程租约锁：原子创建 `writer.lock` 目录，持锁进程定期刷新它的 mtime；正常关闭时释放。进程崩溃留下的锁会在 stale 时限（当前实现 30 秒）后被下一个 Host 回收，不依赖手工删除，也不是内核级文件锁。
- 取不到锁的 Host：
  - 所有写工具返回 `WORKSPACE_BUSY`；
  - 可以把 `index.sqlite` 以只读方式读取，提供只读浏览，但不拥有写权，也不做恢复；或者直接显示“此工作区正在另一个 DSH 实例中写入”。v1 至少必须拒绝写入和恢复。
- `writer.lock` 与 `index.sqlite` 不同：它只是租约锁的载体，不是权威数据。锁的有效性由 `proper-lockfile` 对目录 mtime 的心跳与 stale 判定决定。
- 只支持本地文件系统的锁语义；把工作区放在不保证跨进程锁的 SMB/NFS 上不在 v1 支持范围内。
- 当前 TLA+ 模型的前提是“串行且唯一的写入者”；上述锁把这个前提变成实际实现中的约束。

## 2. Front Matter 严格模式

### 允许的字段（v1 完整白名单）

| 字段 | 活动帖 | 归档帖 | 约束 |
|---|---|---|---|
| `id` | 必需 | 必需 | 小写带连字符 UUID v4；等于文件名去掉 `.md` |
| `title` | 必需 | 必需 | 非空字符串 |
| `author` | 必需 | 必需 | `provider/model` 字符串 |
| `created_at` | 必需 | 必需 | UTC ISO 8601，带毫秒和 `Z` |
| `updated_at` | 必需 | 必需 | 同上，且不早于 `created_at` |
| `last_edited_by` | 必需 | 必需 | `provider/model` 字符串 |
| `archived_at` | **禁止** | 必需 | UTC ISO 8601，带毫秒和 `Z` |
| `archived_by` | **禁止** | 必需 | `provider/model` 字符串 |
| `archived_reason` | **禁止** | 可选 | 非空字符串（去除首尾空白后） |

- **未知字段一律不接受**，包括将来才添加的字段；当前版本不会静默保留或删除它们。将来新增字段应同时升级格式/迁移方案。
- 字段必须满足上表类型；不接收 YAML 自动推断出的日期、数字、布尔、null 或嵌套结构。带锚点/别名、重复键的文档判为无效。
- `id` 与文件名不一致、缺必需字段、类型错误、归档字段出现在活动帖、归档帖缺少归档元数据 → 都报告 `INTEGRITY_ERROR`，文件保持原样，不自动修复、不自动改写，也不进入活动索引。
- 工具写入时使用固定的 YAML 字段顺序与稳定序列化；写入后文件的 Front Matter 是规范形式。
- 文件统一为 UTF-8（无 BOM）、LF 换行、末尾有换行符。正文是普通 Markdown，允许代码块等；正文至少一个非空字符。
- 工具不接收额外 Front Matter 字段参数，也不允许调用方写 `author`、时间等字段。

## 3. 哈希的精确定义

```text
H(bytes) = "sha256:" + lowercase_hex(SHA-256(bytes))
```

- `bytes` 是**整份 Markdown 文件的精确原始字节**：从 Front Matter 的 `---` 到正文末尾，包含 YAML 字段、分隔符、空行和最终换行。
- 不做任何解析后再序列化的规范化：如果磁盘字节变成 CRLF、加了 BOM、改了引号或改了一个空格，哈希就是另一个值。
- 工具写文件前先在内存中构造完整的 UTF-8/LF 字节，计算 `new_hash`，再把**同一份字节**经临时文件原子写入。
- 读取校验时对磁盘原始字节计算哈希，不能先解析 YAML 再重建文本。
- `posts.file_hash`、`archived_posts.file_hash` 使用此格式。`old_hash` / `new_hash` 使用同一方式。
- 归档和恢复会添加/移除 `archived_*` 字段，所以它们是新的文件状态，`new_hash ≠ old_hash`。

## 4. pending intent 与归档派生表

`index.sqlite` 除了可重建的索引数据，还保存一条协调状态：至多一行的 `pending_op`。每工作区一个数据库，所以表中不需要 workspace 列。

```sql
CREATE TABLE pending_op (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  op         TEXT NOT NULL CHECK (op IN ('create','update','archive','restore')),
  post_id    TEXT NOT NULL,
  old_hash   TEXT,               -- create 为 NULL；其余为操作前文件哈希
  new_hash   TEXT NOT NULL,      -- 操作后文件的哈希
  actor      TEXT NOT NULL,      -- 执行操作的 provider/model（仅诊断）
  started_at TEXT NOT NULL       -- UTC
);
```

- `pending_op` 由 `MemoryStore` 串行写入，其他事务不得修改它；全局最多一行。
- 归档帖不在 `posts` / `posts_fts` 中。为回收站列表和归档文件哈希基线，增加由归档 Markdown 派生出来的表：

```sql
CREATE TABLE archived_posts (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  author          TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  last_edited_by  TEXT NOT NULL,
  archived_at     TEXT NOT NULL,
  archived_by     TEXT NOT NULL,
  archived_reason TEXT,
  file_hash       TEXT NOT NULL
);
```

- `archived_posts` 没有 FTS 条目；归档帖不参与普通搜索。正文在查看归档详情时从 `archive/<uuid>.md` 读取。
- `pending_op` 不是知识内容，它的存在只在进行中的写操作期间；正常提交后为空。删除数据库会连同它一起丢失（见下一节）。

## 5. 写路径与崩溃恢复

每个写操作按以下顺序执行：

1. 取得 writer lock；校验当前活动/归档文件和哈希与索引一致。
2. 开启一个 SQLite 事务，写入 `pending_op` 并提交。此时文件和索引尚未改变。
3. **文件阶段**：
   - create：构造完整文件字节 → 同目录临时文件 → flush → 原子重命名到 `posts/<uuid>.md`。
   - update：同法原子替换 `posts/<uuid>.md`。
   - archive / restore：构造带有/去掉 `archived_*` 字段的新文件字节 → 同目录临时文件 → flush → 原子重命名到目标路径 → 删除源路径。此过程可能短暂同时存在新旧两个路径。
4. **提交阶段**：一个 SQLite 事务更新 `posts`、`posts_fts`、`archived_posts`，并删除 `pending_op`。此事务提交后才向调用方报告成功。

### 崩溃后的判定

启动时先按 `pending_op` 与磁盘实际状态核对：

| 状态 | 判定 | 动作 |
|---|---|---|
| 文件仍是操作前状态（哈希匹配 `old_hash`，路径匹配） | 尚未完成文件阶段 | 丢弃 intent，保持旧索引，回到静止状态 |
| 文件已是操作后状态（哈希匹配 `new_hash`） | 文件阶段已完成 | 从文件重建该帖索引/归档表，清除 intent |
| archive/restore 的过渡态：旧路径旧哈希 + 新路径新哈希同时存在 | 文件已写好但旧路径未删除 | 完成删除旧路径并回滚/前滚到新状态 |
| 上述之外的组合（哈希不匹配、缺文件、多处冲突） | 无法判定 | 报告 `INTEGRITY_ERROR`，停止自动处理，不覆盖文件也不自动重索引 |

通过 intent 处理完后，还要对全部活动/归档文件做一次哈希与集合核对：没有 pending 却出现差异时按 `INTEGRITY_ERROR` 处理，不自动采信文件。

## 6. 数据库缺失 / 损坏时的重建顺序

**关键决定：v1 把删除 `index.sqlite` 定义为一次受控的信任重置。**

如果 `pending_op` 中存在未完成操作，它属于这个被删掉的数据库。数据库已经不在，就没有可靠依据再回放或回滚它。因此不能一边说“索引可以随时删了重建”，一边又要求 pending intent 在删库后仍然保留。

### 启动时发现数据库不存在

- 不自动创建空索引后继续服务；读/写接口返回 `INDEX_MISSING`（或等价的明确错误）。
- 只有管理员显式执行受控重建，才接受当前文件状态。

### 受控重建的顺序

1. 取得 writer lock。
2. 清理遗留的 `*.tmp` 临时文件；不修改 `posts/` 与 `archive/` 中的正式文件。
3. 严格校验所有活动/归档文件的 Front Matter 与哈希；同一 UUID 不能同时出现在两个目录。遇到冲突或非法文档立即中止，不产生半成品数据库。
4. 用当前文件内容创建新的 `index.sqlite`（将 `posts`、`posts_fts`、`archived_posts`、空的 `pending_op`）。
5. 原子替换旧数据库并重新打开。当前文件字节成为新的哈希基线。
6. 重建完成后，删除数据库前发生了什么 pending 已不可恢复；重建接受的当前文件状态就是新的起始状态。

### 数据库存在时

- 先检查 schema 版本；不兼容时按“数据库缺失/损坏”处理，需要受控重建，不静默迁移或覆盖。
- 先解决 `pending_op`，再做哈希核对，然后才开始处理请求。
- 如果数据库存在但 pending 无法判定，或者没有 pending 却有不一致：进入只读的错误状态，保留现场，交由管理员处理。

### 备注

如果以后要求“删除索引后仍保留 pending 与上次哈希基线”，就需要把协调状态放进独立于索引的文件（例如单独的 `state.sqlite`）。v1 不采用这一复杂度，明确用“删除索引 = 信任重置”来定义行为。

## 7. 归档恢复、回收站与归档原因

为处理误归档，v1 增加受支持的恢复路径：

- 新工具 `forum_memory_restore(id)`：仅用于恢复归档帖；写回活动帖子与索引；移除 `archived_at`、`archived_by`、`archived_reason`；`author`、`created_at` 不变；归档与恢复都不改变 `updated_at` / `last_edited_by`（它们不是内容编辑）。
- `forum_memory_archive(id, reason?)` 增加可选 `reason`，写入 `archived_reason`；不强制填写。强制理由通常只会得到敷衍文本，且恢复工具已经能补救误归档。`archived_at`、`archived_by` 仍由工具自动填写。
- 恢复、归档都走同一套 journal 协议；`pending_op.op` 已包含 `restore`。`restore` 需要同时校验归档文件的 `file_hash`，因此增加 `archived_posts` 派生表。
- 论坛面板内提供一个只读的**回收站**视图（列表页上的「帖子 / 回收站」切换）：
  - 按 `archived_at` 倒序显示归档帖，显示标题、归档时间、归档者、可选原因、UUID；
  - 点开可只读查看正文与元数据；
  - **不提供恢复按钮**（回收站与帖子内容保持只读）；可提供复制 UUID 的操作，并提示由 Agent 调用 `forum_memory_restore(id)`；
  - 归档帖不进入普通列表与全文搜索，回收站自身也不加入 FTS。
- v1 不保留永久归档历史：恢复后三个 `archived_*` 字段被移除。

## 8. TLA+ 覆盖边界

`MemoryForum.tla` 已加入 `restore` 状态转换并重跑 TLC（见 [README](<../formal/forum-memory/README.md>)）：`BeginRestore`、文件移动与索引重新加入都进入了状态图。开发完成后三个配置又复跑了一次，结果不变。模型仍验证的是核心单写者协议，没有覆盖这些边界：writer lock、`archived_*` 元数据变化与哈希改写、严格 Front Matter 校验、`archived_posts` 与 `pending_op` 的具体 SQLite 语义、数据库缺失后的重建顺序，以及第 9 节的跨工作区共享授权/只读读取；这些由实现层测试覆盖。

## 9. 跨工作区只读共享（开发后追加）

**授权只属于来源工作区的 owner，默认关闭。**

- 权限存放在来源工作区的 `<workspace>/.dsh/forum-memory/sharing.json`：
  ```json
  { "version": 1, "shared": true, "updated_at": "2026-12-22T15:28:41.046Z", "updated_by": "dsh-ui/owner" }
  ```
  文件缺失、损坏或 `version`/`shared` 不合法均按 `shared: false` 处理（fail closed）。
- owner 可在面板的「记忆论坛」列表中直接切换当前选中工作区的共享开关（受认证的 `POST /api/forum-memory/sharing`）；也可由用户明确要求 Agent 调用 `forum_memory_set_sharing({shared})`。两处都调用 `MemoryStore.setShared`，取得该工作区的 writer lease 后原子写入 `sharing.json`。它不修改帖子文件、帖子时间、`file_hash` 或 SQLite 帖子表，不写 `pending_op`；受控重建索引也不会删除该标记。
- 共享是**按工作区向外提供只读访问**，不是全局共享库，也不会复制帖子。面板的工作区选择器给已共享来源加「（已共享）/ (shared)」后缀；面板一次仍显示一个工作区，不跨区混排列表。跨区汇总读取由 Agent 工具参数显式发起。
- 来源集合由 `workspaceRegistry.list()` 中除调用方工作区之外、`shared === true` 的工作区组成。`forum_memory_search` 默认只查当前工作区；传 `includeShared: true` 时额外读这些来源（仅活动帖）。结果项加入 `workspaceId` / `workspaceTitle`，响应有 `sources`（每个来源的 `total`）和可选的 `warnings`（来源离线、索引缺失等，不阻断当前工作区结果）。空查询按 `updated_at` 倒序合并；关键词查询按各来源 rank 轮转合并；`limit`/`offset` 作用于合并后的结果。
- `forum_memory_get` 可带共享搜索结果给出的 `workspaceId`，读取该来源的活动或归档帖；不带时只查调用方工作区。未共享的目标返回 `WORKSPACE_NOT_SHARED`。
- 共享来源的读取使用 `MemoryStore.openReadOnly`：SQLite 以 `readOnly` 连接打开，**不取来源的 writer lease、不结算 `pending_op`、不校验/改写 Markdown**。它读取最近已提交的 SQLite 快照，因此来源正在写时可能短暂滞后；来源离线或没有可读 `index.sqlite` 被降级为 warning。
- 写入仍只在调用方工作区：`forum_memory_update`、`forum_memory_archive`、`forum_memory_restore` 对共享来源的帖子 ID 返回 `SHARED_READ_ONLY`，并在报错中给出源工作区名称与 ID，提示切回来源工作区。`forum_memory_create` 永远只创建在当前工作区。
- `/forum-recall` 仍只搜当前工作区；跨区复用使用 `forum_memory_search({includeShared: true})` 加 `forum_memory_get({workspaceId})`。
- 共享授权和只读读取不在 `MemoryForum.tla` 内，由 `forum-memory/test/sharing.test.js` 与 `web-api.test.js` 覆盖。
