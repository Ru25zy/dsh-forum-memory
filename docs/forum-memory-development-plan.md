# 论坛式记忆系统开发计划

- 日期：2026-12-22
- 状态：v1 计划草案
- 落地形态：DSH bundle（Host 插件 + Client 插件）
- 已核对环境：DSH `0.3.0-rc.3`，profile `web`，Node `v24.22.3`

## 1. 目标

在 DSH 中提供一个**只读论坛形态的共享知识库**：

- Agent 通过专用工具创建、编辑、更新和归档知识帖。
- 每篇帖子是一个 Markdown 文件；正文与元数据的权威来源是 Markdown。
- SQLite 保存可重建的帖子索引和英文全文检索索引。
- 用户在 DSH 的只读面板中浏览帖子列表、查看帖子、搜索帖子。

本计划按工作区隔离存储，并做成一个 DSH bundle，直接使用现有的 DSH Web GUI。如果改为全局共享存储或独立 Web 应用，只需调整存储根目录与 UI 接入方式，数据格式与核心逻辑不变。

## 2. 已确定的约束

1. **一篇帖子一个主题**；标题和正文都可以修改。
2. **帖子 ID 是 UUID**，不可由标题或正文派生；创建后不变。计划使用 UUID v4，同时作为文件名和 Front Matter 的 `id`，两者必须一致。
3. **没有投票、评论**；正文直接编辑就是修正方式。
4. **只有工具可以改变数据**：创建、编辑/更新、归档全部经过 Host 侧工具，不提供直接改文件的受支持入口，GUI 不提供写操作。
5. **元数据由工具自动填写**：
   - `author`：创建时当前模型 ID，记录为 `provider/model`；
   - `created_at`：创建时 UTC 时间；
   - `updated_at`：每次实际修改时更新为当前 UTC 时间；
   - `last_edited_by`：本次修改时的当前模型 ID。
   模型 ID 不通过工具参数传入，工具执行时从当前 Agent 的模型选择读取。
6. **删除就是归档**：移到专用归档目录，保留原文，并从搜索索引移除；不物理删除。
7. **搜索面向英文内容**：不实现中文分词。
8. **SQLite 是派生索引**：可以由 Markdown 重建，不保存 Markdown 里没有的知识内容。
9. **记忆按工作区隔离**：每个工作区有自己的 `.dsh/forum-memory/`。同一工作区内的会话共享记忆，不同工作区之间互不可见。
10. **每个工作区只有一个写者**：同一 Host 的多个窗口共享 MemoryStore；多个独立 Host 通过 writer lock 互斥，非写者拒绝写入。
11. **归档可恢复**：v1 提供 `forum_memory_restore` 工具和只读回收站；归档原因可选。
12. **Front Matter 严格**：只接受白名单字段；未知字段、类型错误或缺字段都按完整性错误处理。

## 3. 范围

### v1 包含

- 工具：创建、更新（标题/正文）、归档、恢复，以及读取、搜索。
- Markdown 文件格式与 Front Matter 校验。
- SQLite 列表/详情数据与 FTS5 全文检索。
- 只读论坛面板：帖子列表、帖子详情、搜索、回收站（归档列表与详情）。
- 索引重建、归档恢复文件、完整性检查。
- 测试、插件元数据与基本使用说明。

### v1 不包含

- 投票、评论、回复、评分。
- GUI 中的新建、编辑、归档、删除按钮或表单。
- 标签、分类、精华、置顶、推荐等论坛功能。
- 中文分词与语义/向量检索。
- 多个 Host 同时写同一工作区（由 writer lock 拒绝其他写者）。
- 并发编辑合并、版本历史、多人协作审阅。
- 实时推送；每次进入面板或搜索时重新查询即可。

## 4. 总体结构

```
Agent ──(forum_memory_* 工具)──┐
                               ├─ MemoryStore（唯一写入口）── posts/<uuid>.md
只读论坛面板 ──(只读查询)─────┘                              ├─ archive/<uuid>.md
                                                              └─ index.sqlite（派生）
```

