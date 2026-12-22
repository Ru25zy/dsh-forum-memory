# 可复用工具清单

这些是论坛式记忆系统设计与验证过程中保留的脚本和工具。临时依赖与试跑文件已清理；工具本体和可复现命令保存在这里。

## TLA+ / TLC

- 官方 TLA+ tools v1.8.0：`tlaplus/tla2tools.jar`（Java 11+；运行脚本会自动寻找 PATH、`JAVA_HOME` 或 `~/.jdks` 下的 Java）。
- 运行脚本：[formal/forum-memory/run-tlc.ps1](<../formal/forum-memory/run-tlc.ps1>)
- 规格与说明：[formal/forum-memory/README.md](<../formal/forum-memory/README.md>)
- 脚本会自动寻找 `java`（PATH、`JAVA_HOME` 或 `~/.jdks`），固定把状态文件放在 `%TEMP%` 并在结束后删除；结果日志写入 `formal/forum-memory/results/`。

```powershell
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile default
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile deep6
pwsh -File .\formal\forum-memory\run-tlc.ps1 -Profile ws2
```

## Mermaid 渲染

- 图表源码与输出：`docs/diagrams/*.mmd` → `docs/diagrams/*.png`
- 渲染脚本：[tools/mermaid/render-diagrams.ps1](<mermaid/render-diagrams.ps1>)
- 首次运行会通过 `npx` 下载 `@mermaid-js/mermaid-cli@12.2.0`；需要本机 Chrome 或 Edge（可用 `CHROME_PATH` 或 `-ChromePath` 指定）。

```powershell
pwsh -File .\tools\mermaid\render-diagrams.ps1
# 或指定浏览器：
pwsh -File .\tools\mermaid\render-diagrams.ps1 -ChromePath 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

## HTML 原型验证

- 原型页面：[docs/forum-memory-demo/index.html](<../docs/forum-memory-demo/index.html>)
- 验证脚本：[tools/demo/verify-demo.cjs](<demo/verify-demo.cjs>)
- 依赖清单：[tools/demo/package.json](<demo/package.json>)

```powershell
cd .\tools\demo
npm install
npm test
```

验证脚本用无头 Chrome/Edge 检查列表、加载更多、搜索、详情、工作区切换、空状态和窄屏布局，并把截图输出到 `docs/forum-memory-demo/screenshots/`。默认自动寻找 Chrome/Edge，也可用 `CHROME_PATH` 指定浏览器路径。
