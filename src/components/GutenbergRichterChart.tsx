import React from 'react';
import type { GutenbergRichterStats } from '../types/geophysics.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface GutenbergRichterChartProps {
  stats: GutenbergRichterStats;
  t: TranslationBundle;
}

export const GutenbergRichterChart: React.FC<GutenbergRichterChartProps> = ({ stats, t }) => {
  const width = 560;
  const height = 210;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxLogN = Math.max(
    2.5,
    ...stats.magnitudeBins.map((b) => Math.log10(Math.max(1, b.cumulativeCount))),
    ...stats.magnitudeBins.map((b) => Math.log10(Math.max(1, b.theoreticalCount))),
  );

  const pointsEmpirical = stats.magnitudeBins.map((b, i) => {
    const x = padL + (i / Math.max(1, stats.magnitudeBins.length - 1)) * plotW;
    const logVal = b.cumulativeCount > 0 ? Math.log10(b.cumulativeCount) : 0;
    const y = padT + plotH - (logVal / maxLogN) * plotH;
    return { x, y, b };
  });

  const pointsTheory = stats.magnitudeBins.map((b, i) => {
    const x = padL + (i / Math.max(1, stats.magnitudeBins.length - 1)) * plotW;
    const logVal = Math.max(0, Math.log10(Math.max(1, b.theoreticalCount)));
    const y = padT + plotH - (logVal / maxLogN) * plotH;
    return { x, y };
  });

  const theoryPath = pointsTheory.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const empPath = pointsEmpirical.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{t.gutenbergTitle}</h3>
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
          <span>b = <strong className="text-cyan-700">{stats.bValue.toFixed(3)}</strong></span>
          <span>a = <strong className="text-slate-900">{stats.aValue.toFixed(2)}</strong></span>
          <span>E = <strong className="text-amber-700">{stats.totalEnergyJoules.toExponential(1)} J</strong></span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {/* Horizontal gridlines */}
        {[0, 0.5, 1, 1.5, 2, 2.5].map((tick) => {
          if (tick > maxLogN) return null;
          const y = padT + plotH - (tick / maxLogN) * plotH;
          return (
            <g key={tick}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#CBD5E1" strokeWidth="1" />
              <text x={padL - 8} y={y + 3} textAnchor="end" fill="#475569" fontSize="10" fontFamily="JetBrains Mono">
                10^{tick.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Theoretical Gutenberg-Richter Dashed Line */}
        {theoryPath && (
          <path d={theoryPath} fill="none" stroke="#D97706" strokeWidth="1.6" strokeDasharray="5,4" />
        )}

        {/* Empirical Cumulative Curve */}
        {empPath && <path d={empPath} fill="none" stroke="#0891B2" strokeWidth="2.1" />}

        {pointsEmpirical.map(({ x, y, b }) => (
          <g key={b.bin}>
            <circle cx={x} cy={y} r="3.5" fill="#0891B2" stroke="#EAEEF4" strokeWidth="1.4" />
            <text x={x} y={height - 8} textAnchor="middle" fill="#475569" fontSize="10" fontFamily="JetBrains Mono">
              {b.bin}
            </text>
          </g>
        ))}
      </svg>

      <div className="flex items-center justify-between text-[11px] text-slate-600 mt-1 font-mono">
        <span>— Empírico acumulado N(≥M)</span>
        <span>-- Ley teórica log₁₀N = {stats.aValue.toFixed(2)} − {stats.bValue.toFixed(2)}M</span>
      </div>
    </div>
  );
};
