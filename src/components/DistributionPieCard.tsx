import React, { useMemo } from 'react';
import { PieChart } from 'lucide-react';
import { LoadingSpinner } from './LoadingIndicator';

const PIE_COLORS = [
  '#C46339',
  '#D08030',
  '#1B1B1B',
  '#00A450',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#0D9488',
];

export interface PieOption {
  id: number;
  label: string;
}

export interface PieSliceInput {
  id: number;
  label: string;
  count: number;
}

interface DistributionPieCardProps {
  title: string;
  subtitleUnit?: string;
  centerLabel: string;
  emptyText: string;
  loadingText: string;
  loading?: boolean;
  options: PieOption[];
  selectedId: number;
  onSelectChange: (id: number) => void;
  items: PieSliceInput[];
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  // Full circle special case
  if (sweep >= Math.PI * 2 - 0.001) {
    const mid = startAngle + Math.PI;
    return [
      describeDonutArc(cx, cy, outerR, innerR, startAngle, mid),
      describeDonutArc(cx, cy, outerR, innerR, mid, startAngle + Math.PI * 2 - 0.002),
    ].join(' ');
  }
  const largeArc = sweep > Math.PI ? 1 : 0;
  const p1 = polarToCartesian(cx, cy, outerR, startAngle);
  const p2 = polarToCartesian(cx, cy, outerR, endAngle);
  const p3 = polarToCartesian(cx, cy, innerR, endAngle);
  const p4 = polarToCartesian(cx, cy, innerR, startAngle);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function spreadLabels<T extends { y: number }>(arr: T[], minGap = 18, minY = 18, maxY = 202): T[] {
  const sorted = [...arr].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].y - sorted[i - 1].y < minGap) {
      sorted[i] = { ...sorted[i], y: sorted[i - 1].y + minGap };
    }
  }
  if (sorted.length > 0 && sorted[sorted.length - 1].y > maxY) {
    const shift = sorted[sorted.length - 1].y - maxY;
    sorted[sorted.length - 1] = { ...sorted[sorted.length - 1], y: maxY };
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1].y - sorted[i].y < minGap) {
        sorted[i] = { ...sorted[i], y: sorted[i + 1].y - minGap };
      } else if (shift > 0) {
        break;
      }
    }
  }
  if (sorted.length > 0 && sorted[0].y < minY) {
    sorted[0] = { ...sorted[0], y: minY };
  }
  return sorted;
}

export const DistributionPieCard: React.FC<DistributionPieCardProps> = ({
  title,
  centerLabel,
  emptyText,
  loadingText,
  loading = false,
  options,
  selectedId,
  onSelectChange,
  items,
}) => {
  const chart = useMemo(() => {
    const cx = 210;
    const cy = 110;
    const outerR = 56;
    const innerR = 34;

    const total = items.reduce((sum, item) => sum + item.count, 0);
    const nonZero = items
      .map((item, idx) => ({ ...item, color: PIE_COLORS[idx % PIE_COLORS.length] }))
      .filter((item) => item.count > 0);

    let angle = -Math.PI / 2;
    const rawSlices = nonZero.map((item) => {
      const pct = total > 0 ? (item.count / total) * 100 : 0;
      const sweep = total > 0 ? (item.count / total) * Math.PI * 2 : 0;
      const startAngle = angle;
      const endAngle = angle + sweep;
      const midAngle = startAngle + sweep / 2;
      angle = endAngle;

      const pStart = polarToCartesian(cx, cy, outerR + 2, midAngle);
      const pElbow = polarToCartesian(cx, cy, outerR + 14, midAngle);
      const isRight = Math.cos(midAngle) >= 0;

      return {
        ...item,
        pct,
        path: describeDonutArc(cx, cy, outerR, innerR, startAngle, endAngle),
        pStart,
        pElbow,
        isRight,
        y: pElbow.y,
      };
    });

    const rightLabels = spreadLabels(rawSlices.filter((s) => s.isRight));
    const leftLabels = spreadLabels(rawSlices.filter((s) => !s.isRight));
    const positioned = [...rightLabels, ...leftLabels];

    return { cx, cy, total, slices: positioned };
  }, [items]);

  return (
    <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 sm:p-5 flex flex-col gap-3 h-full">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#FDF3E4] text-[#C46339] flex items-center justify-center shrink-0">
            <PieChart className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-[#1A1A1A] truncate">{title}</h2>
          </div>
        </div>

        <select
          value={selectedId}
          onChange={(e) => onSelectChange(Number(e.target.value))}
          className="shrink-0 max-w-[48%] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
        >
          {options.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="py-8 flex justify-center">
          <LoadingSpinner size="md" label={loadingText} />
        </div>
      ) : chart.total === 0 ? (
        <p className="text-sm text-[#5F5A54] py-4 text-center">{emptyText}</p>
      ) : (
        <div className="w-full flex-1 flex items-center justify-center" dir="ltr">
          <svg
            viewBox="0 0 420 220"
            className="w-full max-w-[440px] h-auto overflow-visible"
          >
            {/* Slices */}
            {chart.slices.map((s) => (
              <path key={s.id} d={s.path} fill={s.color} stroke="#FFFFFF" strokeWidth={1.5} />
            ))}

            {/* Center Total */}
            <text
              x={chart.cx}
              y={chart.cy - 2}
              textAnchor="middle"
              className="fill-[#1A1A1A] text-[18px] font-extrabold"
            >
              {chart.total}
            </text>
            <text
              x={chart.cx}
              y={chart.cy + 13}
              textAnchor="middle"
              className="fill-[#5F5A54] text-[9px] font-bold"
            >
              {centerLabel}
            </text>

            {/* Leader lines & floating labels */}
            {chart.slices.map((s) => {
              const tickX = s.isRight ? Math.max(s.pElbow.x + 14, chart.cx + 76) : Math.min(s.pElbow.x - 14, chart.cx - 76);
              const textX = s.isRight ? tickX + 5 : tickX - 5;
              return (
                <g key={`lbl-${s.id}`}>
                  <polyline
                    points={`${s.pStart.x.toFixed(1)},${s.pStart.y.toFixed(1)} ${s.pElbow.x.toFixed(1)},${s.y.toFixed(1)} ${tickX.toFixed(1)},${s.y.toFixed(1)}`}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={1.25}
                    strokeOpacity={0.85}
                  />
                  <circle cx={s.pStart.x} cy={s.pStart.y} r={2} fill={s.color} />
                  <text
                    x={textX}
                    y={s.y - 2}
                    textAnchor={s.isRight ? 'start' : 'end'}
                    className="fill-[#1A1A1A] text-[10px] font-extrabold"
                  >
                    {s.label}
                  </text>
                  <text
                    x={textX}
                    y={s.y + 9}
                    textAnchor={s.isRight ? 'start' : 'end'}
                    className="fill-[#5F5A54] text-[9px] font-bold"
                  >
                    {s.count} ({s.pct.toFixed(0)}%)
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
