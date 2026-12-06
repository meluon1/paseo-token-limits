# Token 用量与模型额度

追踪每个 Paseo 会话、工作区与项目的 Token 消耗、Prompt Cache 缓存命中率及等效 API 费用估计，并在输入框工具栏中并排展示多账号彩色双同心额度环（外圈 Weekly，内圈 5h）与交互式趋势曲线。

## 工作原理

服务端通过 `agent.turn.after` 与 `agent.close.after` 钩子监听每次会话轮次完成，按 turn ID 自动去重，基于公开 API 参考价估算等效费用与缓存节省金额，并将累计账本持久化至 `<PASEO_HOME>/plugin-data/paseo-token-limits/ledger.json`。同时以 5 分钟分桶记录 Token/费用历史及各 Provider 额度快照至 `<PASEO_HOME>/plugin-data/paseo-token-limits/history.json`。额度查询自动与 Paseo 当前可用 Provider 取交集，隐藏未启用的内置来源。

## 配置说明

需要 Paseo 0.19.1 及以上版本并启用插件功能（支持 macOS、Linux、Windows）。多账号额度环自动读取守护进程上已启用的用量来源（如 Codex、Claude Code、多账号 Antigravity 等）。每个账号会自动分配稳定的默认配色，并可在「设置 > 插件 > Token & Limit」中按账号自由自定义颜色。

## 功能与边界

- 输入框工具栏无边框并排彩色双同心环（外圈为 Weekly 配额，内圈为 5h 配额；Antigravity 账号默认在环上显示 Gemini，点击后同时展示 Gemini 与 Claude / GPT 两组配额）。
- 点击任意圆圈弹出自适应高度详情弹窗，内置 2×2 可切换 KPI 卡片（Token 消耗、缓存命中、API 费用估计、Usage 趋势）与自适应缩放平滑 SVG 曲线（支持 `5H`、`24H`、`7D`、`30D` 及点击十字准线查看明细）。
- 宽幅全屏看板（侧边栏底部入口、Command Center、`/tokens` 斜杠命令）与工作区/资源管理器面板，提供项目排行、会话明细与多账号额度总览。
- 侧边栏工作区行内嵌 Token 累计徽章。
- 内置中英文双语界面（`en` / `zh-CN`），自动跟随 Paseo 客户端语言切换。
- 主机级设置项：按账号自定义颜色、切换剩余/已用百分比、选择点击圆圈打开弹窗或全屏看板、配置自动刷新间隔、开关界面挂载点以及清空本地账本。
- 所有数据完全保存在 `<PASEO_HOME>/plugin-data/paseo-token-limits/`，不读取 Paseo 以外的任何本机文件、不启动子进程、不发起任何外部网络请求。
