import React, { useMemo, useState } from 'react';
import { Flame, RefreshCw, RotateCcw, Save, ShieldAlert, SlidersHorizontal, Wind } from 'lucide-react';
import { EAV_BY_LEVEL, EAV_LEVELS } from '../data/eavScale.ts';
import { predictVolcanicActivity } from '../utils/mlPredictor.ts';
import { SeismographPanel } from './SeismographPanel.tsx';
import type {
  AccentTheme,
  AlertLevel,
  VolcanoPredictionResult,
  VolcanoRecord,
  VolcanoTelemetryInput,
  VolcanoWindPlume,
} from '../types/geophysics.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface VolcanoMLPanelProps {
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
  selectedVolcanoId: string;
  activePlume?: VolcanoWindPlume | null;
  onSelectVolcano: (id: string) => void;
  onUpdateVolcanoEav: (volcanoId: string, alertLevel: AlertLevel, notes?: string) => Promise<void>;
  onSyncAllEav: () => Promise<void>;
  onSaveAssessment: (volcano: VolcanoRecord, prediction: VolcanoPredictionResult, telemetry: VolcanoTelemetryInput) => Promise<void>;
  isAuthenticated: boolean;
  accent: AccentTheme;
  t: TranslationBundle;
}

export const VolcanoMLPanel: React.FC<VolcanoMLPanelProps> = ({
  volcanoes,
  selectedVolcanoId,
  activePlume,
  onSelectVolcano,
  onUpdateVolcanoEav,
  onSyncAllEav,
  onSaveAssessment,
  isAuthenticated,
  accent,
  t,
}) => {
  const activeVolcano = useMemo(
    () => volcanoes.find((v) => v.id === selectedVolcanoId) ?? volcanoes[0],
    [volcanoes, selectedVolcanoId],
  );

  const [overrides, setOverrides] = useState<Record<string, VolcanoTelemetryInput>>({});
  const [saving, setSaving] = useState(false);
  const [updatingEav, setUpdatingEav] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [eavNote, setEavNote] = useState('');

  if (!activeVolcano) return null;

  const telemetry = overrides[activeVolcano.id] ?? activeVolcano.telemetry;
  const livePrediction = predictVolcanicActivity(activeVolcano, telemetry);
  const currentEav = EAV_BY_LEVEL[activeVolcano.alertLevel];
  const recommendedEav = EAV_BY_LEVEL[livePrediction.recommendedAlert];

  const updateParam = (key: keyof VolcanoTelemetryInput, value: number) => {
    setOverrides((prev) => ({
      ...prev,
      [activeVolcano.id]: {
        ...telemetry,
        [key]: value,
      },
    }));
  };

  const resetParams = () => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[activeVolcano.id];
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveNotice(null);
    try {
      await onSaveAssessment(activeVolcano, livePrediction, telemetry);
      setSaveNotice('Evaluación ML sincronizada');
      setTimeout(() => setSaveNotice(null), 3500);
    } finally {
      setSaving(false);
    }
  };

  const handleSetEav = async (level: AlertLevel) => {
    setUpdatingEav(true);
    try {
      await onUpdateVolcanoEav(activeVolcano.id, level, eavNote.trim() || undefined);
      setSaveNotice(`Escala actualizada a ${level} · ${EAV_BY_LEVEL[level].title}`);
      setEavNote('');
      setTimeout(() => setSaveNotice(null), 3500);
    } finally {
      setUpdatingEav(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      await onSyncAllEav();
      setSaveNotice('Escala EAV nacional sincronizada con telemetría ML');
      setTimeout(() => setSaveNotice(null), 3500);
    } finally {
      setSyncingAll(false);
    }
  };

  const maxRsamHist = Math.max(...activeVolcano.history7d.map((d) => d.rsam), telemetry.rsam, 100);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Volcano List with Live EAV Levels */}
        <div className="lg:col-span-4 bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-300/90 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-700" />
            <h2 className="text-sm font-semibold text-slate-900">Red Volcánica · Escala EAV</h2>
          </div>
          <button
            type="button"
            disabled={syncingAll}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-cyan-600/15 border border-cyan-600/45 text-cyan-800 rounded hover:bg-cyan-600/25 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3 h-3 ${syncingAll ? 'animate-spin' : ''}`} />
            Actualizar EAV
          </button>
        </div>

        <div className="divide-y divide-slate-300/70 overflow-y-auto flex-1 max-h-[780px]">
          {volcanoes.map((v) => {
            const isSelected = v.id === activeVolcano.id;
            const eav = EAV_BY_LEVEL[v.alertLevel];
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectVolcano(v.id)}
                className={`w-full text-left px-4 py-3 transition-colors flex items-center justify-between gap-3 ${
                  isSelected ? 'bg-slate-300/65' : 'hover:bg-slate-300/35'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{v.name}</div>
                  <div className="text-xs text-slate-600 truncate">
                    {v.region} <span className="mx-1">·</span> {v.elevationM} m <span className="mx-1">·</span> {v.stationCode}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`text-xs font-semibold ${eav.textClass}`}>
                    {eav.glyph} {eav.code} · {eav.title}
                  </div>
                  <div className="text-xs font-mono text-slate-700 tabular-nums">{v.prediction.eruptionProb7d}% (7d)</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right ML Analytical Workspace & EAV Management */}
      <div className="lg:col-span-8 space-y-5">
        <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-300/80">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{activeVolcano.name}</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {activeVolcano.volcanoType} · {activeVolcano.region} · Última erupción:{' '}
                {activeVolcano.lastEruptionYear > 0 ? activeVolcano.lastEruptionYear : 'Holoceno'} · Estación {activeVolcano.stationCode}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={resetParams}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-300 text-slate-700 rounded hover:text-slate-950 hover:bg-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restablecer
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-700 text-white rounded hover:bg-cyan-600 transition-colors disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Guardando...' : isAuthenticated ? t.saveSnapshot : 'Guardar Local'}
              </button>
            </div>
          </div>

          {saveNotice && (
            <div className="mt-3 text-xs text-emerald-700 font-medium">{saveNotice}</div>
          )}

          {/* Official EAV Scale Control & Criteria Strip */}
          <div className="py-4 border-b border-slate-300/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className={`w-4 h-4 ${currentEav.textClass}`} />
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-800">
                  Escala de Alerta Volcánica (EAV — OVDAS / SERNAGEOMIN)
                </span>
              </div>
              <div className="text-xs font-mono text-slate-600 tabular-nums">
                Vigente: <span className={`font-semibold ${currentEav.textClass}`}>{currentEav.code} · {currentEav.title}</span> ·{' '}
                Radio exclusión {currentEav.exclusionRadiusKm} km · {activeVolcano.eavSource}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {EAV_LEVELS.map((item) => {
                const isActive = activeVolcano.alertLevel === item.level;
                const isMlRec = livePrediction.recommendedAlert === item.level;
                return (
                  <button
                    key={item.level}
                    type="button"
                    disabled={updatingEav}
                    onClick={() => handleSetEav(item.level)}
                    className={`text-left p-2.5 rounded border transition-colors ${
                      isActive
                        ? `${item.bgClass} ${item.borderClass} text-slate-900`
                        : 'bg-slate-50 border-slate-300 text-slate-600 hover:border-slate-400 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={`text-xs font-semibold ${item.textClass}`}>
                        {item.glyph} {item.code}
                      </span>
                      {isMlRec && (
                        <span className="text-[10px] font-mono font-semibold text-cyan-700">ML</span>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-slate-900 mt-1 line-clamp-1">{item.title}</div>
                    <div className="text-[10px] font-mono text-slate-600 mt-0.5">
                      Radio {item.exclusionRadiusKm} km
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>{currentEav.criteria}</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={eavNote}
                  onChange={(e) => setEavNote(e.target.value)}
                  placeholder="Nota técnica EAV opcional..."
                  className="bg-slate-50 border border-slate-300 rounded px-2.5 py-1 text-xs text-slate-900 w-48 focus:outline-none focus:border-cyan-600"
                />
                {activeVolcano.alertLevel !== livePrediction.recommendedAlert && (
                  <button
                    type="button"
                    disabled={updatingEav}
                    onClick={() => handleSetEav(livePrediction.recommendedAlert)}
                    className="px-2.5 py-1 text-xs font-medium bg-amber-500/15 border border-amber-600/45 text-amber-800 rounded hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
                  >
                    Aplicar Sugerencia ML ({recommendedEav.code})
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Core ML Probability & Eruption Window Strip */}
          <div className="py-4 border-b border-slate-300/80 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-600">{t.eruptionProb7d}</div>
                <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
                  {livePrediction.eruptionProb7d}%
                </div>
                <div className={`text-xs font-medium mt-0.5 ${recommendedEav.textClass}`}>
                  {recommendedEav.glyph} Sugerencia ML: {recommendedEav.code}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-600">{t.eruptionProb24h}</div>
                <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
                  {livePrediction.eruptionProb24h}%
                </div>
                <div className="text-xs text-slate-600 mt-0.5 font-mono">Ventana inmediata</div>
              </div>
              <div>
                <div className="text-xs text-slate-600">{t.eruptionProb30d}</div>
                <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
                  {livePrediction.eruptionProb30d}%
                </div>
                <div className="text-xs text-slate-600 mt-0.5 font-mono">Proyección mensual</div>
              </div>
              <div>
                <div className="text-xs text-slate-600">{t.mlConfidence}</div>
                <div className="text-2xl font-mono font-bold text-cyan-700 tabular-nums mt-1">
                  {livePrediction.ensembleConfidence}%
                </div>
                <div className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                  RF {livePrediction.modelBreakdown.randomForestScore}% · LSTM {livePrediction.modelBreakdown.lstmTemporalScore}%
                </div>
              </div>
            </div>

            {/* Eruption Window Estimate + Live EONET/Seismic Signals */}
            <div className="bg-[#E0E5EE] border border-slate-300/80 rounded px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">
                  Proyección de Ventana Eruptiva:{' '}
                  <span className="font-mono text-amber-800">{livePrediction.estimatedWindowDays}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-cyan-800">Tendencia {livePrediction.precursorTrend}</span>
                </div>
                <div className="text-[11px] text-slate-700">{livePrediction.eruptionWindowLabel}</div>
              </div>
              <div className="text-[11px] font-mono text-slate-700 text-right shrink-0">
                <div>
                  Sismos &lt;50km (14d):{' '}
                  <strong className="text-slate-900">{activeVolcano.liveSignals?.nearbyQuakes14d ?? 0}</strong>
                  {activeVolcano.liveSignals && activeVolcano.liveSignals.nearbyMaxMag > 0
                    ? ` (máx M${activeVolcano.liveSignals.nearbyMaxMag.toFixed(1)})`
                    : ''}
                </div>
                <div>
                  NASA EONET:{' '}
                  <strong className={activeVolcano.liveSignals?.eonetActive ? 'text-amber-800' : 'text-emerald-800'}>
                    {activeVolcano.liveSignals?.eonetActive ? 'Aviso Activo' : 'Sin alerta EONET'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Live Open-Meteo GFS Wind & Ash Plume Dispersion */}
            {activePlume && activePlume.volcanoId === activeVolcano.id && (
              <div className="bg-[#E0E5EE] border border-orange-500/40 rounded px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <Wind className="w-4 h-4 text-orange-700 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">
                      Dispersión de Ceniza en Tiempo Real (Open-Meteo GFS):{' '}
                      <span className="font-mono text-orange-800">
                        Hacia {activePlume.downwindCardinal} ({activePlume.downwindAzimuthDeg}°)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-700">
                      Cráter {activePlume.craterTempC}°C · 700 hPa (3km): {activePlume.wind700hPaKmh} km/h · 500 hPa (5.5km):{' '}
                      <strong>{activePlume.wind500hPaKmh} km/h</strong> · 250 hPa (10.5km): {activePlume.wind250hPaKmh} km/h
                    </div>
                  </div>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-800 shrink-0">
                  Alcance +3h: <strong>{activePlume.reach3hKm} km</strong> · +6h:{' '}
                  <strong className="text-orange-800">{activePlume.reach6hKm} km</strong>
                </div>
              </div>
            )}
          </div>

          {/* Interactive Telemetry Simulator + Feature Importances */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-5">
            <div className="space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 uppercase tracking-wider">
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-700" />
                <span>{t.simulateTelemetry}</span>
              </div>

              {[
                { key: 'rsam' as const, label: 'RSAM Tremor (nm/s)', min: 10, max: 350, step: 2, unit: 'nm/s' },
                { key: 'lpVtRatio' as const, label: 'Razón LP / VT', min: 0.2, max: 5.0, step: 0.1, unit: '' },
                { key: 'so2Flux' as const, label: 'Flujo SO2 (t/día)', min: 20, max: 2000, step: 15, unit: 't/d' },
                { key: 'deformationMmYr' as const, label: 'Deformación InSAR (mm/año)', min: 0, max: 45, step: 0.5, unit: 'mm/a' },
                { key: 'thermalAnomalyC' as const, label: 'Anomalía Térmica (°C)', min: 0, max: 120, step: 1, unit: '°C' },
                { key: 'harmonicTremorHz' as const, label: 'Frecuencia Armónica (Hz)', min: 0.6, max: 4.5, step: 0.05, unit: 'Hz' },
              ].map((ctrl) => (
                <div key={ctrl.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">{ctrl.label}</span>
                    <span className="font-mono tabular-nums text-cyan-700 font-semibold">
                      {telemetry[ctrl.key]} {ctrl.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={ctrl.step}
                    value={telemetry[ctrl.key]}
                    onChange={(e) => updateParam(ctrl.key, Number(e.target.value))}
                    className="w-full accent-cyan-700 h-1.5 bg-slate-300 rounded-lg cursor-pointer"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider mb-3">
                  {t.featureImportanceTitle}
                </h3>
                <div className="space-y-2.5">
                  {livePrediction.featureImportances.map((fi) => (
                    <div key={fi.featureKey} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{fi.label}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {fi.valueDisplay} · <span className="text-slate-900 font-semibold">{fi.contributionPct}%</span>
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-300 rounded overflow-hidden">
                        <div
                          className="h-full bg-cyan-600 transition-all duration-150"
                          style={{ width: `${Math.min(100, fi.contributionPct * 2.2)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-300/80">
                <div className="flex items-center justify-between text-xs text-slate-600 mb-2">
                  <span>Evolución RSAM 7 días (nm/s)</span>
                  <span className="font-mono tabular-nums">Máx: {Math.round(maxRsamHist)} nm/s</span>
                </div>
                <div className="flex items-end gap-2 h-24 pt-2">
                  {activeVolcano.history7d.map((day, idx) => {
                    const val = idx === activeVolcano.history7d.length - 1 ? telemetry.rsam : day.rsam;
                    const hPct = Math.max(8, (val / maxRsamHist) * 100);
                    return (
                      <div key={day.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                        <div
                          className={`w-full rounded-t transition-all ${
                            idx === activeVolcano.history7d.length - 1 ? 'bg-amber-600' : 'bg-cyan-600/70'
                          }`}
                          style={{ height: `${hPct}%` }}
                        />
                        <span className="text-[10px] font-mono text-slate-600">{day.day}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {livePrediction.anomalyFlags.length > 0 && (
                <div className="pt-2 border-t border-slate-300/80 space-y-1">
                  <div className="text-xs font-medium text-amber-700">Anomalías Detectadas</div>
                  <ul className="text-xs text-slate-700 space-y-0.5">
                    {livePrediction.anomalyFlags.map((flag) => (
                      <li key={flag}>· {flag}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>

      {/* Dedicated Live Volcano Seismograph & STFT Spectrogram (Side-by-Side) */}
      <SeismographPanel
        mode="volcanic"
        layout="split"
        selectedEvent={null}
        selectedVolcano={activeVolcano}
        volcanoTelemetryOverride={telemetry}
        volcanoes={volcanoes}
        onSelectVolcano={onSelectVolcano}
        accent={accent}
        t={t}
      />
    </div>
  );
};
