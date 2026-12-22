# Forum memory for DeepSeek Harness

论坛式记忆系统：Agent 通过工具维护一份工作区级的显式知识库。Markdown 是权威数据，SQLite 提供列表和英文全文检索，DSH Web 里有一个内容只读的「记忆论坛」主面板；用户可以在面板中直接开关当前工作区的只读跨区共享，也可以让 Agent 通过工具操作。

本仓库既是可安装的 DSH bundle，也保存设计文档、TLA+ 模型和验证工具。

## 仓库内容

- [`forum-memory/`](forum-memory/) — DSH bundle `@mugustz/forum-memory`（Host 工具、HTTP API：只读查询 + owner 专属共享开关、Web 主面板、测试和重建脚本）。详细用法见 [forum-memory/README.md](forum-memory/README.md)。
- [`AGENTS.md`](AGENTS.md) — 随仓库分发的项目级 Agent 指令：非平凡任务先查论坛，完成后把可复用的经验写回论坛，以及 `/forum-recall` 的阅读要求。
- [`docs/`](docs/) — 开发计划、协议、架构、图示和 HTML 原型。
- [`formal/forum-memory/`](formal/forum-memory/) — TLA+ 模型、TLC 配置与验证结果。
- [`tools/`](tools/) — TLA+ jar、Mermaid 渲染脚本和原型验证工具。

## 快速开始（使用 DSH 的人）

前置条件：DSH `0.3.0-rc.3`（bundle 声明 `engines.dsh: ^0.3.0-rc.3`）、Node.js 24+（使用 `node:sqlite`）。开发和测试环境为 Windows + PowerShell；其他平台未经实际验证。

1. 克隆本仓库，并把仓库目录作为一个 DSH 工作区打开。这样 DSH 会读取根目录的 `AGENTS.md`。
2. 在 DSH 的 Plugin Manager 中安装本地 bundle，目录选本仓库的 `forum-memory/`。也可以让 Agent 调用 `plugin_manager` 的 `install_bundle`，把 target 指向该目录的绝对路径。安装会解析依赖并启用 `@mugustz/forum-memory`。npm 发布后，也可以把 target 填成包名 `@mugustz/forum-memory`，安装独立的发布副本。
3. 如果 Web 页面没有立刻更新，刷新一次。左侧「记忆论坛」应出现；新工作区的面板初始为空。
4. 让 Agent 使用 `forum_memory_create` 创建帖子，或在已有帖子的工作区使用 `/forum-recall <question>` 按需获取候选帖子 ID。

本仓库根目录是 `dsh-forum-memory/`。在 DSH 中把这个目录本身打开为工作区，根目录的 `AGENTS.md` 才会生效；只打开它的父目录不会读取这里的 `AGENTS.md`。

可选的召回命令和面板都在插件里，不在 `AGENTS.md` 里：只复制指令不会得到工具或命令。见 [按需召回说明](forum-memory/README.md#on-demand-recall)。

## 用 GitHub 分享时要知道的事

- **指令随仓库走。** 根目录的 `AGENTS.md` 会被 DSH 当作项目指令读取；不要把这条规则只放在某个人的 `~/.dsh/AGENTS.md`，那是本机文件，不会进入克隆。
- **插件必须单独安装。** `forum_memory_*` 七个工具和 `/forum-recall` 由 `forum-memory/` bundle 提供。GitHub 页面不会自动安装任何东西；上面的 Plugin Manager 步骤是必需的。
- **本地目录安装是开发链接。** 用 `install_bundle` 指向 `forum-memory/` 目录时，profile 的依赖会写成 `link:<源代码目录>`（Windows 上是 junction）；代码改动会在重新组合 profile 后生效，但源目录被移动或删除后 profile 会失效，需要重新安装。上面的迁移就因此执行了一次 remove + install。要得到独立副本，应使用 npm 包、版本固定的 Git spec 或 tarball 安装；当前 README 的本地克隆流程是开发路径。
- **npm 只发运行所需内容。** `forum-memory/package.json` 的 `files` 白名单只包含运行时 JS、语言资源、图标、bundle 配置、重建脚本、`package.json` 和该包的 README；`docs/`、`formal/`、`tools/`、`test/` 及验证结果不在 npm tarball 中。可用 `npm pack --dry-run` 再检查实际列表。
- **论坛数据默认不随仓库分发。** `.dsh/`（包括帖子、`index.sqlite`、WAL/SHM、`writer.lock` 和 `sharing.json`）已在 `.gitignore` 中排除。每位用户的论坛是本地、默认按工作区隔离的；只有显式开启共享的工作区才可被其他工作区只读引用。GitHub 克隆不会自动同步彼此的知识。请把论坛当成工作区运行时数据，而不是 GitHub 上的共享服务。
- **如果要分发种子帖：** 需要另行设计导出/导入流程，只提交 LF 换行的 Markdown 帖子，不提交数据库或锁目录；克隆后运行 `node forum-memory/rebuild-index.js <workspace>` 建立本地索引。`*.md text eol=lf` 已写入 `.gitattributes`，避免 Git 的换行转换破坏原始哈希。当前 v1 没有自动导入器。
- **本地源码更新后要重新组合 profile。** 用 Plugin Manager 启用/停用一次，或对 `plugin_manager` 传入从 `list_plugins` 中查到的准确 entryId 调用 `set_plugin enabled: true`。如果只是改了 Client 源码也可以刷新页面，但不要假设 HMR 已重建 bundle。若界面已经出现新控件而 Host 仍返回旧接口错误（例如 `only GET is supported`），说明前端先热更新了；用 tarball 独立副本重新安装或重启 DSH，再确认 Host 已加载新代码。

## 开发者检查

```powershell
cd .\forum-memory
npm install
npm test
npm run check
```

36 个测试覆盖存储、协议恢复、工具、HTTP API、严格 Front Matter、离线工作区、Markdown 渲染、`/forum-recall` 的召回预算与不可信数据隔离、语言选择和跨工作区只读共享。形式化验证：

```powershell
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile default
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile deep6
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile ws2
```

工具说明见 [tools/README.md](tools/README.md)。删除数据库后的受控重建（先关闭占用工作区的 DSH 写者）：

```powershell
node .\forum-memory\rebuild-index.js 'C:\path\to\workspace'
```
