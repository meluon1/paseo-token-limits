import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type {
  PaseoAgent,
  PaseoApi,
  PaseoProject,
  PaseoWorkspace,
} from "@getpaseo/client";
import { z } from "zod";
import type {
  ProjectTokenUsage,
  SessionTokenUsage,
  WorkspaceTokenUsage,
} from "../shared/contracts";
import { estimateApiCostUsd } from "../shared/pricing";
import type { UsageHistoryStore } from "./history";

const persistedSessionSchema = z.object({
  agentId: z.string(),
  workspaceId: z.string().nullable(),
  workspaceName: z.string().nullable(),
  projectId: z.string().nullable(),
  projectName: z.string(),
  projectRootPath: z.string().nullable(),
  title: z.string(),
  provider: z.string(),
  model: z.string().nullable(),
  status: z.string(),
  archived: z.boolean(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
  totalCostUsd: z.number(),
  contextWindowUsedTokens: z.number().nullable(),
  contextWindowMaxTokens: z.number().nullable(),
  turnCount: z.number(),
  updatedAt: z.string(),
  lastTurnId: z.string().nullable(),
  lastTurnSignature: z.string().nullable(),
  lastRawCostUsd: z.number(),
  baselineSeeded: z.boolean(),
});

const ledgerFileSchema = z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  sessions: z.record(z.string(), persistedSessionSchema),
});

type PersistedSession = z.infer<typeof persistedSessionSchema>;

interface AgentUsageLike {
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  totalCostUsd?: number;
  contextWindowMaxTokens?: number;
  contextWindowUsedTokens?: number;
}

function safeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function safeNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function projectNameFromCwd(cwd: string | null | undefined): string {
  if (!cwd) return "Ungrouped";
  const normalized = cwd.replace(/\/+$/, "");
  const base = path.basename(normalized);
  return base || normalized;
}

function usageSignature(usage: AgentUsageLike): string {
  return [
    safeNumber(usage.inputTokens),
    safeNumber(usage.cachedInputTokens),
    safeNumber(usage.outputTokens),
    safeNumber(usage.totalCostUsd),
    safeNullableNumber(usage.contextWindowUsedTokens) ?? -1,
    safeNullableNumber(usage.contextWindowMaxTokens) ?? -1,
  ].join(":");
}

export function defaultLedgerPath(): string {
  const paseoHome = process.env.PASEO_HOME?.trim() || path.join(homedir(), ".paseo");
  return path.join(paseoHome, "plugin-data", "paseo-token-limits", "ledger.json");
}

function computeSessionEstimatedCost(s: PersistedSession): number {
  const effectiveInput = s.inputTokens > 0 ? s.inputTokens : (s.contextWindowUsedTokens ?? 0);
  return estimateApiCostUsd({
    model: s.model,
    provider: s.provider,
    inputTokens: effectiveInput,
    cachedInputTokens: s.cachedInputTokens,
    outputTokens: s.outputTokens,
    reportedCostUsd: s.totalCostUsd,
  });
}

