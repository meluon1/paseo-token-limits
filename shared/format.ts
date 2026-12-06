import type {
  LimitTone,
  ProviderLimitReport,
  ProviderLimitWindow,
  SessionTokenUsage,
} from "./contracts";

export function formatTokens(tokens: number | null | undefined): string {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(2)}B`;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 10_000) return `${(tokens / 1_000).toFixed(1)}k`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(2)}k`;
  return `${Math.round(tokens)}`;
}

export function formatExactTokens(tokens: number | null | undefined): string {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return "0";
  return Math.round(tokens).toLocaleString("en-US");
}

export function formatCostUsd(costUsd: number | null | undefined): string | null {
  if (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd <= 0) return null;
  if (costUsd < 0.01) return `$${costUsd.toFixed(4)}`;
  if (costUsd < 1) return `$${costUsd.toFixed(3)}`;
  if (costUsd < 100) return `$${costUsd.toFixed(2)}`;
  return `$${costUsd.toFixed(1)}`;
}

export function formatCostUsdAlways(costUsd: number | null | undefined): string {
  return formatCostUsd(costUsd) ?? "$0.00";
}

export function formatContextPct(
  used: number | null | undefined,
  max: number | null | undefined,
): number | null {
  if (
    typeof used !== "number" ||
    typeof max !== "number" ||
    !Number.isFinite(used) ||
    !Number.isFinite(max) ||
    max <= 0
  ) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((used / max) * 100)));
}

export function formatResetCountdown(
  iso: string | null | undefined,
  nowMs = Date.now(),
  locale = "en",
): string | null {
  if (!iso) return null;
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return null;
  const diffSec = Math.round((target - nowMs) / 1000);
  const isZh = locale.toLowerCase().startsWith("zh");
  if (diffSec <= 60) return isZh ? "即将重置" : "resets soon";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const suffix = isZh ? " 后重置" : "";
  const prefix = isZh ? "" : "resets in ";
  if (days > 0) return hours > 0 ? `${prefix}${days}d ${hours}h${suffix}` : `${prefix}${days}d${suffix}`;
  if (hours > 0) return minutes > 0 ? `${prefix}${hours}h ${minutes}m${suffix}` : `${prefix}${hours}h${suffix}`;
  return `${prefix}${minutes}m${suffix}`;
}

export function resolveWindowPercentages(window: ProviderLimitWindow): {
  remainingPct: number | null;
  usedPct: number | null;
} {
  const used =
    typeof window.usedPct === "number" && Number.isFinite(window.usedPct)
      ? Math.max(0, Math.min(100, window.usedPct))
      : typeof window.remainingPct === "number" && Number.isFinite(window.remainingPct)
        ? Math.max(0, Math.min(100, 100 - window.remainingPct))
        : null;
  const remaining =
    typeof window.remainingPct === "number" && Number.isFinite(window.remainingPct)
      ? Math.max(0, Math.min(100, window.remainingPct))
      : used !== null
        ? Math.max(0, Math.min(100, 100 - used))
        : null;
  return { remainingPct: remaining, usedPct: used };
}

export function resolveWindowTone(window: ProviderLimitWindow): LimitTone {
  const { remainingPct } = resolveWindowPercentages(window);
  if (remainingPct !== null) {
    if (remainingPct <= 10) return "danger";
    if (remainingPct <= 25) return "warning";
    return "ok";
  }
  return window.tone ?? "default";
}

export function formatWindowPct(
  window: ProviderLimitWindow,
  mode: "remaining" | "used",
  locale = "en",
): string | null {
  const { remainingPct, usedPct } = resolveWindowPercentages(window);
  const isZh = locale.toLowerCase().startsWith("zh");
  if (mode === "used") {
    return usedPct === null ? null : isZh ? `已用 ${Math.round(usedPct)}%` : `${Math.round(usedPct)}% used`;
  }
  return remainingPct === null ? null : isZh ? `余 ${Math.round(remainingPct)}%` : `${Math.round(remainingPct)}% left`;
}

export function formatShortWindowPct(
  window: ProviderLimitWindow,
  mode: "remaining" | "used",
): string | null {
  const { remainingPct, usedPct } = resolveWindowPercentages(window);
  if (mode === "used") {
    return usedPct === null ? null : `${Math.round(usedPct)}%`;
  }
  return remainingPct === null ? null : `${Math.round(remainingPct)}%`;
}