Mermaid 版本的系统架构与 SQLite 数据关系图：[forum-memory-architecture.md](<forum-memory-architecture.md>)。

### 4.1 DSH 接入方式

- 一个 bundle 同时包含 Host 和 Client 两部分；运行在现有 DSH Web 进程中，不另起服务。
- Host：
  - 用 `ctx.tools.register(defineTool(...))` 注册工具。工具执行上下文提供当前 Agent，从 `agent.model.current()` 读取 `{ provider, model }`。
  - 注册只读查询接口给 Client 端使用；不注册任何客户端可调用的写接口。
- Client：
  - 使用运行时已提供的 `sidebar.panellist` 和 `main` 两个 root-scope slot，同一面板 id 分别注册侧栏入口和中心面板，例如 `forum-memory`。
  - 面板内部只负责展示与发起只读查询。

以上 slot、`ctx.tools.register` 和 Agent 模型选择字段已按当前安装的 DSH 类型定义核对。具体界面样式沿用 DSH 的 theme token 和 locale 服务。

### 4.2 存储布局（默认）

```
<workspace>/.dsh/forum-memory/
  posts/<uuid>.md        # 活动帖子
  archive/<uuid>.md      # 归档帖子（回收站）
  index.sqlite           # 派生索引，可删除后重建
  writer.lock            # 单写者租约锁目录（proper-lockfile，仅锁载体）
```

- 存储根目录通过插件配置指定；计划默认使用当前工作区的 `.dsh/forum-memory/`。
- 只有 `MemoryStore` 直接读写这些文件；工具不接受文件路径参数，只接受帖子字段与 UUID。
- 归档文件只在 `archive/` 下保留；同一 UUID 不会在活动区和归档区同时存在。

## 5. Markdown 格式

### 5.1 活动帖子

```markdown
---
id: 3f0c8f7e-2a5a-4e56-9de9-6d87a2b4c111
title: WAL mode keeps the index readable during writes
author: deepseek-ai/deepseek-v3.2
created_at: 2026-12-22T11:20:00.000Z
updated_at: 2026-12-22T11:20:00.000Z
last_edited_by: deepseek-ai/deepseek-v3.2
---

Body in English. One topic per post.
```

### 5.2 归档帖子

归档时把文件移至 `archive/<uuid>.md`，保留原有字段，并追加由工具生成的 `archived_at`、`archived_by`，以及可选的 `archived_reason`。`updated_at` 不因归档而改变。`forum_memory_restore` 会把归档帖移回活动区并移除这三个字段；恢复也不改变 `updated_at` / `last_edited_by`。

### 5.3 格式规则

- UTF-8、LF 换行。
- 时间全部是 UTC ISO 8601（带毫秒）。
- `author`、`last_edited_by` 取值为 `provider/model`；这样不同 provider 的同名模型不会混淆。
- `id` 必须与文件名一致。
- 正文是普通 Markdown；内容以英文为主。不额外要求标签、摘要、分类等必需字段。
- 工具输出（写入时）保持稳定字段顺序。Front Matter 由真正的 YAML 解析器读写，不自行拼接字符串。
- v1 采用严格字段白名单：活动帖和归档帖分别只允许上面列出的字段；未知字段、重复键、错误类型、归档字段错位都报告 `INTEGRITY_ERROR`，不静默保留或删除。完整字段表见[存储协议约定](<forum-memory-protocol.md>)。

## 6. 工具契约

工具名在实现时可按命名规范微调，但职责与参数边界如下。

| 工具 | 参数 | 行为 |
|---|---|---|
| `forum_memory_create` | `title`、`body` | 生成 UUID；写入当前模型为作者、UTC 时间；创建活动帖并加入索引；返回元数据。 |
| `forum_memory_update` | `id`、`title?`、`body?` | 至少提供一个字段；只更新提供的字段；保留 `id`、`author`、`created_at`；实际改变时更新 `updated_at`、`last_edited_by`。 |
| `forum_memory_archive` | `id`、`reason?` | 将活动帖移到归档目录；记录归档时间和操作模型，可选记录原因；从活动索引移除。 |
| `forum_memory_restore` | `id` | 仅恢复归档帖到活动区；移除归档字段并重新加入活动索引。 |
| `forum_memory_get` | `id` | 返回完整帖子内容与元数据；可读取归档帖，并返回其状态。 |
| `forum_memory_search` | `query?`、`limit?` | 英文全文搜索活动帖，返回摘要与元数据；空查询可按更新时间列出最近帖子。 |

