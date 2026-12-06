import {
  useTranslation,
  type PluginScreenProps,
  type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, SidebarRow, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { CurveRange, LimitTone } from "../shared/contracts";
import {
  effectiveSessionTokens,
  formatCostUsd,
  formatCostUsdAlways,
  formatExactTokens,
  formatResetCountdown,
  formatTokens,
  formatWindowPct,
  matchModelLimit,
  resolveWindowPercentages,
  resolveWindowTone,
  shortProviderName,
  splitProviderWindowGroups,
} from "../shared/format";
import { computeCacheAndCostBreakdown } from "../shared/pricing";
import {
  ContextWindowBar,
  LimitWindowRow,
  ProgressBar,
} from "./components";
import { toneColor, useUsageCurves, useUsageOverview } from "./hooks";
import { messages } from "./messages";
import { AccountRingRow, shortAccountChipLabel } from "./popovers";
import { DualRingGauge, T3CurveChart, type CurveSeries } from "./svg-charts";

type DetailTab = "projects" | "sessions";
type HeroMetric = "tokens" | "cache" | "cost" | "usage";

function toCumulative(values: readonly number[]): number[] {
  let acc = 0;
  return values.map((v) => {
    acc += v;
    return Math.round(acc * 10000) / 10000;
  });
}

export function UsageSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const { t } = useTranslation(messages);
  return (
    <SidebarRow
      icon="Gauge"
      label={t("nav.sidebarLabel")}
      active={currentScreen?.screenId === "dashboard"}
      onPress={() => openScreen({ screenId: "dashboard" })}
    />
  );
}