export function shortModelName(model: string | null | undefined, provider?: string | null): string {
  const raw = (model ?? "").trim();
  if (!raw) {
    return shortProviderName(provider);
  }
  const lower = raw.toLowerCase();
  if (lower.includes("gemini-3") && lower.includes("pro")) return "G3 Pro";
  if (lower.includes("gemini-3") && lower.includes("flash")) return "G3 Flash";
  if (lower.includes("gemini-2.5") && lower.includes("pro")) return "G2.5 Pro";
  if (lower.includes("gemini-2.5") && lower.includes("flash")) return "G2.5 Flash";
  if (lower.includes("claude") && lower.includes("opus")) return "Opus";
  if (lower.includes("claude") && lower.includes("sonnet")) return "Sonnet";
  if (lower.includes("claude") && lower.includes("haiku")) return "Haiku";
  if (lower.startsWith("gpt-")) return raw.toUpperCase().replace(/^GPT-/, "GPT-").slice(0, 14);
  if (raw.length <= 14) return raw;
  return `${raw.slice(0, 12)}…`;
}

export function shortProviderName(provider: string | null | undefined): string {
  const raw = (provider ?? "").trim();
  if (!raw) return "Model";
  const agyMatch = /^paseo-antigravity-multi-(.+)$/i.exec(raw);
  if (agyMatch) return `AGY(${agyMatch[1]})`;
  if (/^paseo-antigravity-multi$/i.test(raw)) return "AGY";
  if (/^antigravity$/i.test(raw)) return "AGY";
  if (/^codex$/i.test(raw)) return "Codex";
  if (/^claude$/i.test(raw)) return "Claude";
  if (/^cursor$/i.test(raw)) return "Cursor";
  return raw.slice(0, 14);
}

export function isAntigravityProvider(providerId: string | null | undefined): boolean {
  const raw = (providerId ?? "").toLowerCase();
  return raw.includes("antigravity");
}

export function effectiveSessionTokens(
  session: Pick<SessionTokenUsage, "totalTokens" | "contextWindowUsedTokens"> | null | undefined,
): number {
  if (!session) return 0;
  if (session.totalTokens > 0) return session.totalTokens;
  if (typeof session.contextWindowUsedTokens === "number" && session.contextWindowUsedTokens > 0) {
    return session.contextWindowUsedTokens;
  }
  return 0;
}

export interface MatchedModelLimit {
  providerReport: ProviderLimitReport | null;
  matchedWindows: ProviderLimitWindow[];
  allProviderWindows: ProviderLimitWindow[];
  primaryWindow: ProviderLimitWindow | null;
  tone: LimitTone;
  remainingPct: number | null;
  usedPct: number | null;
}

export interface DualRingState {
  outerPct: number | null;
  innerPct: number | null;
  outerTone: LimitTone;
  innerTone: LimitTone;
  outerLabel: string;
  innerLabel: string;
  outerWindow: ProviderLimitWindow | null;
  innerWindow: ProviderLimitWindow | null;
  providerReport: ProviderLimitReport | null;
  accentColor: string | null;
  groupTitle: string;
}

export interface ProviderWindowGroup {
  id: "gemini" | "3p" | "default";
  title: string;
  windows: ProviderLimitWindow[];
  dualRing: DualRingState;
}

function modelFamilyHints(model: string | null | undefined): "gemini" | "third_party" | null {
  const lower = (model ?? "").toLowerCase();
  if (!lower) return null;
  if (lower.includes("gemini")) {
    return "gemini";
  }
  if (
    lower.includes("claude") ||
    lower.includes("sonnet") ||
    lower.includes("opus") ||
    lower.includes("haiku") ||
    lower.includes("gpt") ||
    /\bo[134]\b/.test(lower)
  ) {
    return "third_party";
  }
  return null;
}

export function windowMatchesFamily(
  window: ProviderLimitWindow,
  family: "gemini" | "third_party",
): boolean {
  const hay = `${window.id} ${window.label} ${window.shortLabel ?? ""}`.toLowerCase();
  if (family === "gemini") {
    return hay.includes("gemini");
  }
  return (
    hay.includes("claude") ||
    hay.includes("gpt") ||
    hay.includes("3p") ||
    hay.includes("openai")
  );
}

export function isShortPeriodWindow(window: ProviderLimitWindow): boolean {
  if (
    typeof window.durationSeconds === "number" &&
    window.durationSeconds > 0 &&
    window.durationSeconds <= 24 * 3600
  ) {
    return true;
  }
  const hay = `${window.id} ${window.label} ${window.shortLabel ?? ""}`.toLowerCase();
  return (
    hay.includes("5h") ||
    hay.includes("five_hour") ||
    hay.includes("session") ||
    hay.includes("hourly") ||
    hay.includes("daily")
  );
}