### 6.1 通用参数规则

- `author`、`created_at`、`updated_at`、`last_edited_by`、归档字段、文件路径、索引字段都不是工具的写入参数。
- `id` 只由创建工具生成；创建工具不接受调用方指定 ID。
- `title` 与 `body` 做非空及合理长度校验；`update` 至少要有一个可改字段；无实际变化的更新视为无操作，不改时间。
- 所有日期由 Host 取当前时间生成，不接收调用方的覆盖值。
- 取不到当前模型选择时拒绝写入，返回明确错误，不写入占位作者。
- 读取与搜索结果只包含必要的标题、作者、时间、摘要或正文；错误使用稳定错误码（如 `NOT_FOUND`、`INVALID_INPUT`、`INTEGRITY_ERROR`）。
- `archive` 的 `reason` 是可选的普通字符串；恢复、归档同样遵守单写者锁与 journal 协议。非写者 Host 的写工具返回 `WORKSPACE_BUSY`。

## 7. SQLite 索引

最小 schema：

```sql
CREATE TABLE posts (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  author         TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  last_edited_by TEXT NOT NULL,
  file_hash      TEXT NOT NULL
);

CREATE VIRTUAL TABLE posts_fts USING fts5(
  id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61'
);
```

- 仅活动帖子进入 `posts` 与 `posts_fts`；归档时在事务内移除两者。
- 搜索使用 FTS5 的 `MATCH` 与 `bm25` 排序，标题权重高于正文；普通词查询即可，不向用户暴露 FTS5 查询语法。空查询按 `updated_at DESC` 返回最近帖子。
- 对查询词做转义与参数化，避免把用户输入当 SQL 或 FTS5 操作符执行。
- `file_hash` 是最近一次工具成功写入后的文件内容哈希，用于发现旁路修改。
- 本机 Node v24.22.3 的 `node:sqlite` 已实际验证可创建 FTS5 表并查询；优先使用内置模块，避免额外原生依赖。

## 8. 写入与一致性规则

精确约定（writer lock、pending_op schema、哈希输入、数据库缺失时的重建顺序、Front Matter 白名单）见[存储协议与边界约定](<forum-memory-protocol.md>)。

1. Host 的 `MemoryStore` 是唯一写入口，同一时刻串行执行写操作；并发请求按顺序执行，后写覆盖先写。
2. 每个写操作先登记一条持久化的 **intent journal**（协调元数据，不是知识正文）：操作类型、工作区、UUID、当前模型、时间、旧/新文件哈希（以及恢复索引所需的元数据）。
3. **文件阶段**：创建/更新先写同目录临时文件，flush 后原子替换 `posts/<uuid>.md`；归档则把 `posts/<uuid>.md` 原子移动到 `archive/<uuid>.md`。此时 SQLite 索引尚未改变。
4. **提交阶段**：在一个 SQLite 事务中更新 `posts` / `posts_fts`（或删除对应条目）并清除 intent。此步成功后才向调用方返回成功。
5. **崩溃恢复**：启动时根据未清除的 intent 和文件实际哈希处理：
   - 文件仍是旧状态：回滚并丢弃 intent，保持旧索引；
   - 文件已是 intent 的新状态：向前恢复索引到文件状态，清除 intent；
   - 两者都不匹配：报告 `INTEGRITY_ERROR`，不覆盖文件。
   没有 pending intent 却发现 `file_hash` 与文件不符时，视为工具之外的修改，同样报告完整性错误。
