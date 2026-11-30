import './CrowdChart.css';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  placeMarkers,
  plotArea,
  pointXY,
  polylinePoints,
  yForPct,
  type ChartBox,
  type TimeRange,
} from '../../shared/chartGeometry';
import type { CallMarker, CrowdPoint, Side } from '../../shared/types';

export type ChartSeries = {
  id: string;
  label: string;
  points: ReadonlyArray<CrowdPoint>;
  emphasis: 'primary' | 'secondary';
};

export type ChartTick = {
  at: string;
  label: string;
};

export type CrowdChartProps = {
  ariaLabel: string;
  range: TimeRange;
  series: ReadonlyArray<ChartSeries>;
  markers?: ReadonlyArray<CallMarker>;
  // Your call. With `avatarUrl` (your snoovatar) it shows in a ring of your
  // side's color; without it, or if the image fails, a plain dot.
  you?: { marker: CallMarker; label: string; avatarUrl?: string };
  outcome?: { winningSide: Side; label: string };
  showLatest?: boolean;
  timeTicks?: ReadonlyArray<ChartTick>;
  pctTicks?: ReadonlyArray<number>;
  box?: ChartBox;
};

// Your snoovatar on the chart: the circle's radius, how far the image is
// zoomed in, and where the head sits in the unzoomed picture (fraction from
// the top), which is put at the circle's center.
const AVATAR_R = 13;
const AVATAR_ZOOM = 1.1;
const AVATAR_HEAD_Y = 0.29;
// Radius of another player's snoovatar on a call dot.
const MARKER_R = 7;

const DEFAULT_BOX: ChartBox = {
  width: 342,
  height: 200,
  padding: { top: 10, right: 4, bottom: 30, left: 32 },
};

