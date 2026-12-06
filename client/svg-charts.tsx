import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View, type LayoutChangeEvent } from "react-native";
import type { LimitTone } from "../shared/contracts";
import { messages } from "./messages";

function ringStrokeColor(
  theme: PluginTheme,
  tone: LimitTone,
  variant: "outer" | "inner",
  accentColor?: string | null,
): string {
  if (accentColor && /^#[0-9a-f]{6}$/i.test(accentColor)) {
    return accentColor;
  }
  if (tone === "danger") return theme.colors.statusDanger;
  if (tone === "warning") return theme.colors.statusWarning;
  if (tone === "ok") {
    return variant === "outer" ? theme.colors.accent : theme.colors.statusSuccess;
  }
  return theme.colors.foregroundMuted;
}

export function buildDualRingSvg(input: {
  outerPct: number | null;
  innerPct: number | null;
  outerColor: string;
  innerColor: string;
  innerOpacity?: number;
  trackColor: string;
}): string {
  const outerR = 9.4;
  const innerR = 5.3;
  const outerCirc = 2 * Math.PI * outerR;
  const innerCirc = 2 * Math.PI * innerR;
  const innerOpacity = input.innerOpacity ?? 0.72;

  const oPct =
    input.outerPct === null
      ? null
      : Math.max(0, Math.min(100, Math.round(input.outerPct)));
  const iPct =
    input.innerPct === null
      ? null
      : Math.max(0, Math.min(100, Math.round(input.innerPct)));

  const outerArc =
    oPct !== null && oPct > 0
      ? `<circle cx="12" cy="12" r="${outerR}" fill="none" stroke="${input.outerColor}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="${((oPct / 100) * outerCirc).toFixed(2)} ${outerCirc.toFixed(2)}" transform="rotate(-90 12 12)" />`
      : "";

  const innerArc =
    iPct !== null && iPct > 0
      ? `<circle cx="12" cy="12" r="${innerR}" fill="none" stroke="${input.innerColor}" stroke-opacity="${innerOpacity}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${((iPct / 100) * innerCirc).toFixed(2)} ${innerCirc.toFixed(2)}" transform="rotate(-90 12 12)" />`
      : "";

  const outerDashAttr = oPct === null ? ' stroke-dasharray="2.5 2.5"' : "";
  const innerDashAttr = iPct === null ? ' stroke-dasharray="2 2"' : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="${outerR}" fill="none" stroke="${input.trackColor}" stroke-opacity="0.22" stroke-width="2.5"${outerDashAttr} />${outerArc}<circle cx="12" cy="12" r="${innerR}" fill="none" stroke="${input.trackColor}" stroke-opacity="0.22" stroke-width="2.2"${innerDashAttr} />${innerArc}</svg>`;
}

export function DualRingGauge({
  outerPct,
  innerPct,
  outerTone,
  innerTone,
  accentColor,
  theme,
  size = 20,
}: {
  outerPct: number | null;
  innerPct: number | null;
  outerTone: LimitTone;
  innerTone: LimitTone;
  accentColor?: string | null;
  theme: PluginTheme;
  size?: number;
}) {
  const outerColor = ringStrokeColor(theme, outerTone, "outer", accentColor);
  const innerColor = ringStrokeColor(theme, innerTone, "inner", accentColor);
  const innerOpacity = accentColor ? 0.72 : 1;
  const svg = useMemo(
    () =>
      buildDualRingSvg({
        outerPct,
        innerPct,
        outerColor,
        innerColor,
        innerOpacity,
        trackColor: theme.colors.foregroundMuted,
      }),
    [outerPct, innerPct, outerColor, innerColor, innerOpacity, theme.colors.foregroundMuted],
  );
  return <Icon icon={{ svg }} size={size} color={theme.colors.foreground} />;
}

export interface CurveSeries {
  id: string;
  label: string;
  color: string;
  values: readonly (number | null)[];
  fill?: boolean;
  dashed?: boolean;
  strokeWidth?: number;
}

interface PlotPoint {
  index: number;
  x: number;
  y: number;
}

/**
 * Fritsch–Carlson monotone cubic Hermite spline (same smooth, non-overshooting
 * curve math as Recharts `type="monotone"` used in T3 Code).
 */
function buildMonotonePath(points: readonly PlotPoint[]): string {
  const n = points.length;
  if (n === 0) return "";
  if (n === 1) {
    const p = points[0]!;
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }
  if (n === 2) {
    return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)} L ${points[1]!.x.toFixed(1)} ${points[1]!.y.toFixed(1)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dxi = Math.max(0.0001, points[i + 1]!.x - points[i]!.x);
    const dyi = points[i + 1]!.y - points[i]!.y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0]!;
  tangents[n - 1] = slopes[n - 2]!;
  for (let i = 1; i < n - 1; i += 1) {
    const s0 = slopes[i - 1]!;
    const s1 = slopes[i]!;
    if (s0 * s1 <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i]! + dx[i - 1]!;
      const w2 = dx[i]! + 2 * dx[i - 1]!;
      tangents[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    const s = slopes[i]!;
    if (Math.abs(s) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i]! / s;
      const b = tangents[i + 1]! / s;
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * s;
        tangents[i + 1] = t * b * s;
      }
    }
  }

  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const seg = dx[i]! / 3;
    const cp1x = p1.x + seg;
    const cp1y = p1.y + tangents[i]! * seg;
    const cp2x = p2.x - seg;
    const cp2y = p2.y - tangents[i + 1]! * seg;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const mag = 10 ** exp;
  const norm = value / mag;
  let step: number;
  if (norm <= 1.2) step = 1.2;
  else if (norm <= 1.5) step = 1.5;
  else if (norm <= 2) step = 2;
  else if (norm <= 2.5) step = 2.5;
  else if (norm <= 3) step = 3;
  else if (norm <= 4) step = 4;
  else if (norm <= 5) step = 5;
  else if (norm <= 6) step = 6;
  else if (norm <= 8) step = 8;
  else step = 10;
  return step * mag;
}

function sanitizeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40) || "c";
}

/**
 * Automatically trims leading empty/zero slots so the active data always fills
 * the horizontal chart width nicely instead of leaving 70% blank flat space.
 */
function trimLeadingEmpty(
  labels: readonly string[],
  series: readonly CurveSeries[],
  isPercent: boolean,
): { labels: readonly string[]; series: readonly CurveSeries[] } {
  const n = labels.length;
  if (n <= 2 || series.length === 0) return { labels, series };

  let firstActive = -1;
  for (let i = 0; i < n; i += 1) {
    const hasData = series.some((s) => {
      const v = s.values[i];
      if (v === null || v === undefined || !Number.isFinite(v)) return false;
      return isPercent ? true : v > 0;
    });
    if (hasData) {
      firstActive = i;
      break;
    }
  }

  if (firstActive <= 0) return { labels, series };
  // For non-percent curves, keep 1 zero lead-in slot so the rise starts cleanly from baseline
  const start = isPercent ? firstActive : Math.max(0, firstActive - 1);
  // Keep at least 2 points
  const safeStart = Math.min(start, Math.max(0, n - 2));
  if (safeStart === 0) return { labels, series };

  return {
    labels: labels.slice(safeStart),
    series: series.map((s) => ({
      ...s,
      values: s.values.slice(safeStart),
    })),
  };
}

function computeAutoYBounds(
  series: readonly CurveSeries[],
  isPercent: boolean,
): { yMin: number; yMax: number } {
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (const s of series) {
    for (const v of s.values) {
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
  }

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return isPercent ? { yMin: 0, yMax: 100 } : { yMin: 0, yMax: 1 };
  }

  if (isPercent) {
    const span = maxVal - minVal;
    const pad = Math.max(6, span * 0.22);
    let yMin = Math.max(0, Math.floor((minVal - pad) / 5) * 5);
    let yMax = Math.min(100, Math.ceil((maxVal + pad) / 5) * 5);
    if (yMax - yMin < 20) {
      const mid = (minVal + maxVal) / 2;
      yMin = Math.max(0, Math.floor((mid - 12) / 5) * 5);
      yMax = Math.min(100, yMin + 25);
      if (yMax === 100) yMin = Math.max(0, 100 - 25);
    }
    return { yMin, yMax };
  }

  // Token / Cost: auto-scale tightly around actual peak so the curve fills ~85% of height
  const yMax = niceCeil(maxVal * 1.12);
  return { yMin: 0, yMax };
}

function buildMultiSeriesSvg(input: {
  width: number;
  height: number;
  pointCount: number;
  series: readonly CurveSeries[];
  yMin: number;
  yMax: number;
  gridColor: string;
  crosshairColor: string;
  activeIndex: number | null;
  chartId: string;
}): string {
  const w = Math.max(120, Math.round(input.width));
  const h = Math.max(72, Math.round(input.height));
  const padL = 4;
  const padR = 6;
  const padT = 8;
  const padB = 6;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const baselineY = padT + plotH;
  const span = Math.max(0.0001, input.yMax - input.yMin);
  const n = Math.max(1, input.pointCount);

  const xForIndex = (i: number) =>
    n === 1 ? padL + plotW : padL + (i / (n - 1)) * plotW;

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = (padT + frac * plotH).toFixed(1);
      const dash = frac === 1 ? "" : ' stroke-dasharray="2.5 3.5"';
      const opacity = frac === 1 ? "0.24" : "0.14";
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="${input.gridColor}" stroke-opacity="${opacity}" stroke-width="1"${dash} />`;
    })
    .join("");

  const crosshair =
    input.activeIndex !== null && input.activeIndex >= 0 && input.activeIndex < n
      ? `<line x1="${xForIndex(input.activeIndex).toFixed(1)}" y1="${padT}" x2="${xForIndex(input.activeIndex).toFixed(1)}" y2="${baselineY}" stroke="${input.crosshairColor}" stroke-opacity="0.38" stroke-width="1" stroke-dasharray="2 2" />`
      : "";

  const defsParts: string[] = [];
  const layers: string[] = [];
  const safePrefix = sanitizeSvgId(input.chartId);

  input.series.forEach((s, sIdx) => {
    const pts: PlotPoint[] = [];
    for (let i = 0; i < n; i += 1) {
      const v = s.values[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      const norm = Math.max(0, Math.min(1, (v - input.yMin) / span));
      pts.push({
        index: i,
        x: xForIndex(i),
        y: baselineY - norm * plotH,
      });
    }
    if (pts.length === 0) return;
    if (pts.length === 1) {
      pts.unshift({ index: 0, x: padL, y: pts[0]!.y });
    }

    const strokePath = buildMonotonePath(pts);
    const sw = s.strokeWidth ?? (s.dashed ? 1.6 : 2);
    const dashAttr = s.dashed ? ' stroke-dasharray="4 3"' : "";

    if (s.fill) {
      const gradId = `${safePrefix}_${sIdx}`;
      defsParts.push(
        `<linearGradient id="${gradId}" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="${s.color}" stop-opacity="0.26" /><stop offset="100%" stop-color="${s.color}" stop-opacity="0.01" /></linearGradient>`,
      );
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      const areaPath = `${strokePath} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
      layers.push(`<path d="${areaPath}" fill="url(#${gradId})" />`);
    }

    layers.push(
      `<path d="${strokePath}" fill="none" stroke="${s.color}" stroke-width="${sw}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`,
    );

    const focusPt =
      input.activeIndex !== null
        ? (pts.find((p) => p.index === input.activeIndex) ?? pts[pts.length - 1]!)
        : pts[pts.length - 1]!;
    layers.push(
      `<circle cx="${focusPt.x.toFixed(1)}" cy="${focusPt.y.toFixed(1)}" r="4.5" fill="${s.color}" fill-opacity="0.22" /><circle cx="${focusPt.x.toFixed(1)}" cy="${focusPt.y.toFixed(1)}" r="2.3" fill="${s.color}" />`,
    );
  });

  const defs = defsParts.length > 0 ? `<defs>${defsParts.join("")}</defs>` : "";
  // Anchor top-left 1:1 inside square w×w viewBox; parent absolute w×w wrapper prevents flex height squashing.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" preserveAspectRatio="xMinYMin meet">${defs}${gridLines}${crosshair}${layers.join("")}</svg>`;
}

