import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  getCurvesRpc,
  getOverviewRpc,
  getProviderLimitsRpc,
  preferences,
  resetLedgerRpc,
} from "./shared/contracts";
import { UsageHistoryStore } from "./server/history";
import { TokenLedger } from "./server/ledger";
import { ProviderLimitsService } from "./server/limits";

export default function contribute(server: PluginServerContext) {
  const history = new UsageHistoryStore();
  const ledger = new TokenLedger({ history });
  let customAccountColors: Record<string, string> = {};

  const prefsHandle = server.registerSettings(preferences);
  void prefsHandle
    .read()
    .then((state) => {
      if (state.status === "ready") {
        customAccountColors = state.values.accountColors ?? {};
      }
    })
    .catch(() => {});

  const unsubPrefs = prefsHandle.subscribe((state) => {
    if (state.status === "ready") {
      customAccountColors = state.values.accountColors ?? {};
    }
  });

  const limitsService = new ProviderLimitsService({
    getCustomColors: () => customAccountColors,
  });
  let lastPaseo: PaseoApi | null = null;

  // Background 5-minute usage sampler so Usage curves stay continuous even when UI is closed
  const samplerTimer = setInterval(() => {
    if (!lastPaseo) return;
    void limitsService
      .getLimits(lastPaseo, { force: false })
      .then((res) => history.recordUsageSnapshot(res.providers, res.fetchedAt))
      .catch(() => {});
  }, 5 * 60 * 1000);

  const unsubTurnAfter = server.addHook("agent.turn.after", async (event, { paseo }) => {
    lastPaseo = paseo;
    await ledger.recordTurnAfter(paseo, event.agent.id, event.turnId);
    void limitsService
      .getLimits(paseo, { force: false })
      .then((res) => history.recordUsageSnapshot(res.providers, res.fetchedAt))
      .catch(() => {});
  });

  const unsubCloseAfter = server.addHook("agent.close.after", async (event, { paseo }) => {
    lastPaseo = paseo;
    await ledger.recordTurnAfter(paseo, event.agent.id, null);
  });

  server.handle(getOverviewRpc, async (input, { paseo }) => {
    lastPaseo = paseo;
    const [synced, limits] = await Promise.all([
      ledger.syncFromDaemon(paseo),
      limitsService.getLimits(paseo, { force: input.forceLimits }),
    ]);

    history.recordUsageSnapshot(limits.providers, limits.fetchedAt);

    return {
      fetchedAt: new Date().toISOString(),
      limitsFetchedAt: limits.fetchedAt,
      limitsError: limits.error,
      totals: synced.totals,
      sessions: synced.sessions,
      workspaces: synced.workspaces,
      projects: synced.projects,
      providers: limits.providers,
    };
  });

  server.handle(getCurvesRpc, async (input, { paseo }) => {
    lastPaseo = paseo;
    const limits = await limitsService.getLimits(paseo, { force: false });
    history.recordUsageSnapshot(limits.providers, limits.fetchedAt);
    return history.buildCurves({
      range: input.range,
      scope: input.scope,
      projectId: input.projectId,
      agentId: input.agentId,
      providerId: input.providerId,
      group: input.group,
      liveProviders: limits.providers,
    });
  });

  server.handle(getProviderLimitsRpc, async (input, { paseo }) => {
    lastPaseo = paseo;
    const limits = await limitsService.getLimits(paseo, { force: input.force });
    history.recordUsageSnapshot(limits.providers, limits.fetchedAt);
    return limits;
  });

  server.handle(resetLedgerRpc, (input) => {
    const clearedCount = ledger.reset(input.scope, input.id);
    return { clearedCount };
  });

  return () => {
    clearInterval(samplerTimer);
    unsubPrefs();
    unsubTurnAfter();
    unsubCloseAfter();
    ledger.flushSync();
    history.flushSync();
  };
}
