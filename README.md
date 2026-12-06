# Paseo Token & Model Limits

A **[Paseo](https://paseo.sh)** plugin (`paseo-token-limits`) for tracking per-session, per-workspace, and per-project token usage, prompt cache hit rates, estimated equivalent API costs, and multi-account `5h` / `Weekly` quota rings with interactive trend curves.

> **Paseo Only:** Built for **[Paseo](https://paseo.sh) `>=0.19.1`** using `@getpaseo/plugin`. All data stays 100% local inside `<PASEO_HOME>/plugin-data/paseo-token-limits/` — zero external file reads, zero subprocesses, zero outbound network requests.

![Dashboard Preview](./assets/screenshot-dashboard-en.png)
![Detail Modal Preview](./assets/screenshot-modal-en.png)

## Features

- **Frameless Multi-Account Dual Quota Rings**
  - Renders side-by-side color-coded dual concentric rings directly in the composer toolbar: **outer ring = Weekly**, **inner ring = 5h**.
  - Automatically filters Paseo's usage reports against active available providers so unused built-in sources are hidden.
  - For Antigravity multi-account providers, displays **Gemini** on the ring by default and reveals both **Gemini** and **Claude & GPT** quota groups on click.
- **Quick Detail Modal & Interactive Trend Curves**
  - Clicking any account ring opens a content-fitted modal (press `Esc` or click outside to return immediately to your conversation).
  - 2×2 clickable KPI cards: **Token Usage**, **Prompt Cache Hits & Savings**, **Estimated API Cost**, and **Usage Trend (`5h` / `Weekly`)**.
  - Auto-scaled monotone cubic SVG curves across `5H`, `24H`, `7D`, and `30D` time ranges with multi-account overlay and tap-to-inspect crosshairs.
- **Wide Full-Screen Dashboard & Workspace Surfaces**
  - Full-width dashboard accessible from the sidebar footer, Command Center, or `/tokens` slash command.
  - Workspace / Explorer panel showing workspace totals, per-session breakdown, context window utilization, and related provider limits.
  - Sidebar workspace row badge showing accumulated token usage per workspace.
- **Bilingual UI (`en` & `zh-CN`) & Custom Account Colors**
  - Automatically follows Paseo's app language using `@getpaseo/plugin` runtime translations.
  - Deterministic per-account default colors with preset swatches and `#RRGGBB` overrides in **Settings → Plugins → Token & Limits**.
- **Local Persistent Ledger & History**
  - Listens to `agent.turn.after` and `agent.close.after` with turn-ID deduplication.
  - Atomically persists data under `<PASEO_HOME>/plugin-data/paseo-token-limits/` (`ledger.json` and `history.json`).

## Requirements

- **[Paseo](https://paseo.sh) `>=0.19.1`** with plugins enabled on the daemon.

## Installation

### Via Paseo App (Settings)

1. Open Paseo and go to **Settings → Plugins → Plugin source**.
2. Enter the repository URL or Git shorthand:
   - `https://github.com/meluon1/paseo-token-limits`
   - or `git:meluon1/paseo-token-limits`
3. Click **Install plugin**.

### Via Paseo CLI

```bash
paseo plugin install git:meluon1/paseo-token-limits
```

To update later:

```bash
paseo plugin update paseo-token-limits
```

## Privacy & Local Storage

- Makes **no outbound network requests** and sends no telemetry.
- Reads **no files outside Paseo** and spawns **no subprocesses**.
- Persists token counts and quota snapshots locally in `<PASEO_HOME>/plugin-data/paseo-token-limits/`.

## Development

```bash
npm install
npm run typecheck
```

## License

[MIT](./LICENSE)
