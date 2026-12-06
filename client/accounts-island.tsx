import {
  useComposer,
  useTranslation,
  type PluginComposerItemProps,
} from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { findProviderReport, resolveDualRingState } from "../shared/format";
import { useUsageOverview } from "./hooks";
import { messages } from "./messages";
import { UsageDetailBody } from "./popovers";
import { DualRingGauge } from "./svg-charts";

export function createAccountsIslandComposerItem(
  openDashboard: (providerId?: string) => void,
) {
  return function AccountsIslandStrip({ theme }: PluginComposerItemProps) {
    const composer = useComposer();
    const { t } = useTranslation(messages);
    const { data, prefs } = useUsageOverview();
    const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
    const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (navTimerRef.current) {
          clearTimeout(navTimerRef.current);
          navTimerRef.current = null;
        }
      };
    }, []);

    const providers = useMemo(
      () => (data?.providers ?? []).filter((p) => p.status === "available" && p.windows.length > 0),
      [data?.providers],
    );

    const activeProviderId = useMemo(
      () => findProviderReport(providers, composer.agent.provider)?.providerId ?? null,
      [providers, composer.agent.provider],
    );

    const handleCloseModal = useCallback(() => {
      setSelectedProviderId(null);
    }, []);

    const handleOpenDashboard = useCallback(
      (providerId?: string) => {
        setSelectedProviderId(null);
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        navTimerRef.current = setTimeout(() => {
          navTimerRef.current = null;
          openDashboard(providerId);
        }, 120);
      },
      [],
    );

    if (!prefs.showAccountsIsland || providers.length === 0) {
      return null;
    }

    return (
      <>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 2,
          }}
        >
          {providers.map((prov) => {
            const ring = resolveDualRingState({
              providers: [prov],
              providerId: prov.providerId,
              displayMode: prefs.limitDisplayMode,
              preferGeminiOnAntigravity: true,
            });
            const isCurrent = activeProviderId === prov.providerId;
            return (
              <Pressable
                key={prov.providerId}
                accessibilityRole="button"
                accessibilityLabel={`${prov.displayName} 5h ${ring.innerPct !== null ? Math.round(ring.innerPct) : "--"}% Weekly ${ring.outerPct !== null ? Math.round(ring.outerPct) : "--"}%`}
                onPress={() => {
                  if (prefs.ringClickAction === "dashboard") {
                    openDashboard(prov.providerId);
                  } else {
                    setSelectedProviderId(prov.providerId);
                  }
                }}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 1,
                  opacity: isCurrent || !activeProviderId ? 1 : 0.82,
                }}
              >
                <DualRingGauge
                  outerPct={ring.outerPct}
                  innerPct={ring.innerPct}
                  outerTone={ring.outerTone}
                  innerTone={ring.innerTone}
                  accentColor={prov.accentColor}
                  theme={theme}
                  size={19}
                />
              </Pressable>
            );
          })}
        </View>

        {selectedProviderId !== null ? (
          <Modal
            title={t("modal.title")}
            open
            onOpenChange={(open) => {
              if (!open) handleCloseModal();
            }}
          >
            <Modal.Content contentContainerStyle={{ padding: 14, gap: 10 }}>
              <UsageDetailBody
                theme={theme}
                initialProviderId={selectedProviderId}
                openDashboard={() => handleOpenDashboard(selectedProviderId)}
                close={handleCloseModal}
                inModal
              />
            </Modal.Content>
          </Modal>
        ) : null}
      </>
    );
  };
}