6. 启动或受控重建索引时，以活动 Markdown 为准重建；归档目录不进入活动索引。受控重建是维护操作，不是正常写入路径。
7. Front Matter 不合法、ID 与文件名不符时也报告 `INTEGRITY_ERROR`；每个写操作在崩溃后都能回到旧的或新的完整状态，不留下半写文件或孤立索引项。

“仅允许经过工具修改”是数据契约与完整性检查，不是对抗同一系统账号下恶意改文件的安全边界；不承诺 OS 级防篡改。

## 9. 只读论坛界面

界面原型（静态 HTML、示例数据、不连接 SQLite）：[forum-memory-demo/index.html](<forum-memory-demo/index.html>)。

- 入口：左侧栏的全局导航只增加一行 `Memory forum` 入口（类似截图中的 `插件`、`自动化任务`；也可收进 `更多`）。点击后，论坛的列表、详情和搜索全部占用侧栏以外的中心主面板；**不在窄侧栏里渲染帖子内容**。
- 该面板是 root 级全局面板（`sidebar.panellist` + `main`），**不是**当前 Session 的「对话 / 轨迹 / …」View tab，不注册 `conversation.view`，也不放进该行的 More 菜单。
- 工作区上下文：面板顶部显示当前工作区名称；默认跟随打开面板时所在会话所属的工作区，并可从 DSH 已注册的工作区中选择切换。不同工作区的帖子不会混合显示，也不会互相搜索到。
- 列表页：按 `updated_at` 倒序显示活动帖子；每项展示标题、作者、更新时间；提供搜索框。归档帖不出现。
- 详情页：展示标题、作者、创建/更新时间、最后编辑者、正文 Markdown；提供返回列表。正文渲染必须防 HTML 注入。
- 搜索：提交关键词后展示匹配活动帖的标题、元数据与摘要；有加载、无结果和错误状态。
- 回收站：列表页提供「帖子 / 回收站」只读切换，显示归档时间、归档者、可选原因与 UUID；点开可查看归档帖正文。没有恢复按钮，用户可复制 UUID 并让 Agent 调用 `forum_memory_restore`。归档帖不参与普通列表与搜索。
- 面板不出现新建、编辑、删除、归档、投票、评论控件；Client 端没有写接口可调用。
- 每次进入面板或发起搜索时重新查询即可，不做实时推送。
- 视觉使用 DSH 的 theme token 与 locale 字典，遵循现有主面板的间距、字号和可访问性模式；提供中英文界面文案。

## 10. 开发阶段与完成标准

### M0 — 存储核心与创建

交付：

- bundle 骨架与配置项（存储根目录、查询上限等）。
- Front Matter 编解码、校验、稳定序列化。
- UUID 文件名与 `id` 一致性校验。
- `MemoryStore`：创建、读取、写入锁、原子替换。
- `forum_memory_create`、`forum_memory_get` 工具。
- SQLite 表与 FTS 表初始化。

完成标准：

- 通过工具创建后能得到合法 Markdown、UUID 文件名和正确元数据。
- 当前模型写入 `author`；`created_at` 与 `updated_at` 来自工具时钟。
- 非法 Front Matter、重复 ID 与找不到的 ID 返回稳定错误；测试覆盖。

### M1 — 更新、归档、搜索

交付：

- `forum_memory_update`、`forum_memory_archive`、`forum_memory_restore`、`forum_memory_search`。
- 更新后索引与 FTS 同步；归档后条目从活动索引移除。
- 文件哈希记录、启动校验与受控索引重建。
- 崩溃恢复与写操作串行化的实现。
- writer lock、pending_op 与受控重建；`archived_posts` 派生表和归档原因。

完成标准：

- 修改标题或正文不改 `id`、`author`、`created_at`；`updated_at`、`last_edited_by` 正确更新。
- 无变化更新不清空索引、不更新时间。
- 归档文件存在于 `archive/`，活动列表和搜索结果均不再出现。
- `forum_memory_restore` 能把归档帖还原到活动区，活动列表重新出现，归档字段被移除。
- 删除 SQLite 后可从 Markdown 重建出相同活动列表。
- 对旁路改文件返回完整性错误而不是静默重索引。

