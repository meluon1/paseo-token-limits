import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const toneSchema = z.enum(["default", "ok", "warning", "danger"]);
export type LimitTone = z.infer<typeof toneSchema>;

export const curveRangeSchema = z.enum(["5h", "24h", "7d", "30d"]);
export type CurveRange = z.infer<typeof curveRangeSchema>;

export const preferences = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: z.object({
    limitDisplayMode: z.enum(["remaining", "used"]).default("remaining"),
    ringClickAction: z.enum(["modal", "dashboard"]).default("modal"),
    showAccountsIsland: z.boolean().default(true),
    showWorkspaceBadge: z.boolean().default(true),
    refreshIntervalSec: z.number().int().min(15).max(600).default(60),
    accountColors: z
      .record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Enter a 6-digit hex color such as #38bdf8"))
      .default({}),
  }),
});

export type TokenLimitPreferences = z.infer<typeof preferences.schema>;

export const DEFAULT_PREFERENCES: TokenLimitPreferences = {
  limitDisplayMode: "remaining",
  ringClickAction: "modal",
  showAccountsIsland: true,
  showWorkspaceBadge: true,
  refreshIntervalSec: 60,
  accountColors: {},
};

export const providerLimitWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  shortLabel: z.string().optional(),
  summary: z.boolean().optional(),
  usedPct: z.number().nullable().optional(),
  remainingPct: z.number().nullable().optional(),
  resetsAt: z.string().nullable().optional(),
  durationSeconds: z.number().optional(),
  runsOutAt: z.string().nullable().optional(),
  shortfallPct: z.number().nullable().optional(),
  tone: toneSchema.optional(),
});
export type ProviderLimitWindow = z.infer<typeof providerLimitWindowSchema>;

export const providerLimitBalanceSchema = z.object({
  id: z.string(),
  label: z.string(),
  used: z.number().nullable().optional(),
  remaining: z.number().nullable().optional(),
  limit: z.number().nullable().optional(),
  unit: z.enum(["usd", "credits", "requests", "tokens"]),
  resetsAt: z.string().nullable().optional(),
  tone: toneSchema.optional(),
});
export type ProviderLimitBalance = z.infer<typeof providerLimitBalanceSchema>;

export const providerLimitDetailSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string(),
  tone: toneSchema.optional(),
});

export const providerLimitReportSchema = z.object({
  providerId: z.string(),
  displayName: z.string(),
  accentColor: z.string(),
  defaultAccentColor: z.string(),
  status: z.enum(["available", "unavailable", "error"]),
  planLabel: z.string().nullable(),
  windows: z.array(providerLimitWindowSchema),
  balances: z.array(providerLimitBalanceSchema),
  details: z.array(providerLimitDetailSchema),
  error: z.string().nullable(),
});
export type ProviderLimitReport = z.infer<typeof providerLimitReportSchema>;

