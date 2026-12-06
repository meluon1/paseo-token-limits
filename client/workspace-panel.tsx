import {
  useTranslation,
  useWorkspace,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  effectiveSessionTokens,
  formatCostUsd,
  formatTokens,
  formatWindowPct,
  matchModelLimit,
  shortProviderName,
} from "../shared/format";
import { ContextWindowBar, LimitWindowRow, SectionTitle, TokenStatGrid } from "./components";
import { toneColor, useUsageOverview } from "./hooks";
import { messages } from "./messages";

export function WorkspaceUsagePanel({
  theme,
  layout,
  workspaceId,
  navigation,
}: PluginWorkspacePanelProps) {
  const { t, locale } = useTranslation(messages);
  const { data, isLoading, forceRefresh, prefs } = useUsageOverview();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);

  const workspace = useWorkspace(workspaceId, (ws) => ({
    name: ws.title || ws.name,
    projectId: ws.projectId,
    projectDisplayName: ws.projectDisplayName,
  }));

  const wsSessions = useMemo(
    () => (data?.sessions ?? []).filter((s) => s.workspaceId === workspaceId),
    [data?.sessions, workspaceId],
  );

  const wsStats = useMemo(
    () => data?.workspaces.find((w) => w.workspaceId === workspaceId) ?? null,
    [data?.workspaces, workspaceId],
  );

  const projectStats = useMemo(() => {
    if (!data?.projects) return null;
    if (workspace?.projectId) {
      const found = data.projects.find((p) => p.projectId === workspace.projectId);
      if (found) return found;
    }
    if (workspace?.projectDisplayName) {
      return data.projects.find((p) => p.projectName === workspace.projectDisplayName) ?? null;
    }
    return null;
  }, [data?.projects, workspace]);

  const activeProviders = useMemo(() => {
    const usedIds = new Set(wsSessions.map((s) => s.provider));
    const reports = data?.providers ?? [];
    if (usedIds.size === 0) return reports;
    const matched = reports.filter((r) =>
      [...usedIds].some(
        (id) =>
          r.providerId.toLowerCase() === id.toLowerCase() ||
          id.toLowerCase().startsWith(`${r.providerId.toLowerCase()}-`),
      ),
    );
    return matched.length > 0 ? matched : reports;
  }, [data?.providers, wsSessions]);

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

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 14 : 20, gap: 16 }}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 18, fontWeight: "700" }}>
            {workspace?.name ?? t("workspace.currentWorkspace")}
          </Text>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {t("workspace.projectPrefix", {
              name: workspace?.projectDisplayName ?? projectStats?.projectName ?? t("common.ungrouped"),
            })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.refreshUsageA11y")}
          disabled={refreshing}
          onPress={handleRefresh}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: theme.colors.surface2,
            opacity: refreshing ? 0.6 : 1,
          }}
        >
          <Icon name="RefreshCw" size={14} color={theme.colors.foreground} />
          <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "600" }}>
            {refreshing ? t("common.refreshing") : t("common.refresh")}
          </Text>
        </Pressable>
      </View>

      {isLoading && !data ? (
        <Text style={{ color: theme.colors.foregroundMuted }}>{t("workspace.loading")}</Text>
      ) : null}

      {/* Workspace & Project totals */}
      <View style={{ gap: 10 }}>
        <SectionTitle icon="Coins" title={t("workspace.workspaceTokens")} theme={theme} />
        <TokenStatGrid
          inputTokens={wsStats?.inputTokens ?? 0}
          cachedInputTokens={wsStats?.cachedInputTokens ?? 0}
          outputTokens={wsStats?.outputTokens ?? 0}
          totalTokens={wsStats?.totalTokens ?? 0}
          estimatedApiCostUsd={wsStats?.estimatedApiCostUsd ?? 0}
          totalCostUsd={wsStats?.totalCostUsd ?? 0}
          theme={theme}
        />
        {projectStats ? (
          <View
            style={{
              padding: 10,
              borderRadius: 8,
              backgroundColor: theme.colors.surface1,
              borderWidth: 1,
              borderColor: theme.colors.border,
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
              {t("workspace.parentProjectTotal", {
                name: projectStats.projectName,
                count: projectStats.sessionCount,
              })}
            </Text>
            <Text style={{ color: theme.colors.accent, fontSize: 13, fontWeight: "700" }}>
              {formatTokens(projectStats.totalTokens)}
              {formatCostUsd(projectStats.estimatedApiCostUsd)
                ? ` · ≈${formatCostUsd(projectStats.estimatedApiCostUsd)}`
                : ""}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Sessions inside this workspace */}
      <View style={{ gap: 10 }}>
        <SectionTitle
          icon="MessageSquare"
          title={t("workspace.workspaceSessions", { count: wsSessions.length })}
          theme={theme}
        />
        {wsSessions.length === 0 ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            {t("workspace.noWorkspaceSessions")}
          </Text>
        ) : (
          wsSessions.map((session) => {
            const match = matchModelLimit(data?.providers ?? [], session.provider, session.model);
            const pctText = match.primaryWindow
              ? formatWindowPct(match.primaryWindow, prefs.limitDisplayMode, locale)
              : null;
            const badgeColor = toneColor(theme, match.tone);
            return (
              <Pressable
                key={session.agentId}
                accessibilityRole="button"
                onPress={() => navigation?.openAgent({ agentId: session.agentId })}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  backgroundColor: theme.colors.surface1,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: theme.colors.foreground,
                      fontSize: 14,
                      fontWeight: "600",
                    }}
                  >
                    {session.title}
                  </Text>
                  <Text style={{ color: theme.colors.accent, fontSize: 13, fontWeight: "700" }}>
                    {formatTokens(effectiveSessionTokens(session))}
                    {formatCostUsd(session.estimatedApiCostUsd)
                      ? ` · ≈${formatCostUsd(session.estimatedApiCostUsd)}`
                      : ""}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                    {shortProviderName(session.provider)}
                    {session.model ? ` / ${session.model}` : ""}
                  </Text>
                  {pctText ? (
                    <Text style={{ color: badgeColor, fontSize: 12, fontWeight: "600" }}>
                      {match.primaryWindow?.shortLabel || match.primaryWindow?.label}: {pctText}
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

      {/* Active Provider Limits */}
      <View style={{ gap: 10 }}>
        <SectionTitle icon="Gauge" title={t("workspace.relatedLimits")} theme={theme} />
        {activeProviders.map((provider) => (
          <View
            key={`${provider.providerId}:${provider.displayName}`}
            style={{
              padding: 12,
              borderRadius: 10,
              backgroundColor: theme.colors.surface1,
              borderWidth: 1,
              borderColor: theme.colors.border,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "700" }}>
                {provider.displayName}
              </Text>
              {provider.planLabel ? (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
                  {provider.planLabel}
                </Text>
              ) : null}
            </View>
            {provider.windows.length > 0 ? (
              provider.windows.map((w) => (
                <LimitWindowRow
                  key={w.id}
                  window={w}
                  displayMode={prefs.limitDisplayMode}
                  theme={theme}
                  compact
                />
              ))
            ) : (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {provider.error ?? t("workspace.noLimitWindows")}
              </Text>
            )}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
