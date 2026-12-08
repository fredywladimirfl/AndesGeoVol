import React from 'react';
import { Flame, Radio, TrendingUp, Waves } from 'lucide-react';
import { EAV_BY_LEVEL } from '../data/eavScale.ts';
import type { SeismicForecast, VolcanoPredictionResult, VolcanoRecord } from '../types/geophysics.ts';

interface HazardProjectionPanelProps {
  feedSource: string;
  forecast: SeismicForecast;
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
  selectedVolcanoId: string;
  onInspectVolcano: (volcanoId: string) => void;
}

export const HazardProjectionPanel: React.FC<HazardProjectionPanelProps> = ({
  feedSource,
  forecast,
  volcanoes,
  selectedVolcanoId,
  onInspectVolcano,
}) => {
  const isLiveFeed = feedSource !== 'CSN-Cache';
  const topVolcanoes = [...volcanoes]
    .sort((a, b) => b.prediction.eruptionProb7d - a.prediction.eruptionProb7d)
    .slice(0, 4);

  const activeEonetCount = volcanoes.filter((v) => v.liveSignals?.eonetActive).length;
  const totalVolcanoQuakes = volcanoes.reduce((acc, v) => acc + (v.liveSignals?.nearbyQuakes14d ?? 0), 0);

  const trendColor =
    forecast.trendStatus === 'Aceleración'
      ? 'text-rose-700'
      : forecast.trendStatus === 'Decaimiento'
      ? 'text-emerald-700'
      : 'text-cyan-700';

  return (
    <section className="space-y-4">
      {/* Real-Time Telemetry vs Geophysical Modeling Status Strip */}
      <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-800">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
            <Radio className={`w-3.5 h-3.5 ${isLiveFeed ? 'text-emerald-700' : 'text-amber-700'}`} />
            Estado en Tiempo Real:
          </span>
          <span className="font-mono">
            Sismos:{' '}
            <strong className={isLiveFeed ? 'text-emerald-800' : 'text-amber-800'}>
              {feedSource} (c/10s)
            </strong>
          </span>
          <span className="text-slate-400">·</span>
          <span className="font-mono">
            Volcanes:{' '}
            <strong className="text-cyan-800">
              NASA EONET ({activeEonetCount} activos) + {totalVolcanoQuakes} sismos &lt;50km
            </strong>
          </span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-600">
            Onda 50 Hz / Espectrograma / RSAM-SO₂: síntesis física calibrada por evento y línea base OVDAS
          </span>
        </div>
      </div>

      {/* Side-by-Side Seismic & Volcanic Eruption Projections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: Real-Time Seismic Projection */}
        <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/80 pb-2.5">
            <div className="flex items-center gap-2">
              <Waves className="w-4 h-4 text-cyan-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Proyección Sísmica en Tiempo Real (Gutenberg-Richter · Poisson)
              </h3>
            </div>
            <span className={`text-xs font-mono font-semibold ${trendColor}`}>
              Tendencia: {forecast.trendStatus} ({forecast.trendRatio.toFixed(2)}x)
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="bg-[#E0E5EE] border border-slate-300/80 rounded px-3 py-2">
              <div className="text-slate-600">Tasa Actual (3d / 14d)</div>
              <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {forecast.dailyRate3d} / {forecast.dailyRate14d} ev/día
              </div>
            </div>
            <div className="bg-[#E0E5EE] border border-slate-300/80 rounded px-3 py-2">
              <div className="text-slate-600">Zona Mayor Energía</div>
              <div className="font-semibold text-slate-900 truncate mt-0.5" title={forecast.dominantRegion}>
                {forecast.dominantRegion} ({forecast.dominantRegionCount})
              </div>
            </div>
            <div className="bg-[#E0E5EE] border border-slate-300/80 rounded px-3 py-2">
              <div className="text-slate-600">Réplicas 24h (Omori)</div>
              <div className="font-mono font-bold text-amber-800 tabular-nums mt-0.5">
                {forecast.aftershockMainshockLabel
                  ? `~${forecast.aftershockExpected24h} (${forecast.aftershockMainshockLabel})`
                  : 'Sin sismo M≥4.8 reciente'}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-300/80 text-slate-600 font-mono">
                  <th className="py-1.5 pr-2 font-medium">Umbral</th>
                  <th className="py-1.5 px-2 font-medium text-right">24 horas</th>
                  <th className="py-1.5 px-2 font-medium text-right">7 días</th>
                  <th className="py-1.5 px-2 font-medium text-right">30 días</th>
                  <th className="py-1.5 pl-2 font-medium text-right">Retorno</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300/60 font-mono tabular-nums">
                {forecast.probabilities.map((row) => {
                  const highRisk = row.prob7d >= 45;
                  return (
                    <tr key={row.thresholdMag} className="text-slate-800">
                      <td className="py-1.5 pr-2 font-sans font-medium text-slate-900">{row.label}</td>
                      <td className="py-1.5 px-2 text-right">{row.prob24h}%</td>
                      <td className={`py-1.5 px-2 text-right font-semibold ${highRisk ? 'text-amber-800' : 'text-cyan-800'}`}>
                        {row.prob7d}%
                      </td>
                      <td className="py-1.5 px-2 text-right">{row.prob30d}%</td>
                      <td className="py-1.5 pl-2 text-right text-slate-600">{row.expectedReturnDays} d</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-slate-600 leading-snug">{forecast.methodologyNote}</p>
        </div>

        {/* Right: Volcanic Eruption Window Projection */}
        <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/80 pb-2.5">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Proyección de Ventana Eruptiva (FFM · ML + Señal en Vivo)
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-700">
              <TrendingUp className="w-3.5 h-3.5 text-amber-700" />
              Top 4 Riesgo Chile
            </span>
          </div>

          <div className="space-y-2.5">
            {topVolcanoes.map((v) => {
              const eav = EAV_BY_LEVEL[v.alertLevel];
              const isSelected = v.id === selectedVolcanoId;
              const nearby = v.liveSignals?.nearbyQuakes14d ?? 0;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onInspectVolcano(v.id)}
                  className={`w-full text-left rounded border px-3 py-2 transition-colors ${
                    isSelected
                      ? 'bg-slate-300/65 border-cyan-600/60'
                      : 'bg-[#E0E5EE]/75 border-slate-300/80 hover:bg-slate-300/45'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-900">{v.name}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className={`text-[11px] font-semibold ${eav.textClass}`}>
                        {eav.glyph} {eav.code} · {eav.title}
                      </span>
                    </div>
                    <div className="text-xs font-mono font-bold tabular-nums text-amber-800">
                      Ventana: {v.prediction.estimatedWindowDays}
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-700">
                    <span>
                      Prob. 24h {v.prediction.eruptionProb24h}% · 7d{' '}
                      <strong className="text-slate-900">{v.prediction.eruptionProb7d}%</strong> · 30d{' '}
                      {v.prediction.eruptionProb30d}%
                    </span>
                    <span className="text-slate-600">
                      {v.liveSignals?.eonetActive ? 'EONET Activo · ' : ''}
                      {nearby > 0 ? `${nearby} sismos <50km` : 'Sin enjambre local'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-600 leading-snug">
            Ventanas temporales calculadas mediante aceleración RSAM/SO₂ (Método FFM), razón LP/VT, sismicidad real CSN/USGS a &lt;50 km y avisos activos NASA EONET.
          </p>
        </div>
      </div>
    </section>
  );
};
