# Token & Model Limits

Tracks token usage, prompt cache hit rates, and estimated equivalent API costs for every Paseo session, workspace, and project, and displays side-by-side color-coded dual concentric quota rings (outer Weekly, inner 5h) in the composer toolbar with interactive trend curves.

## How it works

The server runtime listens to agent turn completions via `agent.turn.after` and `agent.close.after`, deduplicates by turn ID, estimates equivalent API costs and prompt cache savings using public list-price reference rates, and persists per-session totals in `<PASEO_HOME>/plugin-data/paseo-token-limits/ledger.json`. It also records 5-minute token/cost buckets and periodic provider quota snapshots in `<PASEO_HOME>/plugin-data/paseo-token-limits/history.json`. Active provider quota reports are filtered against Paseo's available providers so unused built-in usage sources are hidden.

## Setup

Requires Paseo 0.19.1 or later with plugins enabled on macOS, Linux, or Windows. Quota rings read from active usage sources registered on the daemon (such as Codex, Claude Code, or multi-account Antigravity providers). Each account receives a deterministic default accent color that can be customized per account under Settings > Plugins > Token & Limits.

## Capabilities and limits

- Frameless side-by-side color-coded dual rings in the composer toolbar (outer ring for Weekly quota, inner ring for 5h quota; Antigravity accounts default to Gemini in the ring and show both Gemini and Claude/GPT on click).
- Clickable detail modal with 2x2 KPI cards (Token usage, Cache hit rate and savings, Estimated API cost, and Usage trend) and auto-scaled monotone SVG curves across `5H`, `24H`, `7D`, and `30D` ranges with tap-to-inspect crosshairs.
- Full-screen dashboard (sidebar footer, Command Center, and `/tokens` slash command) and workspace/Explorer panel showing project totals, session breakdowns, and multi-account quota grids.
- Sidebar workspace row badge showing accumulated token usage per workspace.
- Bilingual UI following Paseo's app language (`en` and `zh-CN`).
- Host-scoped settings to customize per-account colors, switch remaining vs used percentages, choose modal vs dashboard on ring click, configure auto-refresh interval, toggle surfaces, or clear the local ledger.
- All data stays local inside `<PASEO_HOME>/plugin-data/paseo-token-limits/`. This plugin reads no files outside Paseo, runs no subprocesses, and makes no outbound network requests.
