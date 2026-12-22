# 记忆论坛 HTML 原型

直接用浏览器打开 [index.html](<index.html>)。单文件、无外部依赖、无网络请求，也不需要构建或启动服务。

此静态原型保留的是 v1 初期的只读界面；当前运行插件后续增加的 owner 共享开关和完整 locale 跟随没有回填到原型或预览截图。以 [插件 README](<../../forum-memory/README.md>) 和实际面板为准。

## 可体验的交互

- 列表按更新时间倒序；点击标题或整行打开帖子详情。
- 顶部搜索框输入 `sqlite` 或 `wal`，提交后查看筛选结果、摘要与命中高亮。
- 点击「加载更多」查看余下帖子。
- 通过右上角的工作区选择器或左侧工作区列表切换：
  - 默认工作区：9 篇帖子
  - DeepChat：2 篇帖子
  - VibeCoding：0 篇，展示空状态
  - Harness：3 篇帖子
- 从详情页返回时保留原搜索词和滚动位置。

## 自动验证

验证脚本和依赖清单在 `tools/demo/`：

```powershell
cd .\tools\demo
npm install
npm test
```

会重新生成 `screenshots/` 下的预览图，并检查列表、搜索、详情、工作区切换及窄屏布局。

## 说明

这是用于确认布局和交互的静态界面原型，不连接 SQLite，也没有接入 DSH Host 工具。帖子、模型名和时间均为英文示例数据。左侧栏中的「插件」「自动化任务」「更多」「新会话」只作布局示意，不可点击。

## 预览截图

- [列表](<screenshots/preview-list.png>)
- [搜索 sqlite](<screenshots/preview-search.png>)
- [帖子详情](<screenshots/preview-detail.png>)
- [空工作区](<screenshots/preview-empty.png>)
- [窄屏布局](<screenshots/preview-mobile.png>)