export function UsageDashboardScreen({
  theme,
  layout,
  params,
  navigation,
}: PluginScreenProps) {
  const { t, locale } = useTranslation(messages);
  const [detailTab, setDetailTab] = useState<DetailTab>(
    params.tab === "sessions" ? "sessions" : "projects",
  );
  const [heroMetric, setHeroMetric] = useState<HeroMetric>(
    params.tab === "limits" ? "usage" : "tokens",
  );
  const [range, setRange] = useState<CurveRange>("5h");
  const [cumulative, setCumulative] = useState(true);
  const [selectedProviderId, setSelectedProviderId] = useState<string>(
    params.provider && params.provider.trim() ? params.provider.trim() : "all",
  );
  const [selectedGroup, setSelectedGroup] = useState<"auto" | "gemini" | "3p">("auto");
  const [usageWindowMode, setUsageWindowMode] = useState<"5h" | "weekly">("5h");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  // Sync if user clicks a different account ring while dashboard route params update
  useEffect(() => {
    if (params.provider && params.provider.trim()) {
      setSelectedProviderId(params.provider.trim());
      setSelectedGroup("auto");
    }
  }, [params.provider]);

  const { data, isLoading, error, forceRefresh, prefs } = useUsageOverview();
  const curvesQuery = useUsageCurves({
    range,
    scope: "all",
    providerId: selectedProviderId === "all" ? undefined : selectedProviderId,
    group: selectedGroup,
  });

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await forceRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.refreshFailed"));
    } finally {
      setRefreshing(false);
    }
  }, [forceRefresh, refreshing, t, toast]);

  const availableProviders = useMemo(
    () => (data?.providers ?? []).filter((p) => p.status === "available" && p.windows.length > 0),
    [data?.providers],
  );

  const visibleProviders = useMemo(() => {
    if (selectedProviderId === "all") return availableProviders;
    const found = availableProviders.filter((p) => p.providerId === selectedProviderId);
    return found.length > 0 ? found : availableProviders;
  }, [availableProviders, selectedProviderId]);

  const visibleSessions = useMemo(() => {
    const list = data?.sessions ?? [];
    const filteredByArchive = includeArchived ? list : list.filter((s) => !s.archived);
    if (selectedProviderId === "all") return filteredByArchive;
    return filteredByArchive.filter(
      (s) => s.provider.toLowerCase() === selectedProviderId.toLowerCase(),
    );
  }, [data?.sessions, includeArchived, selectedProviderId]);

  const maxProjectTokens = useMemo(() => {
    const projects = data?.projects ?? [];
    return projects.reduce((max, p) => Math.max(max, p.totalTokens), 0);
  }, [data?.projects]);

  const tightestLimit = useMemo(() => {
    let best: {
      accountName: string;
      windowLabel: string;
      remainingPct: number;
      tone: LimitTone;
    } | null = null;
    for (const provider of availableProviders) {
      for (const win of provider.windows) {
        if (/code.?review/i.test(`${win.id} ${win.label}`)) continue;
        const { remainingPct } = resolveWindowPercentages(win);
        if (remainingPct === null) continue;
        if (!best || remainingPct < best.remainingPct) {
          best = {
            accountName: shortAccountChipLabel(provider),
            windowLabel: win.shortLabel || win.label,
            remainingPct,
            tone: resolveWindowTone(win),
          };
        }
      }
    }
    return best;
  }, [availableProviders]);

  const curves = curvesQuery.data;
  const activeLabels = useMemo(() => {
    if (!curves) return [];
    return heroMetric === "usage"
      ? curves.usagePoints.map((p) => p.label)
      : curves.tokenPoints.map((p) => p.label);
  }, [curves, heroMetric]);

  const heroSeries = useMemo<CurveSeries[]>(() => {
    if (!curves) return [];
    const mapPct = (v: number | null) =>
      v === null ? null : prefs.limitDisplayMode === "used" ? Math.max(0, 100 - v) : v;

    if (heroMetric === "tokens") {
      const raw = curves.tokenPoints.map((p) => p.totalTokens);
      const list: CurveSeries[] = [
        {
          id: "hero-tok-total",
          label:
            selectedProviderId === "all"
              ? cumulative
                ? t("stats.totalLabel")
                : t("common.interval")
              : shortProviderName(selectedProviderId),
          color:
            selectedProviderId === "all"
              ? theme.colors.accent
              : (availableProviders.find((p) => p.providerId === selectedProviderId)?.accentColor ??
                  theme.colors.accent),
          values: cumulative ? toCumulative(raw) : raw,
          fill: true,
          strokeWidth: 2.3,
        },
      ];
      if (selectedProviderId === "all") {
        for (const acc of curves.accountSeries) {
          if (acc.tokenValues.reduce((a, b) => a + b, 0) <= 0) continue;
          list.push({
            id: `hero-tok-${acc.providerId}`,
            label: acc.label,
            color: acc.accentColor,
            values: cumulative ? toCumulative(acc.tokenValues) : acc.tokenValues,
            fill: false,
            strokeWidth: 1.6,
          });
        }
      }
      return list;
    }

    if (heroMetric === "cache") {
      const rawCached = curves.tokenPoints.map((p) => p.cachedInputTokens);
      const rawInput = curves.tokenPoints.map((p) => p.inputTokens);
      return [
        {
          id: "hero-cache-hit",
          label: cumulative ? t("chart.cumCache") : t("chart.intCache"),
          color: theme.colors.statusSuccess,
          values: cumulative ? toCumulative(rawCached) : rawCached,
          fill: true,
          strokeWidth: 2.3,
        },
        {
          id: "hero-cache-uncached",
          label: cumulative ? t("chart.uncachedInput") : t("chart.intUncachedInput"),
          color: theme.colors.accent,
          values: cumulative ? toCumulative(rawInput) : rawInput,
          fill: false,
          dashed: true,
          strokeWidth: 1.6,
        },
      ];
    }

    if (heroMetric === "cost") {
      const raw = curves.tokenPoints.map((p) => p.estimatedApiCostUsd);
      const list: CurveSeries[] = [
        {
          id: "hero-cost-total",
          label:
            selectedProviderId === "all"
              ? cumulative
                ? t("chart.totalCost")
                : t("chart.intCostShort")
              : shortProviderName(selectedProviderId),
          color:
            selectedProviderId === "all"
              ? theme.colors.statusWarning
              : (availableProviders.find((p) => p.providerId === selectedProviderId)?.accentColor ??
                  theme.colors.statusWarning),
          values: cumulative ? toCumulative(raw) : raw,
          fill: true,
          strokeWidth: 2.3,
        },
      ];
      if (selectedProviderId === "all") {
        for (const acc of curves.accountSeries) {
          if (acc.costValues.reduce((a, b) => a + b, 0) <= 0) continue;
          list.push({
            id: `hero-cost-${acc.providerId}`,
            label: acc.label,
            color: acc.accentColor,
            values: cumulative ? toCumulative(acc.costValues) : acc.costValues,
            fill: false,
            strokeWidth: 1.6,
          });
        }
      }
      return list;
    }

    if (selectedProviderId === "all" && curves.accountSeries.length > 0) {
      return curves.accountSeries.map((acc) => ({
        id: `hero-usage-${acc.providerId}`,
        label: acc.label,
        color: acc.accentColor,
        values: (usageWindowMode === "5h" ? acc.usage5hValues : acc.usageWeeklyValues).map(mapPct),
        fill: false,
        strokeWidth: 2,
      }));
    }

    const pickedColor =
      availableProviders.find((p) => p.providerId === selectedProviderId)?.accentColor ??
      theme.colors.statusSuccess;
    return [
      {
        id: "hero-usage-5h",
        label: "5h",
        color: pickedColor,
        values: curves.usagePoints.map((p) => mapPct(p.innerPct)),
        fill: true,
        strokeWidth: 2.3,
      },
      {
        id: "hero-usage-weekly",
        label: "Weekly",
        color: theme.colors.foregroundMuted,
        values: curves.usagePoints.map((p) => mapPct(p.outerPct)),
        fill: false,
        dashed: true,
        strokeWidth: 1.7,
      },
    ];
  }, [
    t,
    curves,
    heroMetric,
    cumulative,
    selectedProviderId,
    usageWindowMode,
    prefs.limitDisplayMode,
    availableProviders,
    theme.colors.accent,
    theme.colors.statusWarning,
    theme.colors.statusSuccess,
    theme.colors.foregroundMuted,
  ]);

  const activeAccount =
    selectedProviderId === "all"
      ? null
      : (availableProviders.find((p) => p.providerId === selectedProviderId) ?? null);

  const rangeCacheStats = useMemo(
    () =>
      computeCacheAndCostBreakdown({
        provider: selectedProviderId === "all" ? undefined : selectedProviderId,
        inputTokens: curves?.rangeInputTokens ?? data?.totals.inputTokens ?? 0,
        cachedInputTokens: curves?.rangeCachedTokens ?? data?.totals.cachedInputTokens ?? 0,
        outputTokens: curves?.rangeOutputTokens ?? data?.totals.outputTokens ?? 0,
      }),
    [
      selectedProviderId,
      curves?.rangeInputTokens,
      curves?.rangeCachedTokens,
      curves?.rangeOutputTokens,
      data?.totals.inputTokens,
      data?.totals.cachedInputTokens,
      data?.totals.outputTokens,
    ],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{
        padding: layout.compact ? 14 : 24,
        gap: 18,
        maxWidth: 1240,
        width: "100%",
        alignSelf: "center",
      }}
    >
      {/* Top Bar: Title + Floating Multi-Account Rings + Time Range + Refresh */}
      <View
        style={{
          flexDirection: layout.compact ? "column" : "row",
          alignItems: layout.compact ? "stretch" : "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSelectedProviderId("all");
              setSelectedGroup("auto");
            }}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 8,
              backgroundColor:
                selectedProviderId === "all" ? theme.colors.accent : theme.colors.surface1,
              borderWidth: 1,
              borderColor:
                selectedProviderId === "all" ? theme.colors.accent : theme.colors.border,
            }}
          >
            <Text
              style={{
                color:
                  selectedProviderId === "all"
                    ? theme.colors.accentForeground
                    : theme.colors.foreground,
                fontSize: 12,
                fontWeight: "700",
              }}
            >
              {t("dashboard.allCount", { count: availableProviders.length })}
            </Text>
          </Pressable>

          {availableProviders.length > 0 ? (
            <AccountRingRow
              providers={availableProviders}
              selectedProviderId={selectedProviderId === "all" ? null : selectedProviderId}
              displayMode={prefs.limitDisplayMode}
              theme={theme}
              ringSize={26}
              showLabels
              onSelect={(pid) => {
                setSelectedProviderId((cur) => (cur === pid ? "all" : pid));
                setSelectedGroup("auto");
              }}
            />
          ) : null}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              gap: 3,
              padding: 3,
              borderRadius: 9,
              backgroundColor: theme.colors.surface1,
              borderWidth: 1,
              borderColor: theme.colors.border,
            }}
          >
            {(["5h", "24h", "7d", "30d"] as const).map((r) => {
              const active = range === r;
              return (
                <Pressable
                  key={r}
                  accessibilityRole="button"
                  onPress={() => setRange(r)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 6,
                    backgroundColor: active ? theme.colors.surface2 : "transparent",
                  }}
                >
                  <Text
                    style={{
                      color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                      fontSize: 11,
                      fontWeight: active ? "700" : "500",
                    }}
                  >
                    {r.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.refreshAllA11y")}
            disabled={refreshing}
            onPress={handleRefresh}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 8,
              backgroundColor: theme.colors.surface2,
              opacity: refreshing ? 0.6 : 1,
            }}
          >
            <Icon name="RefreshCw" size={13} color={theme.colors.foreground} />
            <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>
              {refreshing ? t("common.refreshing") : t("common.refresh")}
            </Text>
          </Pressable>
        </View>
      </View>

      {error ? (
        <View
          style={{
            padding: 12,
            borderRadius: 10,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.statusDanger,
          }}
        >
          <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>
            {t("common.loadFailed", { message: error.message })}
          </Text>
        </View>
      ) : null}

      {/* Wide Telemetry Panel: 4 Clickable KPI Hero Tabs + Full-Width Curve */}
      <View
        style={{
          padding: layout.compact ? 14 : 18,
          borderRadius: 14,
          backgroundColor: theme.colors.surface1,
          borderWidth: 1,
          borderColor: theme.colors.border,
          gap: 14,
        }}
      >
        {/* 4 Clickable KPI Metric Tabs */}
        <View
          style={{
            flexDirection: layout.compact ? "column" : "row",
            gap: 10,
          }}
        >
          {/* KPI Tab 1: Token */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setHeroMetric("tokens")}
            style={{
              flex: 1,
              padding: 14,
              borderRadius: 11,
              backgroundColor:
                heroMetric === "tokens" ? theme.colors.surface0 : theme.colors.surface2,
              borderWidth: 1.5,
              borderColor:
                heroMetric === "tokens" ? theme.colors.accent : "transparent",
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                {t("modal.tokenKpi", { range: range.toUpperCase() })}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {t("stats.totalLabel")} {formatTokens(data?.totals.totalTokens ?? 0)}
              </Text>
            </View>
            <Text style={{ color: theme.colors.accent, fontSize: 24, fontWeight: "700" }}>
              {formatTokens(curves?.rangeTokens ?? data?.totals.totalTokens ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {t("stats.inShort")} {formatTokens(curves?.rangeInputTokens ?? 0)} · {t("stats.outShort")}{" "}
              {formatTokens(curves?.rangeOutputTokens ?? 0)} · {t("stats.cacheShort")}{" "}
              {formatTokens(curves?.rangeCachedTokens ?? 0)}
            </Text>
          </Pressable>

          {/* KPI Tab 2: Cache */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setHeroMetric("cache")}
            style={{
              flex: 1,
              padding: 14,
              borderRadius: 11,
              backgroundColor:
                heroMetric === "cache" ? theme.colors.surface0 : theme.colors.surface2,
              borderWidth: 1.5,
              borderColor:
                heroMetric === "cache" ? theme.colors.statusSuccess : "transparent",
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                {t("modal.cacheKpi", { range: range.toUpperCase() })}
              </Text>
              <Text style={{ color: theme.colors.statusSuccess, fontSize: 11, fontWeight: "600" }}>
                {rangeCacheStats.hitRatePct !== null
                  ? t("stats.hitRate", { pct: rangeCacheStats.hitRatePct.toFixed(1) })
                  : "0%"}
              </Text>
            </View>
            <Text style={{ color: theme.colors.statusSuccess, fontSize: 24, fontWeight: "700" }}>
              {formatTokens(curves?.rangeCachedTokens ?? data?.totals.cachedInputTokens ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {rangeCacheStats.savedUsd > 0
                ? t("stats.estSaved", { amount: formatCostUsdAlways(rangeCacheStats.savedUsd) })
                : t("stats.promptCacheHint")}
            </Text>
          </Pressable>

          {/* KPI Tab 3: API Cost */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setHeroMetric("cost")}
            style={{
              flex: 1,
              padding: 14,
              borderRadius: 11,
              backgroundColor:
                heroMetric === "cost" ? theme.colors.surface0 : theme.colors.surface2,
              borderWidth: 1.5,
              borderColor:
                heroMetric === "cost" ? theme.colors.statusWarning : "transparent",
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                {t("modal.costKpi", { range: range.toUpperCase() })}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {t("stats.totalCostLabel", {
                  amount: formatCostUsdAlways(data?.totals.estimatedApiCostUsd ?? 0),
                })}
              </Text>
            </View>
            <Text style={{ color: theme.colors.statusWarning, fontSize: 24, fontWeight: "700" }}>
              ≈ {formatCostUsdAlways(curves?.rangeEstimatedApiCostUsd ?? data?.totals.estimatedApiCostUsd ?? 0)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {t("stats.inCostBreakdown", {
                inCost: formatCostUsdAlways(rangeCacheStats.inputCostUsd),
                cacheCost: formatCostUsdAlways(rangeCacheStats.cachedCostUsd),
                outCost: formatCostUsdAlways(rangeCacheStats.outputCostUsd),
              })}
            </Text>
          </Pressable>

          {/* KPI Tab 4: Usage */}
          <Pressable
            accessibilityRole="tab"
            onPress={() => setHeroMetric("usage")}
            style={{
              flex: 1,
              padding: 14,
              borderRadius: 11,
              backgroundColor:
                heroMetric === "usage" ? theme.colors.surface0 : theme.colors.surface2,
              borderWidth: 1.5,
              borderColor:
                heroMetric === "usage"
                  ? (activeAccount?.accentColor ?? theme.colors.statusSuccess)
                  : "transparent",
              gap: 4,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, fontWeight: "600" }}>
                {t("modal.usageKpi")}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                {activeAccount
                  ? shortAccountChipLabel(activeAccount)
                  : t("dashboard.accountsCount", { count: availableProviders.length })}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: tightestLimit
                  ? toneColor(theme, tightestLimit.tone)
                  : theme.colors.statusSuccess,
                fontSize: 22,
                fontWeight: "700",
              }}
            >
              {tightestLimit
                ? `${tightestLimit.accountName} ${Math.round(tightestLimit.remainingPct)}%`
                : t("common.ok")}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {tightestLimit
                ? t("dashboard.tightestWindow", { window: tightestLimit.windowLabel })
                : t("dashboard.clickForTrend")}
            </Text>
          </Pressable>
        </View>

        {/* Chart Controls Row */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}>
            {heroMetric === "tokens"
              ? t("chart.titleTokens", {
                  prefix: activeAccount ? `${shortAccountChipLabel(activeAccount)} · ` : "",
                  mode: cumulative ? t("common.cumulative") : t("common.interval"),
                })
              : heroMetric === "cache"
                ? t("chart.titleCache", {
                    prefix: activeAccount ? `${shortAccountChipLabel(activeAccount)} · ` : "",
                    mode: cumulative ? t("common.cumulative") : t("common.interval"),
                  })
                : heroMetric === "cost"
                  ? t("chart.titleCost", {
                      prefix: activeAccount ? `${shortAccountChipLabel(activeAccount)} · ` : "",
                      mode: cumulative ? t("common.cumulative") : t("common.interval"),
                    })
                  : t("chart.titleUsage", {
                      prefix: activeAccount
                        ? `${shortAccountChipLabel(activeAccount)} · `
                        : `${t("common.allAccounts")} · `,
                      mode:
                        prefs.limitDisplayMode === "used"
                          ? t("common.usedPct")
                          : t("common.remainingPct"),
                    })}
          </Text>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {heroMetric !== "usage" ? (
              <View style={{ flexDirection: "row", gap: 4 }}>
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
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <Text
                        style={{
                          color: active
                            ? theme.colors.accentForeground
                            : theme.colors.foregroundMuted,
                          fontSize: 11,
                          fontWeight: "600",
                        }}
                      >
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <>
                {selectedProviderId === "all" ? (
                  <View style={{ flexDirection: "row", gap: 4 }}>
                    {(["5h", "weekly"] as const).map((wm) => {
                      const active = usageWindowMode === wm;
                      return (
                        <Pressable
                          key={wm}
                          accessibilityRole="button"
                          onPress={() => setUsageWindowMode(wm)}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                          }}
                        >
                          <Text
                            style={{
                              color: active
                                ? theme.colors.accentForeground
                                : theme.colors.foregroundMuted,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {wm === "5h" ? "5h" : "Weekly"}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                <View style={{ flexDirection: "row", gap: 4 }}>
                  {(
                    [
                      { id: "gemini", label: "Gemini" },
                      { id: "3p", label: "Claude / GPT" },
                    ] as const
                  ).map((g) => {
                    const active =
                      selectedGroup === g.id || (selectedGroup === "auto" && g.id === "gemini");
                    return (
                      <Pressable
                        key={g.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedGroup(g.id)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 6,
                          backgroundColor: active ? theme.colors.surface2 : "transparent",
                          borderWidth: 1,
                          borderColor: active ? theme.colors.border : "transparent",
                        }}
                      >
                        <Text
                          style={{
                            color: active
                              ? theme.colors.foreground
                              : theme.colors.foregroundMuted,
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          {g.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        </View>

        {/* FULL-WIDTH SPACIOUS T3 CODE CURVE */}
        <T3CurveChart
          labels={activeLabels}
          series={heroSeries}
          isPercent={heroMetric === "usage"}
          height={layout.compact ? 150 : 216}
          formatY={(v) =>
            heroMetric === "cost"
              ? formatCostUsdAlways(v)
              : heroMetric === "usage"
                ? `${Math.round(v)}%`
                : formatTokens(v)
          }
          theme={theme}
          chartId={`wide_${heroMetric}_${range}_${selectedProviderId}_${cumulative ? "c" : "i"}_${usageWindowMode}`}
        />
      </View>

      {/* Wide Account Limit Cards Grid (Gemini + Claude/GPT side-by-side) */}
      {visibleProviders.length > 0 ? (
        <View style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "700" }}>
              {activeAccount
                ? t("dashboard.accountDetailsTitle", { name: activeAccount.displayName })
                : t("dashboard.allAccountsOverview", { count: visibleProviders.length })}
            </Text>
            {activeAccount ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedProviderId("all")}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <Text style={{ color: theme.colors.foreground, fontSize: 11, fontWeight: "600" }}>
                  {t("dashboard.showAllAccounts")}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View
            style={{
              flexDirection: layout.compact ? "column" : "row",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            {visibleProviders.map((provider) => {
              const groups = splitProviderWindowGroups(provider, prefs.limitDisplayMode);
              return (
                <View
                  key={provider.providerId}
                  style={{
                    flexGrow: 1,
                    flexBasis: activeAccount ? "100%" : layout.compact ? "100%" : "31%",
                    minWidth: layout.compact ? undefined : 300,
                    padding: 14,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface1,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    gap: 12,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      setSelectedProviderId((cur) =>
                        cur === provider.providerId ? "all" : provider.providerId,
                      )
                    }
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1 }}>
                      <View
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: 5,
                          backgroundColor: provider.accentColor,
                        }}
                      />
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "700" }}
                      >
                        {provider.displayName}
                      </Text>
                    </View>
                    {provider.planLabel ? (
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                        {provider.planLabel}
                      </Text>
                    ) : null}
                  </Pressable>

                  <View
                    style={{
                      flexDirection: activeAccount && !layout.compact ? "row" : "column",
                      gap: 10,
                    }}
                  >
                    {groups.map((group) => {
                      const outerStr = group.dualRing.outerWindow
                        ? formatWindowPct(group.dualRing.outerWindow, prefs.limitDisplayMode, locale)
                        : null;
                      const innerStr = group.dualRing.innerWindow
                        ? formatWindowPct(group.dualRing.innerWindow, prefs.limitDisplayMode, locale)
                        : null;
                      const outerReset = formatResetCountdown(group.dualRing.outerWindow?.resetsAt, Date.now(), locale);
                      const innerReset = formatResetCountdown(group.dualRing.innerWindow?.resetsAt, Date.now(), locale);

                      return (
                        <View
                          key={group.id}
                          style={{
                            flex: activeAccount ? 1 : undefined,
                            padding: 10,
                            borderRadius: 9,
                            backgroundColor: theme.colors.surface0,
                            borderWidth: 1,
                            borderColor: theme.colors.border,
                            gap: 8,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}>
                            <DualRingGauge
                              outerPct={group.dualRing.outerPct}
                              innerPct={group.dualRing.innerPct}
                              outerTone={group.dualRing.outerTone}
                              innerTone={group.dualRing.innerTone}
                              accentColor={provider.accentColor}
                              theme={theme}
                              size={activeAccount ? 40 : 32}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text
                                style={{
                                  color: theme.colors.foreground,
                                  fontSize: 12,
                                  fontWeight: "700",
                                }}
                              >
                                {group.title}
                              </Text>
                              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                                {innerStr ? (
                                  <Text
                                    style={{
                                      color: toneColor(theme, group.dualRing.innerTone),
                                      fontSize: 12,
                                      fontWeight: "600",
                                    }}
                                  >
                                    5h {innerStr}
                                  </Text>
                                ) : null}
                                {outerStr ? (
                                  <Text
                                    style={{
                                      color: toneColor(theme, group.dualRing.outerTone),
                                      fontSize: 12,
                                      fontWeight: "600",
                                    }}
                                  >
                                    Weekly {outerStr}
                                  </Text>
                                ) : null}
                              </View>
                              {innerReset || outerReset ? (
                                <Text
                                  numberOfLines={1}
                                  style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}
                                >
                                  {innerReset ? `5h: ${innerReset}` : ""}
                                  {innerReset && outerReset ? " · " : ""}
                                  {outerReset ? `Weekly: ${outerReset}` : ""}
                                </Text>
                              ) : null}
                            </View>
                          </View>

                          {activeAccount && group.windows.length > 0 ? (
                            <View style={{ gap: 6 }}>
                              {group.windows.map((win) => (
                                <LimitWindowRow
                                  key={win.id}
                                  window={win}
                                  displayMode={prefs.limitDisplayMode}
                                  theme={theme}
                                  compact
                                />
                              ))}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Bottom Tabs: Projects & Sessions */}
      <View
        style={{
          flexDirection: "row",
          gap: 6,
          padding: 4,
          borderRadius: 10,
          backgroundColor: theme.colors.surface1,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        {(
          [
            { id: "projects", label: t("dashboard.tabProjects"), count: data?.projects.length },
            { id: "sessions", label: t("dashboard.tabSessions"), count: visibleSessions.length },
          ] as const
        ).map((item) => {
          const active = detailTab === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setDetailTab(item.id)}
              style={{
                flex: 1,
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderRadius: 7,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: active ? theme.colors.accent : "transparent",
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: active ? theme.colors.accentForeground : theme.colors.foregroundMuted,
                  fontSize: 13,
                  fontWeight: active ? "700" : "500",
                }}
              >
                {item.label}
                {typeof item.count === "number" ? ` (${item.count})` : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading && !data ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
          {t("common.loadingData")}
        </Text>
      ) : null}

      {/* Projects List */}
      {detailTab === "projects" && data ? (
        <View style={{ gap: 10 }}>
          {data.projects.length === 0 ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
              {t("dashboard.noProjects")}
            </Text>
          ) : (
            data.projects.map((project) => {
              const sharePct =
                maxProjectTokens > 0
                  ? Math.max(2, Math.round((project.totalTokens / maxProjectTokens) * 100))
                  : 0;
              const estCost = formatCostUsd(project.estimatedApiCostUsd);
              const projectWorkspaces = data.workspaces.filter(
                (w) =>
                  w.projectId === project.projectId ||
                  (!w.projectId && w.projectName === project.projectName),
              );
              return (
                <View
                  key={project.projectId}
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    backgroundColor: theme.colors.surface1,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "700" }}
                      >
                        {project.projectName}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}
                      >
                        {project.projectRootPath ||
                          t("dashboard.workspacesCount", { count: project.workspaceCount })}{" "}
                        · {t("dashboard.sessionsCount", { count: project.sessionCount })}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <Text
                        style={{ color: theme.colors.accent, fontSize: 16, fontWeight: "700" }}
                      >
                        {formatTokens(project.totalTokens)}
                      </Text>
                      {estCost ? (
                        <Text
                          style={{
                            color: theme.colors.statusWarning,
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          API ≈ {estCost}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  {project.totalTokens > 0 ? (
                    <ProgressBar pct={sharePct} color={theme.colors.accent} theme={theme} height={5} />
                  ) : null}

                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      {t("stats.inputLabel")}: {formatExactTokens(project.inputTokens)}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                      {t("stats.outputLabel")}: {formatExactTokens(project.outputTokens)}
                    </Text>
                    {project.cachedInputTokens > 0 ? (
                      <Text style={{ color: theme.colors.statusSuccess, fontSize: 12 }}>
                        {t("stats.cacheHits")}: {formatExactTokens(project.cachedInputTokens)} (
                        {(
                          computeCacheAndCostBreakdown({
                            inputTokens: project.inputTokens,
                            cachedInputTokens: project.cachedInputTokens,
                            outputTokens: project.outputTokens,
                          }).hitRatePct ?? 0
                        ).toFixed(1)}
                        %)
                      </Text>
                    ) : null}
                  </View>

                  {projectWorkspaces.length > 0 ? (
                    <View
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: theme.colors.border,
                        paddingTop: 8,
                        gap: 6,
                      }}
                    >
                      {projectWorkspaces.slice(0, 6).map((ws) => {
                        const wsCost = formatCostUsd(ws.estimatedApiCostUsd);
                        return (
                          <Pressable
                            key={ws.workspaceId}
                            accessibilityRole="button"
                            onPress={() =>
                              navigation?.openWorkspace({ workspaceId: ws.workspaceId })
                            }
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              paddingVertical: 3,
                            }}
                          >
                            <Text
                              numberOfLines={1}
                              style={{ color: theme.colors.foreground, fontSize: 12, flex: 1 }}
                            >
                              {ws.workspaceName} ({t("dashboard.sessionsCount", { count: ws.sessionCount })})
                            </Text>
                            <Text
                              style={{
                                color: theme.colors.foregroundMuted,
                                fontSize: 12,
                                fontWeight: "600",
                              }}
                            >
                              {formatTokens(ws.totalTokens)}
                              {wsCost ? ` · ≈${wsCost}` : ""}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      ) : null}

      {/* Sessions List */}
      {detailTab === "sessions" && data ? (
        <View style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              {t("dashboard.clickToOpenSession")}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIncludeArchived((v) => !v)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
                backgroundColor: theme.colors.surface2,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
                {includeArchived ? t("dashboard.hideArchived") : t("dashboard.showArchived")}
              </Text>
            </Pressable>
          </View>

          {visibleSessions.length === 0 ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
              {t("dashboard.noSessions")}
            </Text>
          ) : (
            visibleSessions.map((session) => {
              const effTokens = effectiveSessionTokens(session);
              const limitMatch = matchModelLimit(
                data.providers,
                session.provider,
                session.model,
              );
              const limitLabel = limitMatch.primaryWindow
                ? formatWindowPct(limitMatch.primaryWindow, prefs.limitDisplayMode, locale)
                : null;
              const estCost = formatCostUsd(session.estimatedApiCostUsd);

              return (
                <Pressable
                  key={session.agentId}
                  accessibilityRole="button"
                  onPress={() => navigation?.openAgent({ agentId: session.agentId })}
                  style={{
                    padding: 13,
                    borderRadius: 11,
                    backgroundColor: theme.colors.surface1,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    gap: 8,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: theme.colors.foreground,
                          fontSize: 14,
                          fontWeight: "600",
                        }}
                      >
                        {session.title}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
                      >
                        {session.projectName} · {shortProviderName(session.provider)}
                        {session.model ? ` / ${session.model}` : ""}
                        {session.archived ? ` · ${t("common.archived")}` : ""}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <Text
                        style={{
                          color: theme.colors.accent,
                          fontSize: 15,
                          fontWeight: "700",
                        }}
                      >
                        {formatTokens(effTokens)}
                      </Text>
                      {estCost ? (
                        <Text
                          style={{
                            color: theme.colors.statusWarning,
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          ≈ {estCost}
                        </Text>
                      ) : null}
                      {limitLabel ? (
                        <Text
                          style={{
                            color: toneColor(theme, limitMatch.tone),
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          {t("dashboard.limitPrefix", { label: limitLabel })}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                      {t("stats.inputLabel")} {formatTokens(session.inputTokens)}
                    </Text>
                    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                      {t("stats.outputLabel")} {formatTokens(session.outputTokens)}
                    </Text>
                    {session.cachedInputTokens > 0 ? (
                      <Text style={{ color: theme.colors.statusSuccess, fontSize: 11 }}>
                        {t("stats.cacheHits")} {formatTokens(session.cachedInputTokens)} (
                        {(
                          computeCacheAndCostBreakdown({
                            model: session.model,
                            provider: session.provider,
                            inputTokens: session.inputTokens,
                            cachedInputTokens: session.cachedInputTokens,
                            outputTokens: session.outputTokens,
                          }).hitRatePct ?? 0
                        ).toFixed(1)}
                        %)
                      </Text>
                    ) : null}
                    {session.turnCount > 0 ? (
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                        {t("stats.turnsCount", { count: session.turnCount })}
                      </Text>
                    ) : null}
                  </View>

                  <ContextWindowBar
                    usedTokens={session.contextWindowUsedTokens}
                    maxTokens={session.contextWindowMaxTokens}
                    theme={theme}
                  />
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}
