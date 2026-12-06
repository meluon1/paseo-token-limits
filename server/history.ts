import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import type {
  AccountCurveSeries,
  CurveRange,
  ProviderLimitReport,
  SessionTokenUsage,
  TokenCurvePoint,
  UsageCurvePoint,
  UsageCurves,
} from "../shared/contracts";
import {
  findProviderReport,
  pickOuterAndInnerWindows,
  resolveWindowPercentages,
  shortProviderName,
  splitProviderWindowGroups,
} from "../shared/format";

const tokenBucketEntrySchema = z.object({
  hourKey: z.string(), // YYYY-MM-DDTHH or YYYY-MM-DDTHH:MM (5-min UTC slot)
  ts: z.string(),
  agentId: z.string(),
  projectId: z.string().nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  estimatedApiCostUsd: z.number(),
});

const usageSampleWindowSchema = z.object({
  remainingPct: z.number().nullable(),
  usedPct: z.number().nullable(),
});

const usageSampleSchema = z.object({
  ts: z.string(),
  providers: z.record(z.string(), z.record(z.string(), usageSampleWindowSchema)),
});

const historyFileSchema = z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  tokenBuckets: z.array(tokenBucketEntrySchema),
  usageSamples: z.array(usageSampleSchema),
});

type TokenBucketEntry = z.infer<typeof tokenBucketEntrySchema>;
type UsageSample = z.infer<typeof usageSampleSchema>;

const MAX_RETENTION_MS = 32 * 86400 * 1000;
const MIN_USAGE_SAMPLE_INTERVAL_MS = 5 * 60 * 1000;
const MAX_USAGE_SAMPLES = 4000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function toUtcFiveMinKey(ms: number): string {
  const d = new Date(ms);
  const min5 = Math.floor(d.getUTCMinutes() / 5) * 5;
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(min5)}`;
}

function toLocalTimeLabel(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function toLocalHourLabel(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:00`;
}

