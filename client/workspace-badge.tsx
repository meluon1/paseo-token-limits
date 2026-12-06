import {
  useTranslation,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { formatTokens } from "../shared/format";
import { useUsageOverview } from "./hooks";
import { messages } from "./messages";

export function WorkspaceTokenBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const { t } = useTranslation(messages);
  const { data, prefs } = useUsageOverview();
  if (!prefs.showWorkspaceBadge) return null;
  const stats = data?.workspaces.find((w) => w.workspaceId === workspaceId);
  if (!stats || stats.totalTokens <= 0) return null;

  const formatted = formatTokens(stats.totalTokens);
  return (
    <WorkspaceRowBadge
      icon="Coins"
      label={formatted}
      tone="muted"
      accessibilityLabel={t("workspace.badgeA11y", { tokens: formatted })}
    />
  );
}
