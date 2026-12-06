export interface ModelApiRates {
  /** USD per 1M uncached input tokens */
  inputPerMillion: number;
  /** USD per 1M cached input tokens */
  cachedInputPerMillion: number;
  /** USD per 1M output tokens */
  outputPerMillion: number;
  /** Human-readable pricing tier label */
  tierLabel: string;
}

const DEFAULT_RATES: ModelApiRates = {
  inputPerMillion: 2.0,
  cachedInputPerMillion: 0.25,
  outputPerMillion: 10.0,
  tierLabel: "Standard API reference",
};

/**
 * Public API list-price reference table for estimating equivalent API cost
 * on subscription / OAuth providers (Antigravity, Codex, Claude Code, etc.).
 */
export function resolveModelApiRates(
  model: string | null | undefined,
  provider?: string | null,
): ModelApiRates {
  const m = (model ?? "").trim().toLowerCase();
  const p = (provider ?? "").trim().toLowerCase();

  // Gemini families
  if (m.includes("gemini") && m.includes("pro")) {
    return {
      inputPerMillion: 2.0,
      cachedInputPerMillion: 0.25,
      outputPerMillion: 12.0,
      tierLabel: "Gemini Pro API ref",
    };
  }
  if (m.includes("gemini") && m.includes("flash")) {
    return {
      inputPerMillion: 0.35,
      cachedInputPerMillion: 0.08,
      outputPerMillion: 2.5,
      tierLabel: "Gemini Flash API ref",
    };
  }
  if (m.includes("gemini")) {
    return {
      inputPerMillion: 1.25,
      cachedInputPerMillion: 0.31,
      outputPerMillion: 10.0,
      tierLabel: "Gemini API ref",
    };
  }

  // Claude families
  if (m.includes("opus")) {
    return {
      inputPerMillion: 15.0,
      cachedInputPerMillion: 1.5,
      outputPerMillion: 75.0,
      tierLabel: "Claude Opus API ref",
    };
  }
  if (m.includes("sonnet")) {
    return {
      inputPerMillion: 3.0,
      cachedInputPerMillion: 0.3,
      outputPerMillion: 15.0,
      tierLabel: "Claude Sonnet API ref",
    };
  }
  if (m.includes("haiku")) {
    return {
      inputPerMillion: 0.8,
      cachedInputPerMillion: 0.08,
      outputPerMillion: 4.0,
      tierLabel: "Claude Haiku API ref",
    };
  }
  if (m.includes("claude") || p.includes("claude")) {
    return {
      inputPerMillion: 3.0,
      cachedInputPerMillion: 0.3,
      outputPerMillion: 15.0,
      tierLabel: "Claude API ref",
    };
  }

  // OpenAI / Codex families
  if (m.includes("mini") || m.includes("nano") || m.includes("o4-mini") || m.includes("o3-mini")) {
    return {
      inputPerMillion: 0.6,
      cachedInputPerMillion: 0.15,
      outputPerMillion: 2.4,
      tierLabel: "OpenAI Mini API ref",
    };
  }
  if (m.includes("gpt-5") || m.includes("codex") || p === "codex") {
    return {
      inputPerMillion: 2.5,
      cachedInputPerMillion: 0.25,
      outputPerMillion: 12.0,
      tierLabel: "OpenAI Frontier API ref",
    };
  }
  if (m.includes("gpt-4") || /\bo[13]\b/.test(m)) {
    return {
      inputPerMillion: 2.5,
      cachedInputPerMillion: 0.625,
      outputPerMillion: 10.0,
      tierLabel: "OpenAI API ref",
    };
  }

  // Other common coding providers
  if (m.includes("deepseek") || m.includes("kimi") || p.includes("kimi") || p.includes("minimax") || p.includes("zai")) {
    return {
      inputPerMillion: 0.5,
      cachedInputPerMillion: 0.1,
      outputPerMillion: 2.0,
      tierLabel: "API ref",
    };
  }

  if (p.includes("antigravity")) {
    return {
      inputPerMillion: 2.0,
      cachedInputPerMillion: 0.25,
      outputPerMillion: 12.0,
      tierLabel: "Gemini Pro API ref",
    };
  }

  return DEFAULT_RATES;
}

export interface CacheCostMetrics {
  /** Cache hit ratio in [0, 100], or null when no prompt tokens exist */
  hitRatePct: number | null;
  /** Estimated USD saved by prompt caching compared to full uncached input pricing */
  savedUsd: number;
  /** Estimated USD cost breakdown */
  inputCostUsd: number;
  cachedCostUsd: number;
  outputCostUsd: number;
  totalEstimatedUsd: number;
  tierLabel: string;
}

export function computeCacheAndCostBreakdown(input: {
  model?: string | null;
  provider?: string | null;
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  reportedCostUsd?: number;
}): CacheCostMetrics {
  const rates = resolveModelApiRates(input.model, input.provider);
  const safeInput = Math.max(0, Number.isFinite(input.inputTokens) ? input.inputTokens : 0);
  const safeCached = Math.max(
    0,
    Number.isFinite(input.cachedInputTokens ?? 0) ? (input.cachedInputTokens ?? 0) : 0,
  );
  const safeOutput = Math.max(0, Number.isFinite(input.outputTokens) ? input.outputTokens : 0);

  // Some providers report cachedInputTokens separately from inputTokens (cached > input),
  // while others include cached inside inputTokens.
  const cachedIsSeparate = safeCached > safeInput;
  const uncachedInput = cachedIsSeparate ? safeInput : Math.max(0, safeInput - safeCached);
  const totalPromptTokens = uncachedInput + safeCached;

  const hitRatePct =
    totalPromptTokens > 0 && safeCached > 0
      ? Math.max(0, Math.min(100, (safeCached / totalPromptTokens) * 100))
      : null;

  const inputCostUsd = (uncachedInput * rates.inputPerMillion) / 1_000_000;
  const cachedCostUsd = (safeCached * rates.cachedInputPerMillion) / 1_000_000;
  const outputCostUsd = (safeOutput * rates.outputPerMillion) / 1_000_000;
  const computedTotal = inputCostUsd + cachedCostUsd + outputCostUsd;

  const totalEstimatedUsd =
    typeof input.reportedCostUsd === "number" &&
    Number.isFinite(input.reportedCostUsd) &&
    input.reportedCostUsd > 0
      ? input.reportedCostUsd
      : computedTotal;

  const savedUsd =
    (safeCached * Math.max(0, rates.inputPerMillion - rates.cachedInputPerMillion)) / 1_000_000;

  return {
    hitRatePct,
    savedUsd: Number.isFinite(savedUsd) && savedUsd > 0 ? savedUsd : 0,
    inputCostUsd: Number.isFinite(inputCostUsd) ? inputCostUsd : 0,
    cachedCostUsd: Number.isFinite(cachedCostUsd) ? cachedCostUsd : 0,
    outputCostUsd: Number.isFinite(outputCostUsd) ? outputCostUsd : 0,
    totalEstimatedUsd: Number.isFinite(totalEstimatedUsd) && totalEstimatedUsd > 0 ? totalEstimatedUsd : 0,
    tierLabel: rates.tierLabel,
  };
}

export function estimateApiCostUsd(input: {
  model?: string | null;
  provider?: string | null;
  inputTokens: number;
  cachedInputTokens?: number;
  outputTokens: number;
  reportedCostUsd?: number;
}): number {
  return computeCacheAndCostBreakdown(input).totalEstimatedUsd;
}
