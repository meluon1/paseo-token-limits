import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import {
  DEFAULT_PREFERENCES,
  getCurvesRpc,
  getOverviewRpc,
  preferences,
  type CurveRange,
  type LimitTone,
  type TokenLimitPreferences,
  type UsageOverview,
} from "../shared/contracts";

export const OVERVIEW_QUERY_KEY = ["paseo-token-limits", "overview"] as const;
export const CURVES_QUERY_KEY = ["paseo-token-limits", "curves"] as const;

type OverviewListener = (overview: UsageOverview) => void;
const overviewListeners = new Set<OverviewListener>();
let latestOverview: UsageOverview | null = null;

export function publishOverview(overview: UsageOverview): void {
  latestOverview = overview;
  for (const listener of overviewListeners) {
    listener(overview);
  }
}

export function getLatestOverview(): UsageOverview | null {
  return latestOverview;
}

export function subscribeOverview(listener: OverviewListener): () => void {
  overviewListeners.add(listener);
  return () => {
    overviewListeners.delete(listener);
  };
}

type PreferencesListener = (prefs: TokenLimitPreferences) => void;
const preferencesListeners = new Set<PreferencesListener>();
let latestPreferences: TokenLimitPreferences = DEFAULT_PREFERENCES;

export function publishPreferences(prefs: TokenLimitPreferences): void {
  latestPreferences = prefs;
  for (const listener of preferencesListeners) {
    listener(prefs);
  }
}

export function getLatestPreferences(): TokenLimitPreferences {
  return latestPreferences;
}

export function subscribePreferences(listener: PreferencesListener): () => void {
  preferencesListeners.add(listener);
  return () => {
    preferencesListeners.delete(listener);
  };
}

export function useTokenLimitPreferences(): TokenLimitPreferences {
  const settings = useSettings(preferences);
  if (settings.status === "ready") {
    if (
      settings.values.limitDisplayMode !== latestPreferences.limitDisplayMode ||
      settings.values.ringClickAction !== latestPreferences.ringClickAction ||
      settings.values.showAccountsIsland !== latestPreferences.showAccountsIsland ||
      settings.values.showWorkspaceBadge !== latestPreferences.showWorkspaceBadge ||
      settings.values.refreshIntervalSec !== latestPreferences.refreshIntervalSec ||
      JSON.stringify(settings.values.accountColors) !==
        JSON.stringify(latestPreferences.accountColors)
    ) {
      publishPreferences(settings.values);
    }
    return settings.values;
  }
  return latestPreferences;
}

export function useUsageOverview() {
  const fetchOverview = useRpc(getOverviewRpc);
  const queryClient = useQueryClient();
  const prefs = useTokenLimitPreferences();

  const query = useQuery({
    queryKey: OVERVIEW_QUERY_KEY,
    queryFn: async () => {
      const data = await fetchOverview({});
      publishOverview(data);
      return data;
    },
    refetchInterval: Math.max(15, prefs.refreshIntervalSec) * 1000,
    staleTime: 10_000,
  });

  const forceRefresh = useCallback(async () => {
    const fresh = await fetchOverview({ forceLimits: true });
    publishOverview(fresh);
    queryClient.setQueryData(OVERVIEW_QUERY_KEY, fresh);
    await queryClient.invalidateQueries({ queryKey: CURVES_QUERY_KEY });
    return fresh;
  }, [fetchOverview, queryClient]);

  return {
    ...query,
    prefs,
    forceRefresh,
  };
}

export function useUsageCurves(input: {
  range: CurveRange;
  scope: "all" | "project" | "session";
  projectId?: string;
  agentId?: string;
  providerId?: string;
  group?: "auto" | "gemini" | "3p";
}) {
  const fetchCurves = useRpc(getCurvesRpc);
  const prefs = useTokenLimitPreferences();

  return useQuery({
    queryKey: [
      ...CURVES_QUERY_KEY,
      input.range,
      input.scope,
      input.projectId ?? "",
      input.agentId ?? "",
      input.providerId ?? "all",
      input.group ?? "auto",
    ],
    queryFn: () =>
      fetchCurves({
        range: input.range,
        scope: input.scope,
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.agentId ? { agentId: input.agentId } : {}),
        ...(input.providerId ? { providerId: input.providerId } : {}),
        group: input.group ?? "auto",
      }),
    refetchInterval: Math.max(20, prefs.refreshIntervalSec) * 1000,
    staleTime: 10_000,
  });
}

export function toneColor(theme: PluginTheme, tone: LimitTone): string {
  switch (tone) {
    case "danger":
      return theme.colors.statusDanger;
    case "warning":
      return theme.colors.statusWarning;
    case "ok":
      return theme.colors.statusSuccess;
    default:
      return theme.colors.foregroundMuted;
  }
}
