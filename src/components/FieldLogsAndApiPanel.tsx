import React, { useState } from 'react';
import { BellRing, Code2, KeyRound, Lock, Plus, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import type { AlertRuleRecord, FieldLogRecord } from '../types/geophysics.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface FieldLogsAndApiPanelProps {
  logs: FieldLogRecord[];
  alertRules: AlertRuleRecord[];
  e2eeUnlocked: boolean;
  onUnlockE2EE: (passphrase: string) => Promise<void>;
  onCreateLog: (payload: {
    stationCode: string;
    eventType: 'seismic' | 'volcanic' | 'calibration';
    publicSummary: string;
    magnitudeOrIndex: number;
    confidentialNotes: string;
  }) => Promise<void>;
  onDeleteLog: (id: string) => Promise<void>;
  onCreateAlertRule: (payload: {
    region: string;
    minMagnitude: number;
    volcanoId: string;
    pushEnabled: boolean;
  }) => Promise<void>;
  onDeleteAlertRule: (id: string) => Promise<void>;
  isAuthenticated: boolean;
  t: TranslationBundle;
}

export const FieldLogsAndApiPanel: React.FC<FieldLogsAndApiPanelProps> = ({
  logs,
  alertRules,
  e2eeUnlocked,
  onUnlockE2EE,
  onCreateLog,
  onDeleteLog,
  onCreateAlertRule,
  onDeleteAlertRule,
  isAuthenticated,
  t,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [unlockErr, setUnlockErr] = useState<string | null>(null);

  const [stationCode, setStationCode] = useState('VLL-01');
  const [eventType, setEventType] = useState<'seismic' | 'volcanic' | 'calibration'>('volcanic');
  const [publicSummary, setPublicSummary] = useState('');
  const [magnitudeOrIndex, setMagnitudeOrIndex] = useState('4.2');
  const [confidentialNotes, setConfidentialNotes] = useState('');
  const [submittingLog, setSubmittingLog] = useState(false);

  const [ruleRegion, setRuleRegion] = useState('Todo Chile');
  const [ruleMinMag, setRuleMinMag] = useState('4.5');
  const [ruleVolcanoId, setRuleVolcanoId] = useState('villarrica');

  const [apiPreview, setApiPreview] = useState<string | null>(null);
  const [apiLoading, setApiLoading] = useState(false);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.trim().length < 6) {
      setUnlockErr('Ingresa una frase secreta de al menos 6 caracteres.');
      return;
    }
    setUnlockErr(null);
    await onUnlockE2EE(passphrase.trim());
    setPassphrase('');
  };

  const handleAddLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicSummary.trim()) return;
    setSubmittingLog(true);
    try {
      await onCreateLog({
        stationCode: stationCode.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'CSN-01',
        eventType,
        publicSummary: publicSummary.trim().slice(0, 235),
        magnitudeOrIndex: Number(magnitudeOrIndex) || 0,
        confidentialNotes: confidentialNotes.trim(),
      });
      setPublicSummary('');
      setConfidentialNotes('');
    } finally {
      setSubmittingLog(false);
    }
  };

  const testApiEndpoint = async (endpoint: string) => {
    setApiLoading(true);
    try {
      const res = await fetch(endpoint);
      const data = await res.json();
      setApiPreview(JSON.stringify(data, null, 2).slice(0, 1400) + '\n...');
    } catch (err) {
      setApiPreview(String(err));
    } finally {
      setApiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* E2EE Vault Banner & Passphrase */}
      <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {e2eeUnlocked ? (
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
              ) : (
                <Lock className="w-4 h-4 text-amber-700" />
              )}
              <h2 className="text-sm font-semibold text-slate-900">{t.e2eeTitle}</h2>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl">
              Tus notas de campo confidenciales se cifran localmente en tu navegador con AES-256-GCM (PBKDF2-SHA256) antes de sincronizarse con la nube. La clave nunca abandona tu dispositivo.
            </p>
          </div>

          <form onSubmit={handleUnlock} className="flex items-center gap-2">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder={e2eeUnlocked ? 'Rotar clave E2EE...' : 'Clave secreta (min. 6 car.)'}
              className="bg-slate-50 border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-cyan-600 w-52"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-700 text-white rounded hover:bg-cyan-600 transition-colors whitespace-nowrap shrink-0"
            >
              {e2eeUnlocked ? <Unlock className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
              {e2eeUnlocked ? t.e2eeActive : t.e2eeUnlockBtn}
            </button>
          </form>
        </div>
        {unlockErr && <div className="mt-2 text-xs text-rose-700">{unlockErr}</div>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Daily Field Log Form & History */}
        <div className="lg:col-span-7 bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-300/80 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">{t.logsTitle}</h3>
            <span className="text-xs font-mono text-slate-600">
              {isAuthenticated ? 'Cloud Firestore + E2EE' : 'Almacenamiento Local + E2EE'}
            </span>
          </div>

          <form onSubmit={handleAddLog} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Estación</label>
              <input
                type="text"
                value={stationCode}
                onChange={(e) => setStationCode(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Categoría</label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as 'seismic' | 'volcanic' | 'calibration')}
                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900"
              >
                <option value="seismic">Sismo / Réplica</option>
                <option value="volcanic">Actividad Volcánica</option>
                <option value="calibration">Calibración Sensor</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">Magnitud / Índice</label>
              <input
                type="number"
                step="0.1"
                value={magnitudeOrIndex}
                onChange={(e) => setMagnitudeOrIndex(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono text-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-600 mb-1">Resumen Técnico</label>
              <input
                type="text"
                required
                value={publicSummary}
                onChange={(e) => setPublicSummary(e.target.value)}
                placeholder="Ej. Enjambre LP superficial detectado en flanco NE del Villarrica"
                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-slate-600 mb-1">
                Notas Confidenciales (Cifradas con AES-256-GCM antes de guardar)
              </label>
              <textarea
                rows={2}
                value={confidentialNotes}
                onChange={(e) => setConfidentialNotes(e.target.value)}
                placeholder={
                  e2eeUnlocked
                    ? 'Coordenadas internas de sensor, hipótesis de fractura o protocolo preliminar...'
                    : 'Desbloquea la bóveda E2EE arriba para cifrar notas confidenciales'
                }
                className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end">
              <button
                type="submit"
                disabled={submittingLog}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-cyan-700 text-white rounded hover:bg-cyan-600 transition-colors disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {t.newLogBtn}
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-300/80 max-h-[320px] overflow-y-auto pt-2">
            {logs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-600">
                No hay registros en la bitácora diaria todavía.
              </div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-slate-600 font-mono">
                      <span>{log.stationCode}</span>
                      <span className="mx-1.5">·</span>
                      <span>{log.eventType}</span>
                      <span className="mx-1.5">·</span>
                      <span>Idx {log.magnitudeOrIndex}</span>
                      <span className="mx-1.5">·</span>
                      <span className={log.isEncrypted ? 'text-emerald-700 font-semibold' : 'text-slate-600'}>
                        {log.isEncrypted ? 'AES-256-GCM' : 'Texto plano'}
                      </span>
                    </div>
                    <div className="text-sm text-slate-900">{log.publicSummary}</div>
                    {log.isEncrypted && (
                      <div className="text-xs font-mono text-slate-700 break-all bg-slate-200/70 px-2.5 py-1.5 rounded border border-slate-300">
                        {log.decryptedNotes
                          ? `Descifrado: ${log.decryptedNotes}`
                          : `Ciphertext: ${log.encryptedPayload.slice(0, 72)}...`}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteLog(log.id)}
                    aria-label="Eliminar registro"
                    className="p-1.5 text-slate-500 hover:text-rose-700 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Alert Rules + Third-Party REST API */}
        <div className="lg:col-span-5 space-y-5">
          {/* Alert Rules */}
          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-300/80 pb-2.5">
              <BellRing className="w-4 h-4 text-amber-700" />
              <h3 className="text-sm font-semibold text-slate-900">Reglas de Alerta Nacional (Push)</h3>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={ruleRegion}
                onChange={(e) => setRuleRegion(e.target.value)}
                placeholder="Región"
                className="bg-slate-50 border border-slate-300 rounded px-2 py-1.5 text-xs text-slate-900"
              />
              <input
                type="number"
                step="0.1"
                value={ruleMinMag}
                onChange={(e) => setRuleMinMag(e.target.value)}
                placeholder="Mag >= "
                className="bg-slate-50 border border-slate-300 rounded px-2 py-1.5 text-xs font-mono text-slate-900"
              />
              <button
                type="button"
                onClick={() =>
                  onCreateAlertRule({
                    region: ruleRegion.trim() || 'Todo Chile',
                    minMagnitude: Number(ruleMinMag) || 4.0,
                    volcanoId: ruleVolcanoId,
                    pushEnabled: true,
                  })
                }
                className="px-2.5 py-1.5 text-xs font-medium bg-amber-500/20 border border-amber-600/45 text-amber-900 rounded hover:bg-amber-500/30 transition-colors"
              >
                Agregar Regla
              </button>
            </div>
            <select
              value={ruleVolcanoId}
              onChange={(e) => setRuleVolcanoId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-800"
            >
              <option value="villarrica">Vigilar Volcán Villarrica</option>
              <option value="nevados-chillan">Vigilar Nevados de Chillán</option>
              <option value="lascar">Vigilar Volcán Láscar</option>
              <option value="copahue">Vigilar Volcán Copahue</option>
              <option value="llaima">Vigilar Volcán Llaima</option>
            </select>

            <div className="divide-y divide-slate-300/70 max-h-[140px] overflow-y-auto">
              {alertRules.map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-800 font-mono">
                    {r.region} · M ≥ {r.minMagnitude.toFixed(1)} · {r.volcanoId}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteAlertRule(r.id)}
                    className="text-slate-500 hover:text-rose-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* REST API Documentation & Live Tester */}
          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2 border-b border-slate-300/80 pb-2.5">
              <Code2 className="w-4 h-4 text-cyan-700" />
              <h3 className="text-sm font-semibold text-slate-900">{t.apiTitle}</h3>
            </div>
            <p className="text-xs text-slate-600">
              Endpoints abiertos con CORS para ingesta directa en Python (ObsPy), R, QGIS o Grafana:
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                '/api/v1/seismic/chile',
                '/api/v1/volcanoes/chile',
                '/api/v1/analytics/gutenberg-richter',
              ].map((ep) => (
                <button
                  key={ep}
                  type="button"
                  onClick={() => testApiEndpoint(ep)}
                  className="px-2.5 py-1 text-[11px] font-mono bg-slate-50 border border-slate-300 text-cyan-800 rounded hover:border-cyan-600 transition-colors"
                >
                  GET {ep}
                </button>
              ))}
            </div>
            {apiLoading && <div className="text-xs font-mono text-slate-600">Consultando API...</div>}
            {apiPreview && (
              <pre className="text-[11px] font-mono text-slate-800 bg-[#DCE1EA] border border-slate-300 rounded p-3 overflow-x-auto max-h-48">
                {apiPreview}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