export function T3CurveChart({
  labels,
  series,
  isPercent = false,
  height = 116,
  formatY,
  theme,
  chartId = "t3curve",
}: {
  labels: readonly string[];
  series: readonly CurveSeries[];
  /** When true, auto-fits Y-axis cleanly within [0, 100]% around the actual data range. */
  isPercent?: boolean;
  height?: number;
  formatY: (val: number) => string;
  theme: PluginTheme;
  chartId?: string;
}) {
  const { t } = useTranslation(messages);
  const [measuredWidth, setMeasuredWidth] = useState(260);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextW = Math.floor(event.nativeEvent.layout.width);
    const snapped = Math.max(140, Math.floor(nextW / 16) * 16);
    if (snapped !== measuredWidth) {
      setMeasuredWidth(snapped);
    }
  };

  const trimmed = useMemo(
    () => trimLeadingEmpty(labels, series, isPercent),
    [labels, series, isPercent],
  );

  const { yMin, yMax } = useMemo(
    () => computeAutoYBounds(trimmed.series, isPercent),
    [trimmed.series, isPercent],
  );
  const yMid = (yMin + yMax) / 2;

  const svg = useMemo(
    () =>
      buildMultiSeriesSvg({
        width: measuredWidth,
        height,
        pointCount: trimmed.labels.length,
        series: trimmed.series,
        yMin,
        yMax,
        gridColor: theme.colors.foregroundMuted,
        crosshairColor: theme.colors.foreground,
        activeIndex:
          activeIndex !== null && activeIndex < trimmed.labels.length ? activeIndex : null,
        chartId,
      }),
    [
      measuredWidth,
      height,
      trimmed.labels.length,
      trimmed.series,
      yMin,
      yMax,
      theme.colors.foregroundMuted,
      theme.colors.foreground,
      activeIndex,
      chartId,
    ],
  );

  const xTicks = useMemo(() => {
    const n = trimmed.labels.length;
    if (n === 0) return [];
    if (n <= 4) return trimmed.labels;
    return [
      trimmed.labels[0]!,
      trimmed.labels[Math.floor((n - 1) / 3)]!,
      trimmed.labels[Math.floor(((n - 1) * 2) / 3)]!,
      trimmed.labels[n - 1]!,
    ];
  }, [trimmed.labels]);

  const inspectIdx =
    activeIndex !== null && activeIndex < trimmed.labels.length ? activeIndex : null;

  return (
    <View style={{ gap: 6 }}>
      {/* Legend + Interactive Tap Readout */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {trimmed.series.map((s) => {
            const valIdx =
              inspectIdx !== null
                ? inspectIdx
                : (() => {
                    for (let i = s.values.length - 1; i >= 0; i -= 1) {
                      if (typeof s.values[i] === "number") return i;
                    }
                    return -1;
                  })();
            const rawVal = valIdx >= 0 ? s.values[valIdx] : null;
            return (
              <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <View
                  style={{
                    width: s.dashed ? 10 : 7,
                    height: s.dashed ? 2 : 7,
                    borderRadius: 4,
                    backgroundColor: s.color,
                  }}
                />
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 10 }}>
                  {s.label}
                  {typeof rawVal === "number" ? ` ${formatY(rawVal)}` : ""}
                </Text>
              </View>
            );
          })}
        </View>
        {inspectIdx !== null ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveIndex(null)}
            style={{
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 5,
              backgroundColor: theme.colors.surface2,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 10, fontWeight: "600" }}>
              {trimmed.labels[inspectIdx]} ×
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Recessed T3 Code Chart Box */}
      <View
        style={{
          paddingTop: 6,
          paddingBottom: 6,
          paddingLeft: 6,
          paddingRight: 8,
          borderRadius: 10,
          backgroundColor: theme.colors.surface0,
          borderWidth: 1,
          borderColor: theme.colors.border,
          gap: 4,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "stretch", gap: 6 }}>
          {/* Left Y-axis column */}
          <View
            style={{
              width: 42,
              height,
              justifyContent: "space-between",
              alignItems: "flex-end",
              paddingVertical: 4,
            }}
          >
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 9 }}>
              {formatY(yMax)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 9 }}>
              {formatY(yMid)}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 9 }}>
              {formatY(yMin)}
            </Text>
          </View>

          {/* Clipped full-width SVG plot canvas */}
          <View
            onLayout={handleLayout}
            style={{
              flex: 1,
              height,
              overflow: "hidden",
              position: "relative",
            }}
          >
            {/* Absolute square wrapper prevents flex height clamping from squashing the SVG */}
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: measuredWidth,
                height: measuredWidth,
              }}
            >
              <Icon icon={{ svg }} size={measuredWidth} color={theme.colors.accent} />
            </View>

            {trimmed.labels.length > 1 ? (
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  flexDirection: "row",
                }}
              >
                {trimmed.labels.map((lbl, idx) => (
                  <Pressable
                    key={`${lbl}_${idx}`}
                    accessibilityRole="button"
                    accessibilityLabel={t("chart.inspectPointA11y", { label: lbl })}
                    onPress={() => setActiveIndex((cur) => (cur === idx ? null : idx))}
                    style={{ flex: 1, height: "100%" }}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </View>

        {/* Bottom X-axis ticks */}
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingLeft: 48,
          }}
        >
          {xTicks.map((tick, i) => (
            <Text
              key={`${tick}_${i}`}
              style={{ color: theme.colors.foregroundMuted, fontSize: 9 }}
            >
              {tick}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
}