export const CrowdChart = ({
  ariaLabel,
  range,
  series,
  markers = [],
  you,
  outcome,
  showLatest = false,
  timeTicks = [],
  pctTicks = [0, 50, 100],
  box: givenBox = DEFAULT_BOX,
}: CrowdChartProps) => {
  // Draws at the width it's given, in real pixels, at a fixed height: on a
  // wide screen the plot gets wider while text, dots and lines keep their size.
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const measure = () => {
      const next = Math.round(svg.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const box = width ? { ...givenBox, width } : givenBox;
  const clipId = useId();
  const [avatarFailed, setAvatarFailed] = useState(false);
  // Other players' snoovatars that didn't load: those calls show as dots.
  const [failedMarkers, setFailedMarkers] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const avatar = avatarFailed ? undefined : you?.avatarUrl;
  const area = plotArea(box);
  const mid = yForPct(area, 50);
  const primary = series.find((s) => s.emphasis === 'primary');
  const latest = showLatest
    ? primary?.points[primary.points.length - 1]
    : undefined;
  const latestXY = latest ? pointXY(area, range, latest) : null;
  const youXY = you ? pointXY(area, range, you.marker) : null;

  return (
    <svg
      ref={ref}
      data-component="crowd-chart"
      viewBox={`0 0 ${box.width} ${box.height}`}
      style={{ height: box.height }}
      role="img"
      aria-label={ariaLabel}
      // Settled charts draw their line in before the outcome shows.
      data-settled={outcome ? '' : undefined}
    >
      {outcome ? (
        <g data-part="outcome" data-side={outcome.winningSide}>
          <rect
            x={area.left}
            y={outcome.winningSide === 'yes' ? area.top : mid}
            width={area.right - area.left}
            height={
              outcome.winningSide === 'yes' ? mid - area.top : area.bottom - mid
            }
          />
          <text
            x={area.left + 8}
            y={outcome.winningSide === 'yes' ? area.top + 14 : area.bottom - 8}
          >
            {outcome.label}
          </text>
        </g>
      ) : null}

      <g data-part="pct-grid">
        {pctTicks.map((pct) => {
          const y = yForPct(area, pct);
          return (
            <g key={pct} data-pct={pct}>
              <line x1={area.left} y1={y} x2={area.right} y2={y} />
              <text x={area.left - 4} y={y + 4} textAnchor="end">
                {pct}%
              </text>
            </g>
          );
        })}
      </g>

      {series.map((s) => (
        <polyline
          key={s.id}
          data-part="series"
          data-emphasis={s.emphasis}
          fill="none"
          {...(outcome ? { pathLength: 1 } : {})}
          points={polylinePoints(area, range, s.points)}
        />
      ))}

      <g data-part="markers">
        {placeMarkers(area, range, markers).map((m, i) => {
          const key = `${m.at}-${m.side}-${m.x}`;
          const url =
            m.avatarUrl && !failedMarkers.has(m.avatarUrl)
              ? m.avatarUrl
              : undefined;
          if (!url) {
            return (
              <circle key={key} data-side={m.side} cx={m.x} cy={m.y} r={3.5} />
            );
          }
          // Another player's call: their snoovatar, ringed in their side.
          const id = `${clipId}-m${i}`;
          const size = 2 * MARKER_R * AVATAR_ZOOM;
          return (
            <g key={key} data-part="marker-avatar" data-side={m.side}>
              <clipPath id={id}>
                <circle cx={m.x} cy={m.y} r={MARKER_R} />
              </clipPath>
              <circle cx={m.x} cy={m.y} r={MARKER_R + 1.5} />
              <circle
                data-part="avatar-backdrop"
                cx={m.x}
                cy={m.y}
                r={MARKER_R}
              />
              <image
                href={url}
                x={m.x - size / 2}
                y={m.y - size * AVATAR_HEAD_Y}
                width={size}
                height={size}
                preserveAspectRatio="xMidYMin slice"
                clipPath={`url(#${id})`}
                onError={() =>
                  setFailedMarkers((prev) => new Set(prev).add(url))
                }
              />
            </g>
          );
        })}
      </g>

      {latestXY ? (
        <circle data-part="latest" cx={latestXY.x} cy={latestXY.y} r={6} />
      ) : null}

      {you && youXY ? (
        <g data-part="you" data-side={you.marker.side}>
          {avatar ? (
            <>
              <clipPath id={clipId}>
                <circle cx={youXY.x} cy={youXY.y} r={AVATAR_R} />
              </clipPath>
              <circle cx={youXY.x} cy={youXY.y} r={AVATAR_R + 3} />
              <circle
                data-part="avatar-backdrop"
                cx={youXY.x}
                cy={youXY.y}
                r={AVATAR_R}
              />
              {/* A snoovatar is a full-body figure with room around it:
                  zoom toward the head, which sits in the upper part. */}
              <image
                href={avatar}
                x={youXY.x - AVATAR_R * AVATAR_ZOOM}
                y={youXY.y - 2 * AVATAR_R * AVATAR_ZOOM * AVATAR_HEAD_Y}
                width={2 * AVATAR_R * AVATAR_ZOOM}
                height={2 * AVATAR_R * AVATAR_ZOOM}
                preserveAspectRatio="xMidYMin slice"
                clipPath={`url(#${clipId})`}
                onError={() => setAvatarFailed(true)}
              />
            </>
          ) : (
            <circle cx={youXY.x} cy={youXY.y} r={8} />
          )}
          <text
            x={youXY.x}
            y={Math.max(area.top + 12, youXY.y - (avatar ? AVATAR_R + 10 : 16))}
            textAnchor={
              youXY.x > (area.left + area.right) / 2 ? 'end' : 'start'
            }
          >
            {you.label}
          </text>
        </g>
      ) : null}

      <g data-part="time-axis">
        {timeTicks.map((tick) => {
          const { x } = pointXY(area, range, { at: tick.at, yesPct: 0 });
          return (
            <text key={tick.at} x={x} y={box.height - 8} textAnchor="middle">
              {tick.label}
            </text>
          );
        })}
      </g>
    </svg>
  );
};