export const sessionTokenUsageSchema = z.object({
  agentId: z.string(),
  workspaceId: z.string().nullable(),
  workspaceName: z.string().nullable(),
  projectId: z.string().nullable(),
  projectName: z.string(),
  projectRootPath: z.string().nullable(),
  title: z.string(),
  provider: z.string(),
  model: z.string().nullable(),
  status: z.string(),
  archived: z.boolean(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  totalCostUsd: z.number(),
  estimatedApiCostUsd: z.number(),
  contextWindowUsedTokens: z.number().nullable(),
  contextWindowMaxTokens: z.number().nullable(),
  turnCount: z.number(),
  updatedAt: z.string(),
});
export type SessionTokenUsage = z.infer<typeof sessionTokenUsageSchema>;

export const workspaceTokenUsageSchema = z.object({
  workspaceId: z.string(),
  workspaceName: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string(),
  sessionCount: z.number(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  totalCostUsd: z.number(),
  estimatedApiCostUsd: z.number(),
  updatedAt: z.string(),
});
export type WorkspaceTokenUsage = z.infer<typeof workspaceTokenUsageSchema>;

export const projectTokenUsageSchema = z.object({
  projectId: z.string(),
  projectName: z.string(),
  projectRootPath: z.string().nullable(),
  workspaceCount: z.number(),
  sessionCount: z.number(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  totalCostUsd: z.number(),
  estimatedApiCostUsd: z.number(),
  updatedAt: z.string(),
});
export type ProjectTokenUsage = z.infer<typeof projectTokenUsageSchema>;

export const tokenCurvePointSchema = z.object({
  ts: z.string(),
  label: z.string(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  estimatedApiCostUsd: z.number(),
});
export type TokenCurvePoint = z.infer<typeof tokenCurvePointSchema>;

export const usageCurvePointSchema = z.object({
  ts: z.string(),
  label: z.string(),
  outerPct: z.number().nullable(),
  innerPct: z.number().nullable(),
});
export type UsageCurvePoint = z.infer<typeof usageCurvePointSchema>;

export const accountCurveSeriesSchema = z.object({
  providerId: z.string(),
  label: z.string(),
  accentColor: z.string(),
  tokenValues: z.array(z.number()),
  costValues: z.array(z.number()),
  usage5hValues: z.array(z.number().nullable()),
  usageWeeklyValues: z.array(z.number().nullable()),
  latest5hPct: z.number().nullable(),
  latestWeeklyPct: z.number().nullable(),
});
export type AccountCurveSeries = z.infer<typeof accountCurveSeriesSchema>;

export const curvesOutputSchema = z.object({
  range: curveRangeSchema,
  tokenPoints: z.array(tokenCurvePointSchema),
  usagePoints: z.array(usageCurvePointSchema),
  accountSeries: z.array(accountCurveSeriesSchema),
  outerWindowLabel: z.string(),
  innerWindowLabel: z.string(),
  rangeTokens: z.number(),
  rangeInputTokens: z.number(),
  rangeCachedTokens: z.number(),
  rangeOutputTokens: z.number(),
  rangeEstimatedApiCostUsd: z.number(),
});
export type UsageCurves = z.infer<typeof curvesOutputSchema>;

export const overviewOutputSchema = z.object({
  fetchedAt: z.string(),
  limitsFetchedAt: z.string().nullable(),
  limitsError: z.string().nullable(),
  totals: z.object({
    inputTokens: z.number(),
    cachedInputTokens: z.number(),
    outputTokens: z.number(),
    totalTokens: z.number(),
    totalCostUsd: z.number(),
    estimatedApiCostUsd: z.number(),
    sessionCount: z.number(),
    projectCount: z.number(),
    workspaceCount: z.number(),
  }),
  sessions: z.array(sessionTokenUsageSchema),
  workspaces: z.array(workspaceTokenUsageSchema),
  projects: z.array(projectTokenUsageSchema),
  providers: z.array(providerLimitReportSchema),
});
export type UsageOverview = z.infer<typeof overviewOutputSchema>;

export const getOverviewRpc = defineRpc({
  name: "usage.overview",
  input: z.object({
    forceLimits: z.boolean().optional(),
  }),
  output: overviewOutputSchema,
});

export const getCurvesRpc = defineRpc({
  name: "usage.curves",
  input: z.object({
    range: curveRangeSchema.default("5h"),
    scope: z.enum(["all", "project", "session"]).default("all"),
    projectId: z.string().optional(),
    agentId: z.string().optional(),
    providerId: z.string().optional(),
    group: z.enum(["auto", "gemini", "3p"]).default("auto"),
  }),
  output: curvesOutputSchema,
});

export const getProviderLimitsRpc = defineRpc({
  name: "usage.limits",
  input: z.object({
    force: z.boolean().optional(),
  }),
  output: z.object({
    fetchedAt: z.string(),
    providers: z.array(providerLimitReportSchema),
    error: z.string().nullable(),
  }),
});

export const resetLedgerRpc = defineRpc({
  name: "usage.reset_ledger",
  input: z.object({
    scope: z.enum(["all", "session", "project"]).default("all"),
    id: z.string().optional(),
  }),
  output: z.object({
    clearedCount: z.number(),
  }),
});