export class TokenLedger {
  private readonly filePath: string;
  private readonly history?: UsageHistoryStore;
  private sessions = new Map<string, PersistedSession>();
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options?: { filePath?: string; history?: UsageHistoryStore }) {
    this.filePath = options?.filePath ?? defaultLedgerPath();
    this.history = options?.history;
    this.load();
  }

  private load(): void {
    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = ledgerFileSchema.parse(JSON.parse(raw));
      this.sessions.clear();
      for (const [id, entry] of Object.entries(parsed.sessions)) {
        this.sessions.set(id, entry);
      }
    } catch {
      // Fresh ledger or unreadable file; start clean.
    }
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushSync();
    }, 300);
  }

  flushSync(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.dirty) return;
    try {
      const dir = path.dirname(this.filePath);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const payload = {
        version: 1 as const,
        updatedAt: new Date().toISOString(),
        sessions: Object.fromEntries(this.sessions.entries()),
      };
      const tmp = `${this.filePath}.${randomUUID()}.tmp`;
      writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600, flush: true });
      renameSync(tmp, this.filePath);
      this.dirty = false;
    } catch (error) {
      console.error("[paseo-token-limits] Failed to persist token ledger:", error);
    }
  }

  private upsertMetadata(
    agent: PaseoAgent,
    workspaceMap: ReadonlyMap<string, PaseoWorkspace>,
    projectMap: ReadonlyMap<string, PaseoProject>,
    placement?: { projectId?: string; projectDisplayName?: string; projectRootPath?: string } | null,
  ): PersistedSession {
    const existing = this.sessions.get(agent.id);
    const workspace = agent.workspaceId ? workspaceMap.get(agent.workspaceId) : undefined;
    const projectId =
      workspace?.projectId ?? placement?.projectId ?? existing?.projectId ?? null;
    const project = projectId ? projectMap.get(projectId) : undefined;
    const projectRootPath =
      workspace?.projectRootPath ??
      project?.projectRootPath ??
      placement?.projectRootPath ??
      existing?.projectRootPath ??
      agent.cwd ??
      null;
    const projectName =
      workspace?.projectDisplayName ??
      project?.projectDisplayName ??
      placement?.projectDisplayName ??
      existing?.projectName ??
      projectNameFromCwd(projectRootPath);
    const workspaceName =
      workspace?.title ??
      workspace?.name ??
      existing?.workspaceName ??
      null;
    const model = agent.runtimeInfo?.model ?? agent.model ?? existing?.model ?? null;
    const title = (agent.title ?? "").trim() || existing?.title || `Session ${agent.id.slice(0, 7)}`;

    const next: PersistedSession = {
      agentId: agent.id,
      workspaceId: agent.workspaceId ?? existing?.workspaceId ?? null,
      workspaceName,
      projectId,
      projectName,
      projectRootPath,
      title,
      provider: agent.provider || existing?.provider || "unknown",
      model,
      status: agent.status,
      archived: Boolean(agent.archivedAt),
      inputTokens: existing?.inputTokens ?? 0,
      cachedInputTokens: existing?.cachedInputTokens ?? 0,
      outputTokens: existing?.outputTokens ?? 0,
      totalTokens: existing?.totalTokens ?? 0,
      totalCostUsd: existing?.totalCostUsd ?? 0,
      contextWindowUsedTokens: existing?.contextWindowUsedTokens ?? null,
      contextWindowMaxTokens: existing?.contextWindowMaxTokens ?? null,
      turnCount: existing?.turnCount ?? 0,
      updatedAt: agent.updatedAt || existing?.updatedAt || new Date().toISOString(),
      lastTurnId: existing?.lastTurnId ?? null,
      lastTurnSignature: existing?.lastTurnSignature ?? null,
      lastRawCostUsd: existing?.lastRawCostUsd ?? 0,
      baselineSeeded: existing?.baselineSeeded ?? false,
    };
    this.sessions.set(agent.id, next);
    return next;
  }

  private applyUsage(
    record: PersistedSession,
    usage: AgentUsageLike | null | undefined,
    mode: "turn" | "sync",
    turnId: string | null,
  ): boolean {
    if (!usage) return false;
    let changed = false;

    const ctxUsed = safeNullableNumber(usage.contextWindowUsedTokens);
    const ctxMax = safeNullableNumber(usage.contextWindowMaxTokens);
    if (ctxUsed !== null && ctxUsed !== record.contextWindowUsedTokens) {
      record.contextWindowUsedTokens = ctxUsed;
      changed = true;
    }
    if (ctxMax !== null && ctxMax !== record.contextWindowMaxTokens) {
      record.contextWindowMaxTokens = ctxMax;
      changed = true;
    }

    const input = safeNumber(usage.inputTokens);
    const cached = safeNumber(usage.cachedInputTokens);
    const output = safeNumber(usage.outputTokens);
    const rawCost = safeNumber(usage.totalCostUsd);
    const hasTokenDelta = input > 0 || cached > 0 || output > 0;
    const signature = usageSignature(usage);

    if (mode === "turn") {
      const alreadyCountedByTurn = turnId !== null && record.lastTurnId === turnId;
      const alreadyCountedByBaseline =
        turnId === null && record.lastTurnSignature === signature;

      if (!alreadyCountedByTurn && !alreadyCountedByBaseline) {
        let deltaCostUsd = 0;
        if (hasTokenDelta) {
          record.inputTokens += input;
          record.cachedInputTokens += cached;
          record.outputTokens += output;
          record.totalTokens = record.inputTokens + record.outputTokens;
          changed = true;
        }
        if (rawCost > 0) {
          if (rawCost >= record.lastRawCostUsd && record.lastRawCostUsd > 0) {
            const delta = rawCost - record.lastRawCostUsd;
            deltaCostUsd = delta > 0 ? delta : rawCost;
            record.totalCostUsd += deltaCostUsd;
          } else {
            deltaCostUsd = rawCost;
            record.totalCostUsd += rawCost;
          }
          record.lastRawCostUsd = rawCost;
          changed = true;
        }
        record.turnCount += 1;
        record.lastTurnId = turnId;
        record.lastTurnSignature = signature;
        record.baselineSeeded = true;
        record.updatedAt = new Date().toISOString();
        changed = true;

        if (hasTokenDelta || deltaCostUsd > 0) {
          const estCost = estimateApiCostUsd({
            model: record.model,
            provider: record.provider,
            inputTokens: input,
            cachedInputTokens: cached,
            outputTokens: output,
            reportedCostUsd: deltaCostUsd,
          });
          this.history?.recordTokenDelta({
            ts: record.updatedAt,
            agentId: record.agentId,
            projectId: record.projectId,
            provider: record.provider,
            model: record.model,
            inputTokens: input,
            cachedInputTokens: cached,
            outputTokens: output,
            totalTokens: input + output,
            estimatedApiCostUsd: estCost,
          });
        }
      }
    } else if (mode === "sync") {
      if (!record.baselineSeeded && (hasTokenDelta || rawCost > 0)) {
        if (hasTokenDelta) {
          record.inputTokens += input;
          record.cachedInputTokens += cached;
          record.outputTokens += output;
          record.totalTokens = record.inputTokens + record.outputTokens;
        }
        if (rawCost > 0) {
          record.totalCostUsd = Math.max(record.totalCostUsd, rawCost);
          record.lastRawCostUsd = rawCost;
        }
        record.lastTurnSignature = signature;
        record.baselineSeeded = true;
        changed = true;

        if (hasTokenDelta || rawCost > 0) {
          const estCost = estimateApiCostUsd({
            model: record.model,
            provider: record.provider,
            inputTokens: input,
            cachedInputTokens: cached,
            outputTokens: output,
            reportedCostUsd: rawCost,
          });
          this.history?.recordTokenDelta({
            ts: record.updatedAt,
            agentId: record.agentId,
            projectId: record.projectId,
            provider: record.provider,
            model: record.model,
            inputTokens: input,
            cachedInputTokens: cached,
            outputTokens: output,
            totalTokens: input + output,
            estimatedApiCostUsd: estCost,
          });
        }
      }
    }

    return changed;
  }

  async recordTurnAfter(
    paseo: PaseoApi,
    agentId: string,
    turnId: string | null,
  ): Promise<void> {
    try {
      const refreshed = await paseo.agents.ref(agentId).refresh();
      if (!refreshed?.agent) return;
      const workspaces = new Map<string, PaseoWorkspace>();
      const projects = new Map<string, PaseoProject>();
      if (refreshed.agent.workspaceId) {
        try {
          const ws = await paseo.workspaces.ref(refreshed.agent.workspaceId).refresh();
          if (ws) workspaces.set(ws.id, ws);
        } catch {
          // Workspace metadata optional.
        }
      }
      const record = this.upsertMetadata(
        refreshed.agent,
        workspaces,
        projects,
        refreshed.project
          ? {
              projectId: refreshed.project.projectKey,
              projectDisplayName: refreshed.project.projectName,
              projectRootPath:
                refreshed.project.checkout.mainRepoRoot ?? refreshed.project.checkout.cwd,
            }
          : null,
      );
      const changed = this.applyUsage(record, refreshed.agent.lastUsage, "turn", turnId);
      if (changed) {
        this.scheduleSave();
      }
    } catch (error) {
      console.error(`[paseo-token-limits] Failed to record turn for agent ${agentId}:`, error);
    }
  }

  async syncFromDaemon(paseo: PaseoApi): Promise<{
    sessions: SessionTokenUsage[];
    workspaces: WorkspaceTokenUsage[];
    projects: ProjectTokenUsage[];
    totals: {
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      totalTokens: number;
      totalCostUsd: number;
      estimatedApiCostUsd: number;
      sessionCount: number;
      projectCount: number;
      workspaceCount: number;
    };
  }> {
    const [agentsResult, workspacesResult, projectsResult] = await Promise.all([
      paseo.agents.list().catch(() => ({ entries: [] })),
      paseo.workspaces.list().catch(() => ({ entries: [] })),
      paseo.projects.list().catch(() => ({ projects: [] })),
    ]);

    const workspaceMap = new Map<string, PaseoWorkspace>();
    for (const ws of workspacesResult.entries) {
      workspaceMap.set(ws.id, ws);
    }

    const projectMap = new Map<string, PaseoProject>();
    for (const proj of projectsResult.projects) {
      projectMap.set(proj.projectId, proj);
    }

    let anyChanged = false;
    for (const entry of agentsResult.entries) {
      const record = this.upsertMetadata(
        entry.agent,
        workspaceMap,
        projectMap,
        entry.project
          ? {
              projectId: entry.project.projectKey,
              projectDisplayName: entry.project.projectName,
              projectRootPath:
                entry.project.checkout.mainRepoRoot ?? entry.project.checkout.cwd,
            }
          : null,
      );
      if (this.applyUsage(record, entry.agent.lastUsage, "sync", null)) {
        anyChanged = true;
      }
    }

    if (anyChanged) {
      this.scheduleSave();
    }

    const sessions: SessionTokenUsage[] = [...this.sessions.values()]
      .map((s) => ({
        agentId: s.agentId,
        workspaceId: s.workspaceId,
        workspaceName: s.workspaceName,
        projectId: s.projectId,
        projectName: s.projectName,
        projectRootPath: s.projectRootPath,
        title: s.title,
        provider: s.provider,
        model: s.model,
        status: s.status,
        archived: s.archived,
        inputTokens: s.inputTokens,
        cachedInputTokens: s.cachedInputTokens,
        outputTokens: s.outputTokens,
        totalTokens: s.totalTokens,
        totalCostUsd: s.totalCostUsd,
        estimatedApiCostUsd: Math.round(computeSessionEstimatedCost(s) * 10000) / 10000,
        contextWindowUsedTokens: s.contextWindowUsedTokens,
        contextWindowMaxTokens: s.contextWindowMaxTokens,
        turnCount: s.turnCount,
        updatedAt: s.updatedAt,
      }))
      .sort((a, b) => {
        const tokA = a.totalTokens || a.contextWindowUsedTokens || 0;
        const tokB = b.totalTokens || b.contextWindowUsedTokens || 0;
        if (tokB !== tokA) return tokB - tokA;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });

    this.history?.seedFromSessionsIfEmpty(sessions);

    const workspaceAgg = new Map<string, WorkspaceTokenUsage>();
    for (const s of sessions) {
      if (!s.workspaceId) continue;
      const effectiveTok = s.totalTokens > 0 ? s.totalTokens : (s.contextWindowUsedTokens ?? 0);
      const effectiveInput = s.inputTokens > 0 ? s.inputTokens : (s.contextWindowUsedTokens ?? 0);
      const existing = workspaceAgg.get(s.workspaceId);
      if (!existing) {
        workspaceAgg.set(s.workspaceId, {
          workspaceId: s.workspaceId,
          workspaceName: s.workspaceName || s.title,
          projectId: s.projectId,
          projectName: s.projectName,
          sessionCount: 1,
          inputTokens: effectiveInput,
          cachedInputTokens: s.cachedInputTokens,
          outputTokens: s.outputTokens,
          totalTokens: effectiveTok,
          totalCostUsd: s.totalCostUsd,
          estimatedApiCostUsd: s.estimatedApiCostUsd,
          updatedAt: s.updatedAt,
        });
      } else {
        existing.sessionCount += 1;
        existing.inputTokens += effectiveInput;
        existing.cachedInputTokens += s.cachedInputTokens;
        existing.outputTokens += s.outputTokens;
        existing.totalTokens += effectiveTok;
        existing.totalCostUsd += s.totalCostUsd;
        existing.estimatedApiCostUsd += s.estimatedApiCostUsd;
        if (s.updatedAt > existing.updatedAt) existing.updatedAt = s.updatedAt;
      }
    }

    const workspaces = [...workspaceAgg.values()]
      .map((w) => ({
        ...w,
        estimatedApiCostUsd: Math.round(w.estimatedApiCostUsd * 10000) / 10000,
      }))
      .sort((a, b) => {
        if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });

    const projectAgg = new Map<
      string,
      ProjectTokenUsage & { workspaceIds: Set<string> }
    >();
    for (const s of sessions) {
      const key = s.projectId || s.projectRootPath || `name:${s.projectName}`;
      const effectiveTok = s.totalTokens > 0 ? s.totalTokens : (s.contextWindowUsedTokens ?? 0);
      const effectiveInput = s.inputTokens > 0 ? s.inputTokens : (s.contextWindowUsedTokens ?? 0);
      const existing = projectAgg.get(key);
      if (!existing) {
        const wsSet = new Set<string>();
        if (s.workspaceId) wsSet.add(s.workspaceId);
        projectAgg.set(key, {
          projectId: key,
          projectName: s.projectName,
          projectRootPath: s.projectRootPath,
          workspaceCount: wsSet.size,
          sessionCount: 1,
          inputTokens: effectiveInput,
          cachedInputTokens: s.cachedInputTokens,
          outputTokens: s.outputTokens,
          totalTokens: effectiveTok,
          totalCostUsd: s.totalCostUsd,
          estimatedApiCostUsd: s.estimatedApiCostUsd,
          updatedAt: s.updatedAt,
          workspaceIds: wsSet,
        });
      } else {
        if (s.workspaceId) existing.workspaceIds.add(s.workspaceId);
        existing.workspaceCount = existing.workspaceIds.size;
        existing.sessionCount += 1;
        existing.inputTokens += effectiveInput;
        existing.cachedInputTokens += s.cachedInputTokens;
        existing.outputTokens += s.outputTokens;
        existing.totalTokens += effectiveTok;
        existing.totalCostUsd += s.totalCostUsd;
        existing.estimatedApiCostUsd += s.estimatedApiCostUsd;
        if (s.updatedAt > existing.updatedAt) existing.updatedAt = s.updatedAt;
      }
    }

    const projects: ProjectTokenUsage[] = [...projectAgg.values()]
      .map(({ workspaceIds: _ws, ...rest }) => ({
        ...rest,
        estimatedApiCostUsd: Math.round(rest.estimatedApiCostUsd * 10000) / 10000,
      }))
      .sort((a, b) => {
        if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      });

    let totalInput = 0;
    let totalCached = 0;
    let totalOutput = 0;
    let totalTokens = 0;
    let totalCostUsd = 0;
    let estimatedApiCostUsd = 0;
    for (const p of projects) {
      totalInput += p.inputTokens;
      totalCached += p.cachedInputTokens;
      totalOutput += p.outputTokens;
      totalTokens += p.totalTokens;
      totalCostUsd += p.totalCostUsd;
      estimatedApiCostUsd += p.estimatedApiCostUsd;
    }

    return {
      sessions,
      workspaces,
      projects,
      totals: {
        inputTokens: totalInput,
        cachedInputTokens: totalCached,
        outputTokens: totalOutput,
        totalTokens,
        totalCostUsd,
        estimatedApiCostUsd: Math.round(estimatedApiCostUsd * 10000) / 10000,
        sessionCount: sessions.length,
        projectCount: projects.length,
        workspaceCount: workspaces.length,
      },
    };
  }

  reset(scope: "all" | "session" | "project", id?: string): number {
    let cleared = 0;
    if (scope === "all") {
      cleared = this.sessions.size;
      this.sessions.clear();
    } else if (scope === "session" && id) {
      if (this.sessions.delete(id)) cleared = 1;
    } else if (scope === "project" && id) {
      for (const [agentId, s] of this.sessions.entries()) {
        const key = s.projectId || s.projectRootPath || `name:${s.projectName}`;
        if (key === id || s.projectId === id) {
          this.sessions.delete(agentId);
          cleared += 1;
        }
      }
    }
    this.history?.reset(scope, id);
    if (cleared > 0) {
      this.dirty = true;
      this.flushSync();
    }
    return cleared;
  }
}
