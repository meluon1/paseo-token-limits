import { useQueryClient } from "@tanstack/react-query";
import {
  useRpc,
  useSettings,
  useTranslation,
  type PluginSurfaceProps,
  type SettingsState,
} from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  preferences,
  resetLedgerRpc,
  type ProviderLimitReport,
} from "../shared/contracts";
import { resolveDualRingState } from "../shared/format";
import {
  CURVES_QUERY_KEY,
  OVERVIEW_QUERY_KEY,
  publishPreferences,
  useUsageOverview,
} from "./hooks";
import { messages } from "./messages";
import { DualRingGauge } from "./svg-charts";

type ReadySettings = Extract<SettingsState<typeof preferences.schema>, { status: "ready" }>;

const COLOR_SWATCHES = [
  "#eb2525",
  "#f97316",
  "#f59e0b",
  "#eab308",
  "#9ef471",
  "#22c55e",
  "#1c4a12",
  "#09f5cd",
  "#38bdf8",
  "#60a5fa",
  "#a78bfa",
  "#eb25e0",
] as const;

function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (/^#[0-9a-f]{6}$/i.test(withHash)) return withHash.toLowerCase();
  return null;
}

function AccountColorRow({
  provider,
  overrideColor,
  displayMode,
  disabled,
  theme,
  onSetColor,
  onResetColor,
}: {
  provider: ProviderLimitReport;
  overrideColor: string | undefined;
  displayMode: "remaining" | "used";
  disabled: boolean;
  theme: PluginSurfaceProps["theme"];
  onSetColor: (hex: string) => void;
  onResetColor: () => void;
}) {
  const { t } = useTranslation(messages);
  const activeColor = overrideColor ?? provider.accentColor;
  const [hexDraft, setHexDraft] = useState(activeColor);
  const [hexError, setHexError] = useState<string | null>(null);

  const ring = resolveDualRingState({
    providers: [provider],
    providerId: provider.providerId,
    displayMode,
    preferGeminiOnAntigravity: true,
  });

  const handleApplyHex = () => {
    const parsed = normalizeHex(hexDraft);
    if (!parsed) {
      setHexError(t("settings.invalidHex"));
      return;
    }
    setHexError(null);
    setHexDraft(parsed);
    onSetColor(parsed);
  };

  return (
    <View
      style={{
        paddingVertical: 12,
        paddingHorizontal: 14,
        gap: 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
          <DualRingGauge
            outerPct={ring.outerPct}
            innerPct={ring.innerPct}
            outerTone={ring.outerTone}
            innerTone={ring.innerTone}
            accentColor={activeColor}
            theme={theme}
            size={26}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.foreground, fontSize: 13, fontWeight: "600" }}
            >
              {provider.displayName}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
              {t("settings.currentColor", { hex: activeColor })}
              {overrideColor
                ? t("settings.customColorMeta", { defaultHex: provider.defaultAccentColor })
                : t("settings.defaultColorMeta")}
            </Text>
          </View>
        </View>
        {overrideColor ? (
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => {
              setHexDraft(provider.defaultAccentColor);
              setHexError(null);
              onResetColor();
            }}
            style={{
              paddingHorizontal: 9,
              paddingVertical: 5,
              borderRadius: 6,
              backgroundColor: theme.colors.surface2,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 11, fontWeight: "500" }}>
              {t("settings.resetDefault")}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {COLOR_SWATCHES.map((hex) => {
          const selected = activeColor.toLowerCase() === hex.toLowerCase();
          return (
            <Pressable
              key={hex}
              accessibilityRole="button"
              accessibilityLabel={t("settings.setColorA11y", { name: provider.displayName, hex })}
              disabled={disabled}
              onPress={() => {
                setHexDraft(hex);
                setHexError(null);
                onSetColor(hex);
              }}
              style={{
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: hex,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: selected ? 2.5 : 1,
                borderColor: selected ? theme.colors.foreground : theme.colors.border,
                opacity: disabled ? 0.5 : 1,
              }}
            />
          );
        })}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View
          style={{
            width: 20,
            height: 20,
            borderRadius: 6,
            backgroundColor: normalizeHex(hexDraft) ?? activeColor,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}
        />
        <TextInput
          value={hexDraft}
          onChangeText={(text) => {
            setHexDraft(text);
            if (hexError) setHexError(null);
          }}
          placeholder="#38bdf8"
          placeholderTextColor={theme.colors.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!disabled}
          style={{
            width: 110,
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: hexError ? theme.colors.statusDanger : theme.colors.border,
            backgroundColor: theme.colors.surface0,
            color: theme.colors.foreground,
            fontSize: 12,
          }}
        />
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={handleApplyHex}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 6,
            backgroundColor: theme.colors.accent,
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Text style={{ color: theme.colors.accentForeground, fontSize: 11, fontWeight: "600" }}>
            {t("settings.applyHex")}
          </Text>
        </Pressable>
        {hexError ? (
          <Text style={{ color: theme.colors.statusDanger, fontSize: 11, flex: 1 }}>
            {hexError}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ReadyPreferencesView({
  settings,
  theme,
}: {
  settings: ReadySettings;
  theme: PluginSurfaceProps["theme"];
}) {
  const { t } = useTranslation(messages);
  const resetLedger = useRpc(resetLedgerRpc);
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: overviewData } = useUsageOverview();
  const [clearing, setClearing] = useState(false);

  const displayModeOptions = useMemo(
    () => [
      { label: t("settings.displayRemaining"), value: "remaining" as const },
      { label: t("settings.displayUsed"), value: "used" as const },
    ],
    [t],
  );

  const ringClickOptions = useMemo(
    () => [
      { label: t("settings.ringClickModal"), value: "modal" as const },
      { label: t("settings.ringClickDashboard"), value: "dashboard" as const },
    ],
    [t],
  );

  const refreshOptions = useMemo(
    () => [
      { label: t("settings.refresh30s"), value: "30" },
      { label: t("settings.refresh60s"), value: "60" },
      { label: t("settings.refresh2m"), value: "120" },
      { label: t("settings.refresh5m"), value: "300" },
    ],
    [t],
  );

  const savePatch = useCallback(
    async (patch: Partial<ReadySettings["values"]>) => {
      const next = { ...settings.values, ...patch };
      const ok = await settings.save(next, settings.revision);
      if (ok) {
        publishPreferences(next);
        if (patch.accountColors !== undefined) {
          await queryClient.invalidateQueries({ queryKey: OVERVIEW_QUERY_KEY });
          await queryClient.invalidateQueries({ queryKey: CURVES_QUERY_KEY });
        }
      }
    },
    [queryClient, settings],
  );

  const handleSetAccountColor = useCallback(
    (providerId: string, hex: string) => {
      const nextColors = { ...settings.values.accountColors, [providerId]: hex };
      void savePatch({ accountColors: nextColors });
    },
    [savePatch, settings.values.accountColors],
  );

  const handleResetAccountColor = useCallback(
    (providerId: string) => {
      const nextColors = { ...settings.values.accountColors };
      delete nextColors[providerId];
      void savePatch({ accountColors: nextColors });
    },
    [savePatch, settings.values.accountColors],
  );

  const handleResetLedger = useCallback(async () => {
    if (clearing) return;
    setClearing(true);
    try {
      const result = await resetLedger({ scope: "all" });
      await queryClient.invalidateQueries({ queryKey: OVERVIEW_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: CURVES_QUERY_KEY });
      toast.show(t("settings.clearedToast", { count: result.clearedCount }), { variant: "success" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.clearFailed"));
    } finally {
      setClearing(false);
    }
  }, [clearing, queryClient, resetLedger, t, toast]);

  const providers = overviewData?.providers ?? [];

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title={t("settings.sectionDisplay")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.displayModeLabel")}
            hint={t("settings.displayModeHint")}
            value={settings.values.limitDisplayMode}
            options={displayModeOptions}
            disabled={settings.saving}
            onValueChange={(limitDisplayMode) => void savePatch({ limitDisplayMode })}
          />
          <SettingsSelect
            label={t("settings.ringClickLabel")}
            hint={t("settings.ringClickHint")}
            value={settings.values.ringClickAction}
            options={ringClickOptions}
            disabled={settings.saving}
            onValueChange={(ringClickAction) => void savePatch({ ringClickAction })}
          />
          <SettingsSelect
            label={t("settings.refreshLabel")}
            hint={t("settings.refreshHint")}
            value={String(settings.values.refreshIntervalSec)}
            options={refreshOptions}
            disabled={settings.saving}
            onValueChange={(raw) => void savePatch({ refreshIntervalSec: Number(raw) || 60 })}
          />
          <SettingsSwitch
            label={t("settings.showRingsLabel")}
            hint={t("settings.showRingsHint")}
            value={settings.values.showAccountsIsland}
            disabled={settings.saving}
            onValueChange={(showAccountsIsland) => void savePatch({ showAccountsIsland })}
          />
          <SettingsSwitch
            label={t("settings.showBadgeLabel")}
            hint={t("settings.showBadgeHint")}
            value={settings.values.showWorkspaceBadge}
            disabled={settings.saving}
            onValueChange={(showWorkspaceBadge) => void savePatch({ showWorkspaceBadge })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionColors")}>
        <SettingsCard>
          {providers.length === 0 ? (
            <View style={{ padding: 14 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
                {t("settings.loadingAccounts")}
              </Text>
            </View>
          ) : (
            providers.map((prov) => (
              <AccountColorRow
                key={prov.providerId}
                provider={prov}
                overrideColor={settings.values.accountColors[prov.providerId]}
                displayMode={settings.values.limitDisplayMode}
                disabled={settings.saving}
                theme={theme}
                onSetColor={(hex) => handleSetAccountColor(prov.providerId, hex)}
                onResetColor={() => handleResetAccountColor(prov.providerId)}
              />
            ))
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionData")}>
        <SettingsCard>
          <SettingsAction
            label={t("settings.resetLedgerLabel")}
            hint={t("settings.resetLedgerHint")}
            actionLabel={clearing ? t("settings.clearingBtn") : t("settings.resetLedgerBtn")}
            disabled={clearing}
            onPress={() => void handleResetLedger()}
          />
        </SettingsCard>
      </SettingsSection>

      {settings.saveError ? (
        <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>
          {settings.saveError}
        </Text>
      ) : null}
    </View>
  );
}

export function TokenLimitSettings({ theme }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(preferences);
  if (settings.status === "loading") {
    return <Text style={{ color: theme.colors.foregroundMuted }}>{t("common.loadingSettings")}</Text>;
  }
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("nav.settingsTitle")}>
        <Text style={{ color: theme.colors.statusDanger }}>{settings.error}</Text>
        <SettingsAction
          label={t("settings.reloadSettings")}
          actionLabel={t("settings.retry")}
          onPress={() => void settings.reload()}
        />
        {settings.status === "invalid" ? (
          <SettingsAction
            label={t("settings.restoreDefaults")}
            actionLabel={t("settings.reset")}
            onPress={() => void settings.reset()}
          />
        ) : null}
      </SettingsSection>
    );
  }
  return <ReadyPreferencesView settings={settings} theme={theme} />;
}
