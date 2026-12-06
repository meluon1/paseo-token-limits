const FALLBACK_PALETTE = [
  "#38bdf8",
  "#a78bfa",
  "#f59e0b",
  "#34d399",
  "#fb7185",
  "#22d3ee",
  "#facc15",
  "#818cf8",
  "#fb923c",
  "#2dd4bf",
];

const KNOWN_PROVIDER_DEFAULTS: Record<string, string> = {
  codex: "#60a5fa",
  claude: "#fb923c",
  cursor: "#a78bfa",
  copilot: "#38bdf8",
  kimi: "#2dd4bf",
  minimax: "#f472b6",
  zai: "#facc15",
};

function deterministicHashColor(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % FALLBACK_PALETTE.length;
  return FALLBACK_PALETTE[index] ?? "#38bdf8";
}

export function extractAccountKey(providerId: string, displayName?: string): string {
  const pid = providerId.trim().toLowerCase();
  const agyMatch = /^paseo-antigravity-multi-(.+)$/i.exec(pid);
  if (agyMatch?.[1]) return agyMatch[1].toLowerCase();
  const parenMatch = /\(([^)]+)\)\s*$/.exec((displayName ?? "").trim());
  if (parenMatch?.[1]) return parenMatch[1].trim().toLowerCase();
  return pid;
}

export function resolveAccountAccentColor(
  providerId: string,
  displayName?: string,
): string {
  const pid = providerId.trim().toLowerCase();
  const accountKey = extractAccountKey(providerId, displayName);

  // 1. Known base provider fixed colors (codex, claude, cursor, etc.)
  for (const [base, color] of Object.entries(KNOWN_PROVIDER_DEFAULTS)) {
    if (pid === base || pid.startsWith(`${base}-`) || pid.startsWith(`${base}:`)) {
      return color;
    }
  }

  // 2. Deterministic fixed palette color per account
  return deterministicHashColor(accountKey || pid);
}
