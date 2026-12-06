import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";
import type { ProviderLimitWindow } from "../shared/contracts";
import {
  formatContextPct,
  formatCostUsd,
  formatResetCountdown,
  formatTokens,
  formatWindowPct,
  resolveWindowPercentages,
  resolveWindowTone,
} from "../shared/format";
import { computeCacheAndCostBreakdown } from "../shared/pricing";
import { toneColor } from "./hooks";
import { messages } from "./messages";

export function ProgressBar({
  pct,
  color,
  theme,
  height = 6,
}: {
  pct: number;
  color: string;
  theme: PluginTheme;
  height?: number;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <View
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          height: "100%",
          width: `${clamped}%`,
          borderRadius: height / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function LimitWindowRow({
  window: quotaWindow,
  displayMode,
  theme,
  compact = false,
}: {
  window: ProviderLimitWindow;
  displayMode: "remaining" | "used";
  theme: PluginTheme;
  compact?: boolean;
}) {
  const { t, locale } = useTranslation(messages);
  const { remainingPct, usedPct } = resolveWindowPercentages(quotaWindow);
  const tone = resolveWindowTone(quotaWindow);
  const color = toneColor(theme, tone);
  const pctLabel = formatWindowPct(quotaWindow, displayMode, locale) ?? t("common.noData");
  const resetText = formatResetCountdown(quotaWindow.resetsAt, Date.now(), locale);
  const barPct = displayMode === "used" ? (usedPct ?? 0) : (remainingPct ?? 0);

  return (
    <View style={{ gap: 4 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            color: theme.colors.foreground,
            fontSize: compact ? 12 : 13,
            fontWeight: "500",
          }}
        >
          {quotaWindow.label}
        </Text>
        <Text
          style={{
            color,
            fontSize: compact ? 12 : 13,
            fontWeight: "600",
          }}
        >
          {pctLabel}
        </Text>
      </View>
      <ProgressBar pct={barPct} color={color} theme={theme} height={compact ? 5 : 6} />
      {resetText ? (
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: 11,
          }}
        >
          {resetText}
        </Text>
      ) : null}
    </View>
  );
}

export function ContextWindowBar({
  usedTokens,
  maxTokens,
  theme,
}: {
  usedTokens: number | null;
  maxTokens: number | null;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const pct = formatContextPct(usedTokens, maxTokens);
  if (pct === null || usedTokens === null || maxTokens === null) return null;

  const color =
    pct >= 90
      ? theme.colors.statusDanger
      : pct >= 75
        ? theme.colors.statusWarning
        : theme.colors.accent;

  return (
    <View style={{ gap: 4 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {t("stats.contextWindow")}
        </Text>
        <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
          {formatTokens(usedTokens)} / {formatTokens(maxTokens)} ({pct}%)
        </Text>
      </View>
      <ProgressBar pct={pct} color={color} theme={theme} height={5} />
    </View>
  );
}

export function TokenStatGrid({
  inputTokens,
  cachedInputTokens,
  outputTokens,
  totalTokens,
  estimatedApiCostUsd,
  totalCostUsd,
  turnCount,
  model,
  provider,
  theme,
}: {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedApiCostUsd?: number;
  totalCostUsd?: number;
  turnCount?: number;
  model?: string | null;
  provider?: string | null;
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const realCostText = formatCostUsd(totalCostUsd);
  const estCostText = formatCostUsd(estimatedApiCostUsd);
  const cacheStats = useMemo(
    () =>
      computeCacheAndCostBreakdown({
        model,
        provider,
        inputTokens,
        cachedInputTokens,
        outputTokens,
        reportedCostUsd: totalCostUsd,
      }),
    [model, provider, inputTokens, cachedInputTokens, outputTokens, totalCostUsd],
  );
  const savedCostText = formatCostUsd(cacheStats.savedUsd);

  const items = useMemo(() => {
    const list: Array<{
      label: string;
      value: string;
      sub?: string;
      tone?: "accent" | "warn" | "success";
    }> = [
      { label: t("stats.totalTokens"), value: formatTokens(totalTokens), tone: "accent" },
      { label: t("stats.inOut"), value: `${formatTokens(inputTokens)} / ${formatTokens(outputTokens)}` },
      {
        label: t("stats.cacheHits"),
        value: formatTokens(cachedInputTokens),
        sub:
          cacheStats.hitRatePct !== null
            ? t("stats.hitRate", { pct: cacheStats.hitRatePct.toFixed(1) })
            : undefined,
        tone: cachedInputTokens > 0 ? "success" : undefined,
      },
      {
        label: realCostText ? t("stats.actualCost") : t("stats.estApiCost"),
        value: realCostText ?? (estCostText ? `≈ ${estCostText}` : "$0.00"),
        sub: savedCostText ? t("stats.cacheSaved", { amount: savedCostText }) : undefined,
        tone: "warn",
      },
    ];
    if (typeof turnCount === "number" && turnCount > 0) {
      list.push({ label: t("stats.turns"), value: `${turnCount}` });
    }
    return list;
  }, [
    t,
    totalTokens,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheStats.hitRatePct,
    turnCount,
    realCostText,
    estCostText,
    savedCostText,
  ]);

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((item) => (
        <View
          key={item.label}
          style={{
            minWidth: 96,
            flexGrow: 1,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
            gap: 2,
          }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>{item.label}</Text>
          <Text
            style={{
              color:
                item.tone === "accent"
                  ? theme.colors.accent
                  : item.tone === "warn"
                    ? theme.colors.statusWarning
                    : item.tone === "success"
                      ? theme.colors.statusSuccess
                      : theme.colors.foreground,
              fontSize: 14,
              fontWeight: "700",
            }}
          >
            {item.value}
          </Text>
          {item.sub ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>{item.sub}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function SectionTitle({
  icon,
  title,
  trailing,
  theme,
}: {
  icon: string;
  title: string;
  trailing?: React.ReactNode;
  theme: PluginTheme;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
        <Icon name={icon} size={14} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: 12,
            fontWeight: "600",
          }}
        >
          {title}
        </Text>
      </View>
      {trailing ?? null}
    </View>
  );
}