function isLongPeriodWindow(window: ProviderLimitWindow): boolean {
  if (typeof window.durationSeconds === "number" && window.durationSeconds > 24 * 3600) {
    return true;
  }
  const hay = `${window.id} ${window.label} ${window.shortLabel ?? ""}`.toLowerCase();
  return hay.includes("week") || hay.includes("wk") || hay.includes("month") || hay.includes("total");
}

function pickPrimaryWindow(windows: readonly ProviderLimitWindow[]): ProviderLimitWindow | null {
  const scored = windows.filter((w) => resolveWindowPercentages(w).remainingPct !== null);
  if (scored.length === 0) return windows[0] ?? null;

  const tightest = scored.reduce((best, candidate) => {
    const bestRem = resolveWindowPercentages(best).remainingPct ?? 100;
    const candRem = resolveWindowPercentages(candidate).remainingPct ?? 100;
    return candRem < bestRem ? candidate : best;
  });
  const tightestRem = resolveWindowPercentages(tightest).remainingPct ?? 100;
  if (tightestRem <= 25) return tightest;

  const shortWin = scored.find(isShortPeriodWindow);
  if (shortWin) return shortWin;

  const summaryWin = scored.find((w) => w.summary);
  if (summaryWin) return summaryWin;

  return tightest;
}

export function findProviderReport(
  providers: readonly ProviderLimitReport[],
  providerId: string | null | undefined,
): ProviderLimitReport | null {
  const target = (providerId ?? "").trim().toLowerCase();
  if (!target) return null;

  const exact = providers.find((p) => p.providerId.toLowerCase() === target);
  if (exact) return exact;

  const suffixMatch = providers.find((p) => {
    const pid = p.providerId.toLowerCase();
    const dname = p.displayName.toLowerCase();
    return target.startsWith(`${pid}-`) && dname.includes(target.slice(pid.length + 1));
  });
  if (suffixMatch) return suffixMatch;

  const prefixMatch = providers.find((p) => {
    const pid = p.providerId.toLowerCase();
    return (
      target.startsWith(`${pid}-`) ||
      target.startsWith(`${pid}:`) ||
      pid.startsWith(`${target}-`)
    );
  });
  if (prefixMatch) return prefixMatch;

  return null;
}

/**
 * Outer ring = Weekly (long period), Inner ring = 5h / Session (short period).
 */
export function pickOuterAndInnerWindows(windows: readonly ProviderLimitWindow[]): {
  outerWindow: ProviderLimitWindow | null;
  innerWindow: ProviderLimitWindow | null;
} {
  const usable = windows.filter((w) => !/code.?review/i.test(`${w.id} ${w.label}`));
  const list = usable.length > 0 ? usable : windows;
  if (list.length === 0) return { outerWindow: null, innerWindow: null };

  const longWin = list.find(isLongPeriodWindow) ?? null;
  const shortWin = list.find((w) => w !== longWin && isShortPeriodWindow(w)) ?? null;

  const outerWindow = longWin ?? list[0] ?? null;
  const innerWindow = shortWin ?? list.find((w) => w !== outerWindow) ?? null;

  return { outerWindow, innerWindow };
}

export function buildDualRingFromWindows(input: {
  windows: readonly ProviderLimitWindow[];
  providerReport: ProviderLimitReport | null;
  groupTitle: string;
  displayMode: "remaining" | "used";
}): DualRingState {
  const { outerWindow, innerWindow } = pickOuterAndInnerWindows(input.windows);
  const outerPcts = outerWindow ? resolveWindowPercentages(outerWindow) : null;
  const innerPcts = innerWindow ? resolveWindowPercentages(innerWindow) : null;

  const outerPct = outerPcts
    ? input.displayMode === "used"
      ? outerPcts.usedPct
      : outerPcts.remainingPct
    : null;
  const innerPct = innerPcts
    ? input.displayMode === "used"
      ? innerPcts.usedPct
      : innerPcts.remainingPct
    : null;

  return {
    outerPct,
    innerPct,
    outerTone: outerWindow ? resolveWindowTone(outerWindow) : "default",
    innerTone: innerWindow ? resolveWindowTone(innerWindow) : "default",
    outerLabel: outerWindow?.shortLabel || outerWindow?.label || "Weekly",
    innerLabel: innerWindow?.shortLabel || innerWindow?.label || "5h",
    outerWindow,
    innerWindow,
    providerReport: input.providerReport,
    accentColor: input.providerReport?.accentColor ?? null,
    groupTitle: input.groupTitle,
  };
}

