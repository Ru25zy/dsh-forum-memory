# 论坛式记忆系统 — TLA+ 模型

本目录用 TLA+ / TLC 验证存储协议的一组安全性性质。它是界限模型检查（bounded model checking），不是证明。

2026-12-22 更新：已把 `restore` 状态转换加入模型并重跑全部三个 TLC 配置。

2026-12-22 开发完成后复核：在最终实现（含跨工作区只读共享与 locale 修复）之后重新运行 `default`、`deep6`、`ws2`、覆盖率和负向 mutation，结果与开发前一致。跨工作区共享授权和只读打开不在本模型的写入协议范围内，仍由实现层测试覆盖。

## 工具

- 运行环境：Microsoft OpenJDK 21.0.10，TLC2 Version 2026.12.16.022133。
- TLA+ tools：官方 v1.8.0 的 [tla2tools.jar](<https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0>)，放在 `../../tools/tlaplus/tla2tools.jar`。
- `tla2tools.jar` SHA-1：`1c51072ec63f25eeb1fc23c2b069f960c8f5b225`。

官方 TLC / SANY 是 Java 工具。npm 上存在第三方封装或解释器（如 `tla-ts`、`tlaplus-mcp`），Python 上也有 Jupyter kernel 一类的项目；本次直接用官方 `tla2tools.jar`，避免把包装器的行为混入验证结果。

## 验证范围

`MemoryForum.tla` 建模的是**存储协议**，不是整个产品：

- 一个串行的 `MemoryStore` 写入端；所有写操作共享同一本 intent journal。
- Markdown 是权威来源，SQLite 索引是从它派生的视图。
- 写操作分三步：记录 intent → 原子修改文件 → 提交索引并清除 intent。
- 崩溃可以在任意状态发生；恢复用活动文件重建索引并清除 intent。
- 正文被抽象掉；只跟踪 `author`、`createdAt`、`updatedAt`、`lastEditedBy` 和创建/归档关系。每次 `Update` 都视为一次真实的内容修改。

### 动作

- `BeginCreate` / `BeginUpdate` / `BeginArchive` / `BeginRestore`：登记待执行操作并取时间戳。
- `FileWrite`：原子创建、替换、归档移出或从归档恢复到活动区。
- `Commit`：把文件状态提交到派生索引，清除 intent。
- `Crash`：在任意时刻进入崩溃状态。
- `Recover`：用活动文件重建索引，清除 intent，恢复运行。

### 检查的不变式

- `TypeOK`：所有变量仍在建模域内。
- `AbsentNormalized`：不存在的槽位保持统一的 `Absent` 记录形状。
- `QuiescentConsistent`：在非崩溃且无 pending intent 的静止状态，`index = active`（活动索引与活动 Markdown 完全一致）。
- `ArchiveInactive`：同一工作区、同一 UUID 不会同时处于活动区和归档区；restore 把同一原帖移回活动区，新建帖子不能复用仍在归档区的 UUID。
- `MetadataStable`：创建后 `author`、`createdAt` 不变，更新只改变 `updatedAt` / `lastEditedBy`；用 ghost 变量 `origin` 验证。
- `TimestampsOrdered`：`updatedAt >= createdAt`。
- `OriginPresent`：每篇活动或归档帖子都有来源记录。

## 运行结果

| 配置 | 范围 | 生成状态 | 去重状态 | 深度 | 结果 |
|---|---|---:|---:|---:|---|
| `MemoryForum.cfg` | 1 workspace, 2 ids, 2 models, MaxOps=3 | 1,853 | 1,216 | 11 | 无错误 |
| `MemoryForum.deep6.cfg` | 1 workspace, 2 ids, 2 models, MaxOps=6 | 170,575 | 105,678 | 20 | 无错误 |
| `MemoryForum.ws2.cfg` | 2 workspaces, 2 ids, 2 models, MaxOps=3 | 9,393 | 6,200 | 11 | 无错误 |

TLC 在每行都报告 `Model checking completed. No error has been found.` 和 `0 states left on queue`。日志在 `results/`。