function toLocalDayLabel(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function shortAccountName(providerId: string): string {
  const agy = /^paseo-antigravity-multi-(.+)$/i.exec(providerId);
  if (agy?.[1]) return agy[1];
  if (/^codex$/i.test(providerId)) return "codex";
  return shortProviderName(providerId);
}

export function defaultHistoryPath(): string {
  const paseoHome = process.env.PASEO_HOME?.trim() || path.join(homedir(), ".paseo");
  return path.join(paseoHome, "plugin-data", "paseo-token-limits", "history.json");
}

function resolveProviderWindowsForGroup(
  provider: ProviderLimitReport,
  group: "auto" | "gemini" | "3p",
) {
  const groups = splitProviderWindowGroups(provider, "remaining");
  const chosenGroup =
    group === "gemini"
      ? (groups.find((g) => g.id === "gemini") ?? groups[0])
      : group === "3p"
        ? (groups.find((g) => g.id === "3p") ?? groups[0])
        : (groups.find((g) => g.id === "gemini") ?? groups[0]);
  const windows = chosenGroup?.windows ?? provider.windows;
  return pickOuterAndInnerWindows(windows);
}

export class UsageHistoryStore {
  private readonly filePath: string;
  private tokenBuckets = new Map<string, TokenBucketEntry>();
  private usageSamples: UsageSample[] = [];
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(filePath = defaultHistoryPath()) {
    this.filePath = filePath;
    this.load();
  }

  private load(): void {
    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = historyFileSchema.parse(JSON.parse(raw));
      this.tokenBuckets.clear();
      for (const entry of parsed.tokenBuckets) {
        this.tokenBuckets.set(`${entry.hourKey}::${entry.agentId}`, entry);
      }
      this.usageSamples = parsed.usageSamples;
    } catch {
      // Fresh history store.
    }
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushSync();
    }, 400);
  }

  flushSync(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.dirty) return;
    try {
      this.prune();
      const dir = path.dirname(this.filePath);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const payload = {
        version: 1 as const,
        updatedAt: new Date().toISOString(),
        tokenBuckets: [...this.tokenBuckets.values()],
        usageSamples: this.usageSamples,
      };
      const tmp = `${this.filePath}.${randomUUID()}.tmp`;
      writeFileSync(tmp, JSON.stringify(payload) + "\n", { mode: 0o600, flush: true });
      renameSync(tmp, this.filePath);
      this.dirty = false;
    } catch (error) {
      console.error("[paseo-token-limits] Failed to persist usage history:", error);
    }
  }

  private prune(): void {
    const cutoff = Date.now() - MAX_RETENTION_MS;
    for (const [key, entry] of this.tokenBuckets.entries()) {
      const ms = Date.parse(entry.ts);
      if (Number.isFinite(ms) && ms < cutoff) {
        this.tokenBuckets.delete(key);
      }
    }
    this.usageSamples = this.usageSamples
      .filter((s) => {
        const ms = Date.parse(s.ts);
        return Number.isFinite(ms) && ms >= cutoff;
      })
      .slice(-MAX_USAGE_SAMPLES);
  }

  recordTokenDelta(input: {
    ts?: string;
    agentId: string;
    projectId: string | null;
    provider: string;
    model: string | null;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedApiCostUsd: number;
  }): void {
    if (
      input.totalTokens <= 0 &&
      input.inputTokens <= 0 &&
      input.cachedInputTokens <= 0 &&
      input.outputTokens <= 0 &&
      input.estimatedApiCostUsd <= 0
    ) {
      return;
    }
    const parsedMs = input.ts ? Date.parse(input.ts) : Date.now();
    const ms = Number.isFinite(parsedMs) ? parsedMs : Date.now();
    const slotKey = toUtcFiveMinKey(ms);
    const key = `${slotKey}::${input.agentId}`;
    const existing = this.tokenBuckets.get(key);
    if (!existing) {
      this.tokenBuckets.set(key, {
        hourKey: slotKey,
        ts: new Date(ms).toISOString(),
        agentId: input.agentId,
        projectId: input.projectId,
        provider: input.provider,
        model: input.model,
        inputTokens: input.inputTokens,
        cachedInputTokens: input.cachedInputTokens,
        outputTokens: input.outputTokens,
        totalTokens: input.totalTokens,
        estimatedApiCostUsd: input.estimatedApiCostUsd,
      });
    } else {
      existing.inputTokens += input.inputTokens;
      existing.cachedInputTokens += input.cachedInputTokens;
      existing.outputTokens += input.outputTokens;
      existing.totalTokens += input.totalTokens;
      existing.estimatedApiCostUsd += input.estimatedApiCostUsd;
      if (input.projectId) existing.projectId = input.projectId;
      if (input.model) existing.model = input.model;
      existing.ts = new Date(ms).toISOString();
    }
    this.scheduleSave();
  }

  seedFromSessionsIfEmpty(sessions: readonly SessionTokenUsage[]): void {
    if (this.tokenBuckets.size > 0) return;
    let seeded = 0;
    for (const s of sessions) {
      const effectiveTok = s.totalTokens > 0 ? s.totalTokens : (s.contextWindowUsedTokens ?? 0);
      if (effectiveTok <= 0 && s.estimatedApiCostUsd <= 0) continue;
      const effectiveInput = s.inputTokens > 0 ? s.inputTokens : (s.contextWindowUsedTokens ?? 0);
      this.recordTokenDelta({
        ts: s.updatedAt,
        agentId: s.agentId,
        projectId: s.projectId,
        provider: s.provider,
        model: s.model,
        inputTokens: effectiveInput,
        cachedInputTokens: s.cachedInputTokens,
        outputTokens: s.outputTokens,
        totalTokens: effectiveTok,
        estimatedApiCostUsd: s.estimatedApiCostUsd,
      });
      seeded += 1;
    }
    if (seeded > 0) {
      this.flushSync();
    }
  }

  recordUsageSnapshot(providers: readonly ProviderLimitReport[], fetchedAt?: string): void {
    const available = providers.filter((p) => p.status === "available" && p.windows.length > 0);
    if (available.length === 0) return;

    const nowMs =
      fetchedAt && Number.isFinite(Date.parse(fetchedAt)) ? Date.parse(fetchedAt) : Date.now();
    const map: Record<
      string,
      Record<string, { remainingPct: number | null; usedPct: number | null }>
    > = {};
    for (const p of available) {
      const winMap: Record<string, { remainingPct: number | null; usedPct: number | null }> = {};
      for (const w of p.windows) {
        const { remainingPct, usedPct } = resolveWindowPercentages(w);
        winMap[w.id] = {
          remainingPct: remainingPct === null ? null : Math.round(remainingPct * 10) / 10,
          usedPct: usedPct === null ? null : Math.round(usedPct * 10) / 10,
        };
      }
      map[p.providerId] = winMap;
    }

    const last = this.usageSamples[this.usageSamples.length - 1];
    if (last) {
      const lastMs = Date.parse(last.ts);
      const elapsed = Number.isFinite(lastMs) ? nowMs - lastMs : Infinity;
      const changedSignificantly = this.hasSignificantChange(last.providers, map);
      if (elapsed < MIN_USAGE_SAMPLE_INTERVAL_MS && !changedSignificantly) {
        return;
      }
    }

    this.usageSamples.push({
      ts: new Date(nowMs).toISOString(),
      providers: map,
    });
    if (this.usageSamples.length > MAX_USAGE_SAMPLES) {
      this.usageSamples = this.usageSamples.slice(-MAX_USAGE_SAMPLES);
    }
    this.scheduleSave();
  }

  private hasSignificantChange(
    prev: UsageSample["providers"],
    next: UsageSample["providers"],
  ): boolean {
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    if (prevKeys.length !== nextKeys.length) return true;
    for (const pid of nextKeys) {
      const pPrev = prev[pid];
      const pNext = next[pid];
      if (!pPrev) return true;
      for (const wid of Object.keys(pNext)) {
        const wPrev = pPrev[wid];
        const wNext = pNext[wid];
        if (!wPrev) return true;
        if (
          typeof wPrev.remainingPct === "number" &&
          typeof wNext.remainingPct === "number" &&
          Math.abs(wPrev.remainingPct - wNext.remainingPct) >= 0.5
        ) {
          return true;
        }
      }
    }
    return false;
  }

  buildCurves(input: {
    range: CurveRange;
    scope: "all" | "project" | "session";
    projectId?: string;
    agentId?: string;
    providerId?: string;
    group: "auto" | "gemini" | "3p";
    liveProviders: readonly ProviderLimitReport[];
  }): UsageCurves {
    const nowMs = Date.now();
    const slots: Array<{
      startMs: number;
      endMs: number;
      point: TokenCurvePoint;
    }> = [];

    if (input.range === "5h") {
      // 20 buckets of 15 minutes each = crisp 5-hour live curve
      const stepMs = 15 * 60 * 1000;
      const alignedEnd = Math.floor(nowMs / stepMs) * stepMs;
      const count = 20;
      for (let i = count - 1; i >= 0; i -= 1) {
        const startMs = alignedEnd - i * stepMs;
        slots.push({
          startMs,
          endMs: startMs + stepMs,
          point: {
            ts: new Date(startMs).toISOString(),
            label: toLocalTimeLabel(startMs),
            inputTokens: 0,
            cachedInputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            estimatedApiCostUsd: 0,
          },
        });
      }
    } else if (input.range === "24h") {
      const stepMs = 3600 * 1000;
      const d = new Date(nowMs);
      d.setMinutes(0, 0, 0);
      const alignedEnd = d.getTime();
      const count = 24;
      for (let i = count - 1; i >= 0; i -= 1) {
        const startMs = alignedEnd - i * stepMs;
        slots.push({
          startMs,
          endMs: startMs + stepMs,
          point: {
            ts: new Date(startMs).toISOString(),
            label: toLocalHourLabel(startMs),
            inputTokens: 0,
            cachedInputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            estimatedApiCostUsd: 0,
          },
        });
      }
    } else {
      const stepMs = 86400 * 1000;
      const d = new Date(nowMs);
      d.setHours(0, 0, 0, 0);
      const alignedEnd = d.getTime();
      const count = input.range === "7d" ? 7 : 30;
      for (let i = count - 1; i >= 0; i -= 1) {
        const startMs = alignedEnd - i * stepMs;
        slots.push({
          startMs,
          endMs: startMs + stepMs,
          point: {
            ts: new Date(startMs).toISOString(),
            label: toLocalDayLabel(startMs),
            inputTokens: 0,
            cachedInputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            estimatedApiCostUsd: 0,
          },
        });
      }
    }

    const findSlotIndex = (ms: number): number => {
      if (slots.length === 0) return -1;
      const firstStart = slots[0]!.startMs;
      const lastEnd = slots[slots.length - 1]!.endMs;
      if (ms < firstStart || ms >= lastEnd) return -1;
      const step = slots[0]!.endMs - slots[0]!.startMs;
      const idx = Math.floor((ms - firstStart) / step);
      return idx >= 0 && idx < slots.length ? idx : -1;
    };

    // Per-account token & cost arrays
    const availableProviders = input.liveProviders.filter(
      (p) => p.status === "available" && p.windows.length > 0,
    );
    const accTokens = new Map<string, number[]>();
    const accCosts = new Map<string, number[]>();
    for (const p of availableProviders) {
      accTokens.set(p.providerId.toLowerCase(), new Array<number>(slots.length).fill(0));
      accCosts.set(p.providerId.toLowerCase(), new Array<number>(slots.length).fill(0));
    }

    // Aggregate matching token buckets into slots (by exact timestamp!)
    for (const entry of this.tokenBuckets.values()) {
      if (input.scope === "session" && input.agentId && entry.agentId !== input.agentId) {
        continue;
      }
      if (input.scope === "project" && input.projectId && entry.projectId !== input.projectId) {
        continue;
      }

      const ms = Date.parse(entry.ts);
      if (!Number.isFinite(ms)) continue;
      const idx = findSlotIndex(ms);
      if (idx < 0) continue;

      const ep = entry.provider.toLowerCase();
      const accTokArr = accTokens.get(ep);
      const accCostArr = accCosts.get(ep);
      if (accTokArr && accCostArr) {
        accTokArr[idx] = (accTokArr[idx] ?? 0) + entry.totalTokens;
        accCostArr[idx] = (accCostArr[idx] ?? 0) + entry.estimatedApiCostUsd;
      }

      if (input.providerId && input.providerId !== "all") {
        const target = input.providerId.toLowerCase();
        if (ep !== target && !ep.startsWith(`${target}-`)) {
          continue;
        }
      }

      const slot = slots[idx]!.point;
      slot.inputTokens += entry.inputTokens;
      slot.cachedInputTokens += entry.cachedInputTokens;
      slot.outputTokens += entry.outputTokens;
      slot.totalTokens += entry.totalTokens;
      slot.estimatedApiCostUsd += entry.estimatedApiCostUsd;
    }

    const tokenPoints = slots.map((s) => ({
      ...s.point,
      estimatedApiCostUsd: Math.round(s.point.estimatedApiCostUsd * 10000) / 10000,
    }));

    let rangeTokens = 0;
    let rangeInputTokens = 0;
    let rangeCachedTokens = 0;
    let rangeOutputTokens = 0;
    let rangeEstimatedApiCostUsd = 0;
    for (const pt of tokenPoints) {
      rangeTokens += pt.totalTokens;
      rangeInputTokens += pt.inputTokens;
      rangeCachedTokens += pt.cachedInputTokens;
      rangeOutputTokens += pt.outputTokens;
      rangeEstimatedApiCostUsd += pt.estimatedApiCostUsd;
    }

    // Helper to build carried-forward 5h & Weekly usage arrays for any provider
    const buildProviderUsageArrays = (provider: ProviderLimitReport) => {
      const { outerWindow, innerWindow } = resolveProviderWindowsForGroup(provider, input.group);
      const outerId = outerWindow?.id ?? null;
      const innerId = innerWindow?.id ?? null;
      const liveOuter = outerWindow ? resolveWindowPercentages(outerWindow).remainingPct : null;
      const liveInner = innerWindow ? resolveWindowPercentages(innerWindow).remainingPct : null;

      const outerArr = new Array<number | null>(slots.length).fill(null);
      const innerArr = new Array<number | null>(slots.length).fill(null);

      for (const sample of this.usageSamples) {
        const sMs = Date.parse(sample.ts);
        if (!Number.isFinite(sMs)) continue;
        const idx = findSlotIndex(sMs);
        if (idx < 0) continue;
        const pMap = sample.providers[provider.providerId];
        if (!pMap) continue;
        if (outerId && pMap[outerId]) outerArr[idx] = pMap[outerId].remainingPct;
        if (innerId && pMap[innerId]) innerArr[idx] = pMap[innerId].remainingPct;
      }

      // Always anchor the latest slot to live values
      if (slots.length > 0) {
        const lastIdx = slots.length - 1;
        if (outerArr[lastIdx] === null && liveOuter !== null) {
          outerArr[lastIdx] = Math.round(liveOuter * 10) / 10;
        }
        if (innerArr[lastIdx] === null && liveInner !== null) {
          innerArr[lastIdx] = Math.round(liveInner * 10) / 10;
        }
      }

      // Forward-fill between samples so lines connect smoothly
      let prevO: number | null = null;
      let prevI: number | null = null;
      for (let i = 0; i < slots.length; i += 1) {
        if (outerArr[i] !== null) prevO = outerArr[i]!;
        else if (prevO !== null) outerArr[i] = prevO;

        if (innerArr[i] !== null) prevI = innerArr[i]!;
        else if (prevI !== null) innerArr[i] = prevI;
      }

      return {
        outerArr,
        innerArr,
        outerLabel: outerWindow?.shortLabel || outerWindow?.label || "Weekly",
        innerLabel: innerWindow?.shortLabel || innerWindow?.label || "5h",
        liveOuter: liveOuter === null ? null : Math.round(liveOuter * 10) / 10,
        liveInner: liveInner === null ? null : Math.round(liveInner * 10) / 10,
      };
    };

    const accountSeries: AccountCurveSeries[] = availableProviders.map((prov) => {
      const pidLower = prov.providerId.toLowerCase();
      const usage = buildProviderUsageArrays(prov);
      return {
        providerId: prov.providerId,
        label: shortAccountName(prov.providerId),
        accentColor: prov.accentColor,
        tokenValues: accTokens.get(pidLower) ?? new Array<number>(slots.length).fill(0),
        costValues: (accCosts.get(pidLower) ?? new Array<number>(slots.length).fill(0)).map(
          (v) => Math.round(v * 10000) / 10000,
        ),
        usage5hValues: usage.innerArr,
        usageWeeklyValues: usage.outerArr,
        latest5hPct: usage.liveInner,
        latestWeeklyPct: usage.liveOuter,
      };
    });

    const targetProvider =
      (input.providerId && input.providerId !== "all"
        ? findProviderReport(availableProviders, input.providerId)
        : null) ??
      availableProviders[0] ??
      null;

    let outerWindowLabel = "Weekly";
    let innerWindowLabel = "5h";
    let usagePoints: UsageCurvePoint[] = slots.map((s) => ({
      ts: s.point.ts,
      label: s.point.label,
      outerPct: null,
      innerPct: null,
    }));

    if (targetProvider) {
      const u = buildProviderUsageArrays(targetProvider);
      outerWindowLabel = u.outerLabel;
      innerWindowLabel = u.innerLabel;
      usagePoints = slots.map((s, idx) => ({
        ts: s.point.ts,
        label: s.point.label,
        outerPct: u.outerArr[idx] ?? null,
        innerPct: u.innerArr[idx] ?? null,
      }));
    }

    return {
      range: input.range,
      tokenPoints,
      usagePoints,
      accountSeries,
      outerWindowLabel,
      innerWindowLabel,
      rangeTokens,
      rangeInputTokens,
      rangeCachedTokens,
      rangeOutputTokens,
      rangeEstimatedApiCostUsd: Math.round(rangeEstimatedApiCostUsd * 10000) / 10000,
    };
  }

  reset(scope: "all" | "session" | "project", id?: string): void {
    if (scope === "all") {
      this.tokenBuckets.clear();
    } else if (scope === "session" && id) {
      for (const [key, entry] of this.tokenBuckets.entries()) {
        if (entry.agentId === id) this.tokenBuckets.delete(key);
      }
    } else if (scope === "project" && id) {
      for (const [key, entry] of this.tokenBuckets.entries()) {
        if (entry.projectId === id) this.tokenBuckets.delete(key);
      }
    }
    this.dirty = true;
    this.flushSync();
  }
}