export function splitProviderWindowGroups(
  report: ProviderLimitReport | null,
  displayMode: "remaining" | "used",
): ProviderWindowGroup[] {
  if (!report || report.windows.length === 0) return [];
  const geminiWindows = report.windows.filter((w) => windowMatchesFamily(w, "gemini"));
  const thirdPartyWindows = report.windows.filter((w) => windowMatchesFamily(w, "third_party"));

  if (geminiWindows.length > 0 && thirdPartyWindows.length > 0) {
    return [
      {
        id: "gemini",
        title: "Gemini",
        windows: geminiWindows,
        dualRing: buildDualRingFromWindows({
          windows: geminiWindows,
          providerReport: report,
          groupTitle: "Gemini",
          displayMode,
        }),
      },
      {
        id: "3p",
        title: "Claude & GPT",
        windows: thirdPartyWindows,
        dualRing: buildDualRingFromWindows({
          windows: thirdPartyWindows,
          providerReport: report,
          groupTitle: "Claude & GPT",
          displayMode,
        }),
      },
    ];
  }

  return [
    {
      id: "default",
      title: report.displayName,
      windows: report.windows,
      dualRing: buildDualRingFromWindows({
        windows: report.windows,
        providerReport: report,
        groupTitle: report.displayName,
        displayMode,
      }),
    },
  ];
}

/**
 * Resolves the dual concentric ring state for an account in the composer toolbar.
 * Outer ring = Weekly (long period), inner ring = 5h (short period).
 * For Antigravity providers, defaults to Gemini on the ring while clicking opens
 * both Gemini and Claude & GPT groups along with full trend curves.
 */
export function resolveDualRingState(input: {
  providers: readonly ProviderLimitReport[];
  providerId: string | null | undefined;
  modelId?: string | null;
  displayMode: "remaining" | "used";
  preferGeminiOnAntigravity?: boolean;
}): DualRingState {
  const report =
    findProviderReport(input.providers, input.providerId) ??
    input.providers.find((p) => p.status === "available" && p.windows.length > 0) ??
    null;

  if (!report || report.status !== "available" || report.windows.length === 0) {
    return {
      outerPct: null,
      innerPct: null,
      outerTone: report?.status === "error" ? "danger" : "default",
      innerTone: "default",
      outerLabel: "Weekly",
      innerLabel: "5h",
      outerWindow: null,
      innerWindow: null,
      providerReport: report,
      accentColor: report?.accentColor ?? null,
      groupTitle: report?.displayName ?? shortProviderName(input.providerId),
    };
  }

  const groups = splitProviderWindowGroups(report, input.displayMode);
  if (groups.length > 1) {
    if (input.preferGeminiOnAntigravity !== false && isAntigravityProvider(report.providerId)) {
      const gemini = groups.find((g) => g.id === "gemini");
      if (gemini) return gemini.dualRing;
    }
    const family = modelFamilyHints(input.modelId);
    if (family === "third_party") {
      const tp = groups.find((g) => g.id === "3p");
      if (tp) return tp.dualRing;
    }
    const gemini = groups.find((g) => g.id === "gemini");
    if (gemini) return gemini.dualRing;
  }

  return (
    groups[0]?.dualRing ??
    buildDualRingFromWindows({
      windows: report.windows,
      providerReport: report,
      groupTitle: report.displayName,
      displayMode: input.displayMode,
    })
  );
}

export function matchModelLimit(
  providers: readonly ProviderLimitReport[],
  providerId: string | null | undefined,
  modelId: string | null | undefined,
): MatchedModelLimit {
  const report = findProviderReport(providers, providerId);
  if (!report || report.status !== "available" || report.windows.length === 0) {
    return {
      providerReport: report,
      matchedWindows: [],
      allProviderWindows: report?.windows ?? [],
      primaryWindow: null,
      tone: report?.status === "error" ? "danger" : "default",
      remainingPct: null,
      usedPct: null,
    };
  }

  const allWindows = report.windows;
  const family = modelFamilyHints(modelId);
  let matched = allWindows;

  if (family) {
    const familyFiltered = allWindows.filter((w) => windowMatchesFamily(w, family));
    if (familyFiltered.length > 0) {
      matched = familyFiltered;
    }
  }

  const nonReview = matched.filter((w) => !/code.?review/i.test(`${w.id} ${w.label}`));
  if (nonReview.length > 0) {
    matched = nonReview;
  }

  const primary = pickPrimaryWindow(matched);
  const { remainingPct, usedPct } = primary
    ? resolveWindowPercentages(primary)
    : { remainingPct: null, usedPct: null };
  const tone = primary ? resolveWindowTone(primary) : "default";

  return {
    providerReport: report,
    matchedWindows: matched,
    allProviderWindows: allWindows,
    primaryWindow: primary,
    tone,
    remainingPct,
    usedPct,
  };
}