对基准配置另跑了一次 `-coverage 1`：覆盖统计显示 `BeginRestore` 可达（8:8），说明恢复转换确实进入了状态图；日志：[results/tlc-coverage.txt](<results/tlc-coverage.txt>)。

### 负向检查

`mutations/MemoryForumRecoverBug.tla` 把 `Recover` 中的 `index' = active` 改成 `index' = index`（模拟恢复时没有重建索引）。TLC 立即找到 `QuiescentConsistent` 被违反，5 个状态的轨迹是：

`Init → BeginCreate → FileWrite → Crash → Recover`

日志：[results/tlc-negative-recover.log](<results/tlc-negative-recover.log>)。这说明不变式并非空洞，确实能捕获恢复遗漏。

## 复现

```powershell
# 在仓库根目录执行；需要 Java 11+（可设置 JAVA_HOME）
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile default
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile deep6
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile ws2
```

也可以直接调用 TLC：

```powershell
$repoRoot = (Get-Location).Path  # run from the repository root
$java = 'java'                    # or an absolute JDK path
$jar  = Join-Path $repoRoot 'tools\tlaplus\tla2tools.jar'
$dir  = Join-Path $repoRoot 'formal\forum-memory'

& $java -cp $jar tla2sany.SANY (Join-Path $dir 'MemoryForum.tla')
& $java -cp $jar tlc2.TLC -config (Join-Path $dir 'MemoryForum.cfg') -workers 4 $dir\MemoryForum.tla
```

## 本次检查没有覆盖的部分

- **不是证明**：TLC 穷举了界内状态，但 `MaxOps` 被限制在 3 或 6，`PostIds` 为 2 个，`Models` 为 2 个。它不能证明无限操作序列上的性质。
- **旁路改文件**：没有建模外部进程直接修改 `posts/`；`file_hash` 的完整性检查、输入校验和受控重建仍需单独测试或建模。
- **实际文件系统 / SQLite 语义**：假设临时文件写入、flush、原子 rename、事务提交在模型里都是单个原子步骤。没有验证 Windows 文件系统、WAL、FTS5 更新或跨进程读取行为。
- **读取端 / GUI**：没有验证浏览器读到的视图、分页、搜索正确性、并发读一致性。
- **正文与归档元数据**：没有建模 title/body 内容、哈希计算、`archived_at` / `archived_by` / `archived_reason` 的持久化细节，也没有建模归档/恢复对文件字节和哈希的改写。
- **跨工作区只读共享**：`sharing.json` 的显式授权、只读 SQLite 打开、合并搜索结果和 `SHARED_READ_ONLY` 写保护不在模型内；`ws2` 配置只表示两个独立写者工作区，不代表共享读取。它们由 `forum-memory/test/sharing.test.js` 覆盖。
- **活性**：只检查安全性不变式，没有用 TLC 检查公平性、最终恢复或工具调用最终成功。
- **“仅允许通过工具写”**：这是数据契约和完整性检查，不是操作系统级安全隔离；模型没有证明这一点。

## 模型带来的设计细化

为了区分“本系统上次写入在文件完成后崩溃”和“外部直接改了文件”，计划中的写入协议需要持久化的 intent journal（待执行记录）及其哈希核对。只有没有 pending intent 时文件哈希不一致才应按完整性错误处理；有 intent 时先按旧/新状态回滚或前滚。该意图日志与 TLA+ 模型中的 `journal` 对应；开发计划第 8 节已据此更新。

## 仍未建模的设计点

[存储协议与边界约定](<../../docs/forum-memory-protocol.md>) 中的以下内容**仍不在** `MemoryForum.tla` 和上面的 TLC 结果里：

- 多独立 Host 指向同一工作区时的 writer lock（模型保留“单写者”这一前提）；
- 归档/恢复时 `archived_*` 字段改写、文件哈希变化，以及 archive/restore 过渡态中两个路径短暂并存的处理；
- 严格 Front Matter 白名单、`pending_op` / `archived_posts` 的具体 schema、数据库缺失后的受控重建顺序。

restore 这次已纳入验证；其余内容仍需实现测试或后续扩展模型。不能把本次结果当作这些边界的验证结论。
