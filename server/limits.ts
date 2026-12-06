import type { PaseoApi } from "@getpaseo/client";
import type { ProviderLimitReport } from "../shared/contracts";
import { resolveAccountAccentColor } from "./account-colors";

interface CachedLimits {
  readonly fetchedAt: string;
  readonly fetchedMs: number;
  readonly providers: ProviderLimitReport[];
  readonly error: string | null;
}

const DEFAULT_CACHE_TTL_MS = 15_000;

function cleanDisplayName(name: string): string {
  // Collapse duplicate trailing account labels like "Provider (account) (account)".
  return name.replace(/\s*\(([^)]+)\)\s*\(\1\)\s*$/i, " ($1)").trim();
}

function isValidHex(color: unknown): color is string {
  return typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color.trim());
}

export class ProviderLimitsService {
  private cache: CachedLimits | null = null;
  private inFlight: Promise<CachedLimits> | null = null;
  private readonly getCustomColors: () => Readonly<Record<string, string>>;

  constructor(options?: { getCustomColors?: () => Readonly<Record<string, string>> }) {
    this.getCustomColors = options?.getCustomColors ?? (() => ({}));
  }

  private applyCustomColors(providers: readonly ProviderLimitReport[]): ProviderLimitReport[] {
    const custom = this.getCustomColors();
    return providers.map((p) => {
      const override = custom[p.providerId] ?? custom[p.providerId.toLowerCase()];
      const accentColor = isValidHex(override) ? override.trim() : p.defaultAccentColor;
      return accentColor === p.accentColor ? p : { ...p, accentColor };
    });
  }

  async getLimits(
    paseo: PaseoApi,
    options?: { force?: boolean },
  ): Promise<{ fetchedAt: string; providers: ProviderLimitReport[]; error: string | null }> {
    const force = options?.force === true;
    const now = Date.now();
    if (!force && this.cache && now - this.cache.fetchedMs < DEFAULT_CACHE_TTL_MS) {
      return {
        fetchedAt: this.cache.fetchedAt,
        providers: this.applyCustomColors(this.cache.providers),
        error: this.cache.error,
      };
    }

    if (this.inFlight) {
      const settled = await this.inFlight;
      return {
        fetchedAt: settled.fetchedAt,
        providers: this.applyCustomColors(settled.providers),
        error: settled.error,
      };
    }

    const request = this.fetchFresh(paseo).finally(() => {
      if (this.inFlight === request) {
        this.inFlight = null;
      }
    });
    this.inFlight = request;
    const settled = await request;
    return {
      fetchedAt: settled.fetchedAt,
      providers: this.applyCustomColors(settled.providers),
      error: settled.error,
    };
  }

  private async fetchFresh(paseo: PaseoApi): Promise<CachedLimits> {
    try {
      const [result, availableResult] = await Promise.all([
        paseo.providers.listUsage(),
        paseo.providers.listAvailable().catch(() => null),
      ]);

      const enabledProviderIds = availableResult
        ? new Set(
            availableResult.providers
              .filter((p) => p.available)
              .map((p) => p.provider.toLowerCase()),
          )
        : null;

      const rawProviders: ProviderLimitReport[] = result.providers.map((entry) => {
        const displayName = cleanDisplayName(entry.displayName);
        const defaultAccentColor = resolveAccountAccentColor(entry.providerId, displayName);
        return {
          providerId: entry.providerId,
          displayName,
          accentColor: defaultAccentColor,
          defaultAccentColor,
          status: entry.status,
          planLabel: entry.planLabel ?? null,
          windows: (entry.windows ?? []).map((w) => ({
            id: w.id,
            label: w.label,
            ...(w.shortLabel !== undefined ? { shortLabel: w.shortLabel } : {}),
            ...(w.summary !== undefined ? { summary: w.summary } : {}),
            ...(w.usedPct !== undefined ? { usedPct: w.usedPct } : {}),
            ...(w.remainingPct !== undefined ? { remainingPct: w.remainingPct } : {}),
            ...(w.resetsAt !== undefined ? { resetsAt: w.resetsAt } : {}),
            ...(w.durationSeconds !== undefined ? { durationSeconds: w.durationSeconds } : {}),
            ...(w.runsOutAt !== undefined ? { runsOutAt: w.runsOutAt } : {}),
            ...(w.shortfallPct !== undefined ? { shortfallPct: w.shortfallPct } : {}),
            ...(w.tone !== undefined ? { tone: w.tone } : {}),
          })),
          balances: (entry.balances ?? []).map((b) => ({
            id: b.id,
            label: b.label,
            ...(b.used !== undefined ? { used: b.used } : {}),
            ...(b.remaining !== undefined ? { remaining: b.remaining } : {}),
            ...(b.limit !== undefined ? { limit: b.limit } : {}),
            unit: b.unit,
            ...(b.resetsAt !== undefined ? { resetsAt: b.resetsAt } : {}),
            ...(b.tone !== undefined ? { tone: b.tone } : {}),
          })),
          details: (entry.details ?? []).map((d) => ({
            id: d.id,
            label: d.label,
            value: d.value,
            ...(d.tone !== undefined ? { tone: d.tone } : {}),
          })),
          error: entry.error ?? null,
        };
      });

      // Keep only providers actually available in Paseo (filters out unused built-in usage sources like Cursor)
      const activeOnly =
        enabledProviderIds && enabledProviderIds.size > 0
          ? rawProviders.filter((p) => enabledProviderIds.has(p.providerId.toLowerCase()))
          : rawProviders;

      // Avoid showing a duplicate base "paseo-antigravity-multi" ring when named multi-accounts exist
      const hasNamedAgyAccounts = activeOnly.some((p) =>
        /^paseo-antigravity-multi-.+$/i.test(p.providerId),
      );
      const providers = activeOnly.filter(
        (p) => !(hasNamedAgyAccounts && /^paseo-antigravity-multi$/i.test(p.providerId)),
      );
      const next: CachedLimits = {
        fetchedAt: result.fetchedAt || new Date().toISOString(),
        fetchedMs: Date.now(),
        providers,
        error: null,
      };
      this.cache = next;
      return next;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (this.cache) {
        return {
          ...this.cache,
          error: message,
        };
      }
      return {
        fetchedAt: new Date().toISOString(),
        fetchedMs: Date.now(),
        providers: [],
        error: message,
      };
    }
  }
}