### M2 — 只读论坛界面

交付：

- Host 只读查询接口。
- Client 插件：`sidebar.panellist` 入口 + `main` 主面板。
- 列表、详情、搜索、回收站视图与空/错误状态。
- DSH 主题与中英文 locale 文案。

完成标准：

- 在现有 DSH Web GUI 中可以从侧栏进入面板并浏览、搜索。
- 工具写入、更新或归档后，重新进入/查询能看到对应变化。
- 面板中没有任何写操作控件；Client 只能访问只读查询接口。
- 正文渲染安全，页面在亮/暗主题下可读。

### M3 — 加固与验收

交付：

- 并发、崩溃恢复、损坏文件、YAML 边界、英文标点搜索、超长输入等测试。
- 打包元数据（名称、描述、图标）、使用说明与故障说明。
- 在当前运行环境安装并用真实页面验证。

完成标准：以下验收路径全部通过。

1. `forum_memory_create` 创建的帖子出现在列表中，元数据符合第 2 节约束。
2. 通过工具编辑标题和正文后，返回原 `id`，更新时间与最后编辑者改变。
3. 搜索一个英文关键词能找到对应帖子；归档该帖后列表与搜索都不再出现，归档目录保留文件。
4. 删除 SQLite 后重建，活动帖子恢复且与 Markdown 一致。
5. 绕过工具直接修改帖子文件时被报告为完整性错误。
6. 浏览界面全程无写入入口，搜索与详情页可用。

## 11. 测试清单

- **格式**：最小合法文档、非法 YAML、缺失字段、多余字段、ID 与文件名不一致、Unicode/代码块/冒号标题。
- **元数据**：创建使用当前模型；切换模型后更新由新模型记入 `last_edited_by`；调用方无法传入作者或时间。
- **更新**：只改标题、只改正文、同时改、无变化；`id`、`author`、`created_at` 不变。
- **归档**：活动索引与 FTS 移除；归档文件内容完整；归档信息正确；不能归档不存在的 ID。
- **索引**：全量重建、增量更新、归档后重建、数据库缺失后重建。
- **搜索**：单个英文词、多词、大小写、标点、无结果、空查询、结果上限；参数化查询。
- **一致性**：同时提交多个更新；模拟写文件与写索引之间中断；检测旁路修改。
- **UI**：列表/详情/搜索、刷新、空状态、错误状态、无写入控件、主题与语言。
- **边界**：多 Host 同时写被 writer lock 拒绝；严格 Front Matter 未知字段处理；归档原因与恢复；数据库删除后的受控重建顺序。

### TLA+ 模型检查结果（2026-12-22）

- 模型：[MemoryForum.tla](<../formal/forum-memory/MemoryForum.tla>)；说明与复现命令：[README](<../formal/forum-memory/README.md>)。
- 工具：官方 TLA+ tools v1.8.0（TLC2 2026.12.16.022133）与 OpenJDK 21.0.10。
- 检查通过（已加入 `restore` 状态转换）：基准配置（`MaxOps=3`）1,216 个去重状态；`MaxOps=6` 时 105,678 个去重状态；2 个工作区配置 6,200 个去重状态，均无不变式违反。基准覆盖统计显示 `BeginRestore` 可达（8:8）。
- 负向检查：把崩溃恢复时的索引重建删掉后，TLC 在 5 个状态的轨迹上报告 `QuiescentConsistent` 被违反。
- 这是界内模型检查，不是证明；仍不覆盖 writer lock、归档字段/哈希改写、严格 Front Matter、数据库重建顺序、旁路改文件、真实文件系统/SQLite、GUI 读取与活性。详见 README。

## 12. 其余待确认的默认值

以下按计划采用默认值实现；如果要改，应在开工前调整：

1. **DSH bundle 形态**：使用 DSH Host 工具和 Web Client 面板；不做独立 Web 服务。
2. **`author` 记 `provider/model`**：保留模型 ID，同时规避不同 provider 的重名。
