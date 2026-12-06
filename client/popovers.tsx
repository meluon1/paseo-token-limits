import type { PluginTheme } from "@getpaseo/plugin";
import {
  useAgent,
  useComposers,
  useTranslation,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { CurveRange, ProviderLimitReport } from "../shared/contracts";
import {
  effectiveSessionTokens,
  findProviderReport,
  formatCostUsd,
  formatCostUsdAlways,
  formatResetCountdown,
  formatTokens,
  formatWindowPct,
  resolveDualRingState,
  shortProviderName,
  splitProviderWindowGroups,
} from "../shared/format";
import { computeCacheAndCostBreakdown } from "../shared/pricing";
import {
  ContextWindowBar,
  LimitWindowRow,
  SectionTitle,
  TokenStatGrid,
} from "./components";
import { toneColor, useUsageCurves, useUsageOverview } from "./hooks";
import { messages } from "./messages";
import { DualRingGauge, T3CurveChart, type CurveSeries } from "./svg-charts";

type CurveMetric = "tokens" | "cache" | "cost" | "usage";
type CurveScope = "all" | "project" | "session";

function toCumulative(values: readonly number[]): number[] {
  let acc = 0;
  return values.map((v) => {
    acc += v;
    return Math.round(acc * 10000) / 10000;
  });
}

export function shortAccountChipLabel(provider: ProviderLimitReport): string {
  const pid = provider.providerId;
  const agy = /^paseo-antigravity-multi-(.+)$/i.exec(pid);
  if (agy?.[1]) return agy[1];
  if (/^codex$/i.test(pid)) return "codex";
  if (/^cursor$/i.test(pid)) return "cursor";
  return shortProviderName(pid);
}

export function AccountRingRow({
  providers,
  selectedProviderId,
  displayMode,
  theme,
  onSelect,
  ringSize = 24,
  showLabels = true,
}: {
  providers: readonly ProviderLimitReport[];
  selectedProviderId: string | null;
  displayMode: "remaining" | "used";
  theme: PluginTheme;
  onSelect: (providerId: string) => void;
  ringSize?: number;
  showLabels?: boolean;
}) {
  const hasSelection = selectedProviderId !== null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
      {providers.map((prov) => {
        const ring = resolveDualRingState({
          providers: [prov],
          providerId: prov.providerId,
          displayMode,
          preferGeminiOnAntigravity: true,
        });
        const isSelected = selectedProviderId === prov.providerId;
        const chipLabel = shortAccountChipLabel(prov);
        return (
          <Pressable
            key={prov.providerId}
            accessibilityRole="button"
            accessibilityLabel={`${prov.displayName} 5h ${ring.innerPct !== null ? Math.round(ring.innerPct) : "--"}% Weekly ${ring.outerPct !== null ? Math.round(ring.outerPct) : "--"}%`}
            onPress={() => onSelect(prov.providerId)}
            style={{
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              opacity: !hasSelection || isSelected ? 1 : 0.52,
            }}
          >
            <DualRingGauge
              outerPct={ring.outerPct}
              innerPct={ring.innerPct}
              outerTone={ring.outerTone}
              innerTone={ring.innerTone}
              accentColor={prov.accentColor}
              theme={theme}
              size={ringSize}
            />
            {showLabels ? (
              <Text
                numberOfLines={1}
                style={{
                  color: isSelected ? theme.colors.foreground : theme.colors.foregroundMuted,
                  fontSize: 10,
                  fontWeight: isSelected ? "700" : "500",
                }}
              >
                {chipLabel}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function UsageDetailBody({
  theme,
  workspaceId,
  agentId,
  initialProviderId,
  openDashboard,
  close,
  inModal = false,
}: {
  theme: PluginTheme;
  workspaceId?: string | null;
  agentId?: string | null;
  initialProviderId?: string | null;
  openDashboard: () => void;
  close: () => void;
  inModal?: boolean;
}) {
  const { t, locale } = useTranslation(messages);
  const [focusedComposer] = useComposers({ focused: true });
  const toast = useToast();
  const { data, isLoading, forceRefresh, prefs } = useUsageOverview();
  const [refreshing, setRefreshing] = useState(false);

  const [selectedProviderOverride, setSelectedProviderOverride] = useState<string | null>(
    initialProviderId ?? null,
  );
  const [selectedGroup, setSelectedGroup] = useState<"auto" | "gemini" | "3p">("auto");
  const [metric, setMetric] = useState<CurveMetric>("tokens");
  const [range, setRange] = useState<CurveRange>("5h");
  const [scope, setScope] = useState<CurveScope>("all");
  const [cumulative, setCumulative] = useState(true);
  const [usageCompareAll, setUsageCompareAll] = useState(true);
  const [usageWindowMode, setUsageWindowMode] = useState<"5h" | "weekly">("5h");

  const workspace = useWorkspace(workspaceId ?? "", (ws) => ({
    name: ws.title || ws.name,
    projectId: ws.projectId,
    projectDisplayName: ws.projectDisplayName,
  }));

  const targetSession = useMemo(() => {
    const sessions = data?.sessions ?? [];
    if (agentId) {
      return sessions.find((s) => s.agentId === agentId) ?? null;
    }
    if (!workspaceId) return sessions[0] ?? null;
    const wsSessions = sessions.filter((s) => s.workspaceId === workspaceId && !s.archived);
    if (wsSessions.length === 0) {
      return sessions.find((s) => s.workspaceId === workspaceId) ?? null;
    }
    return wsSessions.reduce((best, candidate) =>
      Date.parse(candidate.updatedAt) > Date.parse(best.updatedAt) ? candidate : best,
    );
  }, [data?.sessions, agentId, workspaceId]);

  const liveAgentId = agentId ?? targetSession?.agentId ?? "";
  const liveAgent = useAgent(liveAgentId, (agent) => ({
    id: agent.id,
    title: agent.title,
    provider: agent.provider,
    model: agent.model,
    status: agent.status,
  }));

  const sessionProvider =
    (agentId ? null : focusedComposer?.agent.provider) ??
    liveAgent?.provider ??
    targetSession?.provider ??
    null;

  const availableProviders = useMemo(
    () => (data?.providers ?? []).filter((p) => p.status === "available" || p.windows.length > 0),
    [data?.providers],
  );

  const activeProviderReport = useMemo(() => {
    if (selectedProviderOverride) {
      const picked = findProviderReport(availableProviders, selectedProviderOverride);
      if (picked) return picked;
    }
    return (
      findProviderReport(availableProviders, sessionProvider) ??
      availableProviders[0] ??
      null
    );
  }, [availableProviders, selectedProviderOverride, sessionProvider]);

  const windowGroups = useMemo(
    () => splitProviderWindowGroups(activeProviderReport, prefs.limitDisplayMode),
    [activeProviderReport, prefs.limitDisplayMode],
  );

  const projectStats = useMemo(() => {
    if (!data?.projects) return null;
    const pid = workspace?.projectId ?? targetSession?.projectId;
    if (pid) {
      const byId = data.projects.find((p) => p.projectId === pid);
      if (byId) return byId;
    }
    const pname = workspace?.projectDisplayName ?? targetSession?.projectName;
    if (pname) {
      return data.projects.find((p) => p.projectName === pname) ?? null;
    }
    return null;
  }, [data?.projects, workspace, targetSession]);

  const curvesQuery = useUsageCurves({
    range,
    scope,
    projectId:
      scope === "project"
        ? (workspace?.projectId ?? targetSession?.projectId ?? undefined)
        : undefined,
    agentId: scope === "session" ? (liveAgentId || undefined) : undefined,
    providerId: metric === "usage" ? activeProviderReport?.providerId : undefined,
    group: selectedGroup,
  });

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await forceRefresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("common.refreshFailed"));
    } finally {
      setRefreshing(false);
    }
  }, [forceRefresh, refreshing, t, toast]);

  const handleOpenDashboard = useCallback(() => {
    if (inModal) {
      openDashboard();
      return;
    }
    close();
    setTimeout(openDashboard, 80);
  }, [close, inModal, openDashboard]);

  const sessionEffectiveTokens = effectiveSessionTokens(targetSession);
  const curves = curvesQuery.data;
  const accountColor = activeProviderReport?.accentColor ?? theme.colors.accent;

  // Range cache hit rate & API savings
  const rangeCacheStats = useMemo(
    () =>
      computeCacheAndCostBreakdown({
        provider: activeProviderReport?.providerId,
        inputTokens: curves?.rangeInputTokens ?? data?.totals.inputTokens ?? 0,
        cachedInputTokens: curves?.rangeCachedTokens ?? data?.totals.cachedInputTokens ?? 0,
        outputTokens: curves?.rangeOutputTokens ?? data?.totals.outputTokens ?? 0,
      }),
    [
      activeProviderReport?.providerId,
      curves?.rangeInputTokens,
      curves?.rangeCachedTokens,
      curves?.rangeOutputTokens,
      data?.totals.inputTokens,
      data?.totals.cachedInputTokens,
      data?.totals.outputTokens,
    ],
  );

  const curveLabels = useMemo(() => {
    if (!curves) return [];
    return metric === "usage"
      ? curves.usagePoints.map((p) => p.label)
      : curves.tokenPoints.map((p) => p.label);
  }, [curves, metric]);

  const chartSeries = useMemo<CurveSeries[]>(() => {
    if (!curves) return [];
    const mapPct = (v: number | null) =>
      v === null ? null : prefs.limitDisplayMode === "used" ? Math.max(0, 100 - v) : v;

    if (metric === "tokens") {
      const rawTotal = curves.tokenPoints.map((p) => p.totalTokens);
      const totalValues = cumulative ? toCumulative(rawTotal) : rawTotal;
      const list: CurveSeries[] = [
        {
          id: "total-tokens",
          label: cumulative ? t("chart.cumTokens") : t("chart.intTokens"),
          color: theme.colors.accent,
          values: totalValues,
          fill: true,
          strokeWidth: 2.2,
        },
      ];
      if (scope === "all") {
        for (const acc of curves.accountSeries) {
          if (acc.tokenValues.reduce((a, b) => a + b, 0) <= 0) continue;
          list.push({
            id: `tok_${acc.providerId}`,
            label: acc.label,
            color: acc.accentColor,
            values: cumulative ? toCumulative(acc.tokenValues) : acc.tokenValues,
            fill: false,
            strokeWidth: 1.5,
          });
        }
      }
      return list;
    }

    if (metric === "cache") {
      const rawCached = curves.tokenPoints.map((p) => p.cachedInputTokens);
      const rawInput = curves.tokenPoints.map((p) => p.inputTokens);
      return [
        {
          id: "cached-tokens",
          label: cumulative ? t("chart.cumCache") : t("chart.intCache"),
          color: theme.colors.statusSuccess,
          values: cumulative ? toCumulative(rawCached) : rawCached,
          fill: true,
          strokeWidth: 2.2,
        },
        {
          id: "uncached-input",
          label: cumulative ? t("chart.uncachedInput") : t("chart.intUncachedInput"),
          color: theme.colors.accent,
          values: cumulative ? toCumulative(rawInput) : rawInput,
          fill: false,
          dashed: true,
          strokeWidth: 1.5,
        },
      ];
    }

    if (metric === "cost") {
      const rawCost = curves.tokenPoints.map((p) => p.estimatedApiCostUsd);
      const costValues = cumulative ? toCumulative(rawCost) : rawCost;
      const list: CurveSeries[] = [
        {
          id: "total-cost",
          label: cumulative ? t("chart.cumCost") : t("chart.intCost"),
          color: theme.colors.statusWarning,
          values: costValues,
          fill: true,
          strokeWidth: 2.2,
        },
      ];
      if (scope === "all") {
        for (const acc of curves.accountSeries) {
          if (acc.costValues.reduce((a, b) => a + b, 0) <= 0) continue;
          list.push({
            id: `cost_${acc.providerId}`,
            label: acc.label,
            color: acc.accentColor,
            values: cumulative ? toCumulative(acc.costValues) : acc.costValues,
            fill: false,
            strokeWidth: 1.5,
          });
        }
      }
      return list;
    }

    if (usageCompareAll && curves.accountSeries.length > 0) {
      return curves.accountSeries.map((acc) => ({
        id: `usage_${acc.providerId}`,
        label: acc.label,
        color: acc.accentColor,
        values: (usageWindowMode === "5h" ? acc.usage5hValues : acc.usageWeeklyValues).map(mapPct),
        fill: acc.providerId === activeProviderReport?.providerId,
        strokeWidth: acc.providerId === activeProviderReport?.providerId ? 2.2 : 1.6,
      }));
    }

    return [
      {
        id: "usage-5h",
        label: "5h",
        color: accountColor,
        values: curves.usagePoints.map((p) => mapPct(p.innerPct)),
        fill: true,
        strokeWidth: 2.2,
      },
      {
        id: "usage-weekly",
        label: "Weekly",
        color: theme.colors.foregroundMuted,
        values: curves.usagePoints.map((p) => mapPct(p.outerPct)),
        fill: false,
        dashed: true,
        strokeWidth: 1.6,
      },
    ];
  }, [
    t,
    curves,
    metric,
    cumulative,
    scope,
    usageCompareAll,
    usageWindowMode,
    prefs.limitDisplayMode,
    activeProviderReport?.providerId,
    accountColor,
    theme.colors.accent,
    theme.colors.statusSuccess,
    theme.colors.statusWarning,
    theme.colors.foregroundMuted,
  ]);

  const latestOuterUsage = useMemo(() => {
    if (!curves) return null;
    for (let i = curves.usagePoints.length - 1; i >= 0; i -= 1) {
      const v = curves.usagePoints[i]?.outerPct;
      if (typeof v === "number") {
        return prefs.limitDisplayMode === "used" ? Math.round(100 - v) : Math.round(v);
      }
    }
    return null;
  }, [curves, prefs.limitDisplayMode]);

  const latestInnerUsage = useMemo(() => {
    if (!curves) return null;
    for (let i = curves.usagePoints.length - 1; i >= 0; i -= 1) {
      const v = curves.usagePoints[i]?.innerPct;
      if (typeof v === "number") {
        return prefs.limitDisplayMode === "used" ? Math.round(100 - v) : Math.round(v);
      }
    }
    return null;
  }, [curves, prefs.limitDisplayMode]);

  const content = (
    <View style={{ gap: 12, paddingBottom: 4 }}>
      {/* Top Bar: Active Account + Range + Refresh */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View
            style={{
              width: 9,
              height: 9,
              borderRadius: 5,
              backgroundColor: accountColor,
            }}
          />
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "700", flex: 1 }}
          >
            {activeProviderReport?.displayName ?? shortProviderName(sessionProvider)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {(["5h", "24h", "7d", "30d"] as const).map((r) => {
            const active = range === r;
            return (
              <Pressable
                key={r}
                accessibilityRole="button"
                onPress={() => setRange(r)}
                style={{
                  paddingHorizontal: 6,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: active ? theme.colors.surface2 : "transparent",
                }}
              >
                <Text
                  style={{
                    color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                    fontSize: 10,
                    fontWeight: active ? "700" : "500",
                  }}
                >
                  {r.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.refreshUsageA11y")}
            disabled={refreshing}
            onPress={handleRefresh}
            style={{
              padding: 6,
              borderRadius: 7,
              backgroundColor: theme.colors.surface2,
              opacity: refreshing ? 0.6 : 1,
            }}
          >
            <Icon name="RefreshCw" size={12} color={theme.colors.foreground} />
          </Pressable>
        </View>
      </View>

      {/* Multi-Account Floating Colored Dual Rings */}
      {availableProviders.length > 1 ? (
        <AccountRingRow
          providers={availableProviders}
          selectedProviderId={activeProviderReport?.providerId ?? null}
          displayMode={prefs.limitDisplayMode}
          theme={theme}
          ringSize={inModal ? 26 : 24}
          showLabels
          onSelect={(pid) => {
            setSelectedProviderOverride(pid);
            setSelectedGroup("auto");
          }}
        />
      ) : null}

      {/* Dual-Ring Quota Groups (Gemini & Claude/GPT side-by-side) */}
      {isLoading && !data ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {t("common.loadingLimits")}
        </Text>
      ) : windowGroups.length > 0 ? (
        <View
          style={{
            flexDirection: inModal && windowGroups.length > 1 ? "row" : "column",
            gap: 8,
          }}
        >
          {windowGroups.map((group) => {
            const isGroupActive =
              (selectedGroup === "auto" && group === windowGroups[0]) ||
              selectedGroup === group.id;
            const outerPctStr = group.dualRing.outerWindow
              ? formatWindowPct(group.dualRing.outerWindow, prefs.limitDisplayMode, locale)
              : null;
            const innerPctStr = group.dualRing.innerWindow
              ? formatWindowPct(group.dualRing.innerWindow, prefs.limitDisplayMode, locale)
              : null;
            const outerReset = formatResetCountdown(group.dualRing.outerWindow?.resetsAt, Date.now(), locale);
            const innerReset = formatResetCountdown(group.dualRing.innerWindow?.resetsAt, Date.now(), locale);

            return (
              <Pressable
                key={group.id}
                accessibilityRole="button"
                onPress={() => {
                  if (group.id === "gemini" || group.id === "3p") {
                    setSelectedGroup(group.id);
                  }
                }}
                style={{
                  flex: inModal && windowGroups.length > 1 ? 1 : undefined,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: theme.colors.surface1,
                  borderWidth: 1,
                  borderColor:
                    windowGroups.length > 1 && isGroupActive ? accountColor : theme.colors.border,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <DualRingGauge
                    outerPct={group.dualRing.outerPct}
                    innerPct={group.dualRing.innerPct}
                    outerTone={group.dualRing.outerTone}
                    innerTone={group.dualRing.innerTone}
                    accentColor={group.dualRing.accentColor}
                    theme={theme}
                    size={34}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "700" }}
                    >
                      {group.title}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {innerPctStr ? (
                        <Text
                          style={{
                            color: toneColor(theme, group.dualRing.innerTone),
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          5h {innerPctStr}
                        </Text>
                      ) : null}
                      {outerPctStr ? (
                        <Text
                          style={{
                            color: toneColor(theme, group.dualRing.outerTone),
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          Weekly {outerPctStr}
                        </Text>
                      ) : null}
                    </View>
                    {innerReset || outerReset ? (
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}
                      >
                        {innerReset ? `5h ${innerReset}` : ""}
                        {innerReset && outerReset ? " · " : ""}
                        {outerReset ? `Weekly ${outerReset}` : ""}
                      </Text>
                    ) : null}
                  </View>
                </View>
                {windowGroups.length === 1 ? (
                  <View style={{ gap: 5 }}>
                    {group.windows.map((w) => (
                      <LimitWindowRow
                        key={w.id}
                        window={w}
                        displayMode={prefs.limitDisplayMode}
                        theme={theme}
                        compact
                      />
                    ))}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* 2x2 Clickable KPI Cards */}
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {/* KPI 1: Token */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setMetric("tokens")}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 10,
              backgroundColor: metric === "tokens" ? theme.colors.surface0 : theme.colors.surface1,
              borderWidth: 1.5,
              borderColor: metric === "tokens" ? theme.colors.accent : theme.colors.border,
              gap: 2,
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10, fontWeight: "600" }}>
              {t("modal.tokenKpi", { range: range.toUpperCase() })}
            </Text>
            <Text style={{ color: theme.colors.accent, fontSize: 17, fontWeight: "700" }}>
              {formatTokens(curves?.rangeTokens ?? data?.totals.totalTokens ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>
              {t("stats.inShort")} {formatTokens(curves?.rangeInputTokens ?? 0)} · {t("stats.outShort")}{" "}
              {formatTokens(curves?.rangeOutputTokens ?? 0)}
            </Text>
          </Pressable>

          {/* KPI 2: Cache */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setMetric("cache")}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 10,
              backgroundColor: metric === "cache" ? theme.colors.surface0 : theme.colors.surface1,
              borderWidth: 1.5,
              borderColor: metric === "cache" ? theme.colors.statusSuccess : theme.colors.border,
              gap: 2,
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10, fontWeight: "600" }}>
              {t("modal.cacheKpi", { range: range.toUpperCase() })}
            </Text>
            <Text style={{ color: theme.colors.statusSuccess, fontSize: 17, fontWeight: "700" }}>
              {formatTokens(curves?.rangeCachedTokens ?? data?.totals.cachedInputTokens ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>
              {rangeCacheStats.hitRatePct !== null
                ? t("stats.hitRate", { pct: rangeCacheStats.hitRatePct.toFixed(1) })
                : t("stats.noCacheHits")}
              {rangeCacheStats.savedUsd > 0
                ? ` · ${t("stats.cacheSaved", { amount: formatCostUsdAlways(rangeCacheStats.savedUsd) })}`
                : ""}
            </Text>
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", gap: 8 }}>
          {/* KPI 3: Est. API Cost */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setMetric("cost")}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 10,
              backgroundColor: metric === "cost" ? theme.colors.surface0 : theme.colors.surface1,
              borderWidth: 1.5,
              borderColor: metric === "cost" ? theme.colors.statusWarning : theme.colors.border,
              gap: 2,
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10, fontWeight: "600" }}>
              {t("modal.costKpi", { range: range.toUpperCase() })}
            </Text>
            <Text style={{ color: theme.colors.statusWarning, fontSize: 17, fontWeight: "700" }}>
              ≈ {formatCostUsdAlways(curves?.rangeEstimatedApiCostUsd ?? data?.totals.estimatedApiCostUsd ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>
              {t("stats.totalCostLabel", {
                amount: formatCostUsdAlways(data?.totals.estimatedApiCostUsd ?? 0),
              })}
            </Text>
          </Pressable>

          {/* KPI 4: Usage Trend */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setMetric("usage")}
            style={{
              flex: 1,
              padding: 10,
              borderRadius: 10,
              backgroundColor: metric === "usage" ? theme.colors.surface0 : theme.colors.surface1,
              borderWidth: 1.5,
              borderColor: metric === "usage" ? accountColor : theme.colors.border,
              gap: 2,
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10, fontWeight: "600" }}>
              {t("modal.usageKpi")}
            </Text>
            <Text
              numberOfLines={1}
              style={{ color: accountColor, fontSize: 16, fontWeight: "700" }}
            >
              {latestInnerUsage !== null ? `5h ${latestInnerUsage}%` : "--"}
              {latestOuterUsage !== null ? ` · Wk ${latestOuterUsage}%` : ""}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>
              {prefs.limitDisplayMode === "used" ? t("common.usedPct") : t("common.remainingPct")} ·{" "}
              {t("modal.multiAccountTrend")}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Curve Container */}
      <View
        style={{
          padding: 10,
          borderRadius: 12,
          backgroundColor: theme.colors.surface1,
          borderWidth: 1,
          borderColor: theme.colors.border,
          gap: 8,
        }}
      >
        {metric !== "usage" ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", gap: 3 }}>
              {(
                [
                  { id: "all", label: t("common.all") },
                  { id: "project", label: t("common.project") },
                  { id: "session", label: t("common.session") },
                ] as const
              ).map((s) => {
                const active = scope === s.id;
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="button"
                    onPress={() => setScope(s.id)}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: active ? theme.colors.surface2 : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                        fontSize: 10,
                        fontWeight: active ? "600" : "400",
                      }}
                    >
                      {s.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: "row", gap: 3 }}>
              {(
                [
                  { id: true, label: t("common.cumulative") },
                  { id: false, label: t("common.interval") },
                ] as const
              ).map((m) => {
                const active = cumulative === m.id;
                return (
                  <Pressable
                    key={String(m.id)}
                    accessibilityRole="button"
                    onPress={() => setCumulative(m.id)}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: active ? theme.colors.surface2 : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                        fontSize: 10,
                        fontWeight: active ? "600" : "400",
                      }}
                    >
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", gap: 3 }}>
              {(
                [
                  { id: true, label: t("common.allAccounts") },
                  { id: false, label: t("common.currentAccount") },
                ] as const
              ).map((m) => {
                const active = usageCompareAll === m.id;
                return (
                  <Pressable
                    key={String(m.id)}
                    accessibilityRole="button"
                    onPress={() => setUsageCompareAll(m.id)}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: active ? theme.colors.surface2 : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                        fontSize: 10,
                        fontWeight: active ? "600" : "400",
                      }}
                    >
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {usageCompareAll ? (
              <View style={{ flexDirection: "row", gap: 3 }}>
                {(["5h", "weekly"] as const).map((wm) => {
                  const active = usageWindowMode === wm;
                  return (
                    <Pressable
                      key={wm}
                      accessibilityRole="button"
                      onPress={() => setUsageWindowMode(wm)}
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 3,
                        borderRadius: 6,
                        backgroundColor: active ? theme.colors.surface2 : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                          fontSize: 10,
                          fontWeight: active ? "600" : "400",
                        }}
                      >
                        {wm === "5h" ? "5h" : "Weekly"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}

        <T3CurveChart
          labels={curveLabels}
          series={chartSeries}
          isPercent={metric === "usage"}
          height={inModal ? 136 : 118}
          formatY={(v) =>
            metric === "cost"
              ? formatCostUsdAlways(v)
              : metric === "usage"
                ? `${Math.round(v)}%`
                : formatTokens(v)
          }
          theme={theme}
          chartId={`pop_${metric}_${range}_${usageCompareAll ? usageWindowMode : "single"}_${cumulative ? "c" : "i"}`}
        />
      </View>

      {/* Current Session Token, Cache Hit & Cost Breakdown */}
      <View style={{ gap: 8 }}>
        <SectionTitle
          icon="MessageSquare"
          title={t("modal.currentSession", {
            title: targetSession?.title ?? t("modal.notStarted"),
          })}
          trailing={
            projectStats ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {t("modal.projectSummary", { tokens: formatTokens(projectStats.totalTokens) })}
                {formatCostUsd(projectStats.estimatedApiCostUsd)
                  ? ` · ≈${formatCostUsd(projectStats.estimatedApiCostUsd)}`
                  : ""}
              </Text>
            ) : null
          }
          theme={theme}
        />
        {targetSession ? (
          <View style={{ gap: 6 }}>
            <TokenStatGrid
              inputTokens={
                targetSession.inputTokens > 0
                  ? targetSession.inputTokens
                  : (targetSession.contextWindowUsedTokens ?? 0)
              }
              cachedInputTokens={targetSession.cachedInputTokens}
              outputTokens={targetSession.outputTokens}
              totalTokens={sessionEffectiveTokens}
              estimatedApiCostUsd={targetSession.estimatedApiCostUsd}
              totalCostUsd={targetSession.totalCostUsd}
              turnCount={targetSession.turnCount}
              model={targetSession.model}
              provider={targetSession.provider}
              theme={theme}
            />
            <ContextWindowBar
              usedTokens={targetSession.contextWindowUsedTokens}
              maxTokens={targetSession.contextWindowMaxTokens}
              theme={theme}
            />
          </View>
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {t("modal.emptySessionHint")}
          </Text>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("modal.openFullDashboardA11y")}
        onPress={handleOpenDashboard}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          paddingVertical: 9,
          borderRadius: 8,
          backgroundColor: theme.colors.surface2,
        }}
      >
        <Icon name="BarChart3" size={14} color={theme.colors.foreground} />
        <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>
          {t("modal.openFullDashboard")}
        </Text>
      </Pressable>
    </View>
  );

  if (inModal) {
    return content;
  }

  return <ScrollView style={{ maxHeight: 600, minWidth: 350 }}>{content}</ScrollView>;
}
