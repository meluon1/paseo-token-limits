import type { PluginClientContext } from "@getpaseo/plugin/client";
import { createAccountsIslandComposerItem } from "./client/accounts-island";
import { UsageDashboardScreen, UsageSidebarItem } from "./client/dashboard";
import { messages } from "./client/messages";
import { TokenLimitSettings } from "./client/settings";
import { WorkspaceTokenBadge } from "./client/workspace-badge";
import { WorkspaceUsagePanel } from "./client/workspace-panel";

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addScreen({
      id: "dashboard",
      title: messages.message("nav.dashboardTitle"),
      Component: UsageDashboardScreen,
    }),
  );

  cleanups.push(
    client.addSidebarFooterItem({
      id: "token-limits-nav",
      title: messages.message("nav.sidebarLabel"),
      Component: UsageSidebarItem,
    }),
  );

  cleanups.push(
    client.addWorkspacePanel({
      id: "workspace-usage",
      title: messages.message("nav.workspacePanelTitle"),
      icon: "Gauge",
      locations: ["workspace", "explorer"],
      Component: WorkspaceUsagePanel,
    }),
  );

  if (typeof client.addWorkspaceRowBadgeItem === "function") {
    cleanups.push(
      client.addWorkspaceRowBadgeItem({
        id: "token-usage",
        title: messages.message("nav.workspaceBadgeTitle"),
        icon: "Coins",
        Component: WorkspaceTokenBadge,
      }),
    );
  }

  cleanups.push(
    client.addSettingsScreen({
      id: "preferences",
      title: messages.message("nav.settingsTitle"),
      icon: "Gauge",
      Component: TokenLimitSettings,
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-dashboard",
      title: messages.message("nav.cmdOpenDashboard"),
      icon: "Gauge",
      keywords: ["token", "usage", "limit", "quota", "cost", "cache", "用量", "额度"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "dashboard" });
      },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-workspace-usage",
      title: messages.message("nav.cmdOpenWorkspaceUsage"),
      icon: "Coins",
      keywords: ["token", "usage", "workspace", "用量"],
      context: "workspace",
      onSelect({ openPanel }) {
        openPanel("workspace-usage");
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "tokens",
      description: messages.message("nav.slashTokensDesc"),
      argumentHint: "[projects|sessions|limits]",
      context: "workspace",
      onSubmit({ openScreen, args }) {
        const trimmed = args.trim().toLowerCase();
        const tab =
          trimmed === "sessions" || trimmed === "limits" || trimmed === "projects"
            ? trimmed
            : "projects";
        openScreen({ screenId: "dashboard", params: { tab } });
      },
    }),
  );

  const AccountsIsland = createAccountsIslandComposerItem((providerId) => {
    client.openScreen({
      screenId: "dashboard",
      params: providerId ? { provider: providerId } : undefined,
    });
  });

  if (typeof client.addComposerItem === "function") {
    cleanups.push(
      client.addComposerItem({
        id: "accounts-island",
        Component: AccountsIsland,
      }),
    );
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
