import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, ExternalLink, LocateFixed, ShieldAlert } from 'lucide-react';
import type { FocalMechanismData, SeismicEvent, UserGpsCoords } from '../types/geophysics.ts';

interface FocalMechanismAndMmiPanelProps {
  mechanisms: FocalMechanismData[];
  selectedEvent: SeismicEvent | null;
  userGps: UserGpsCoords | null;
  onSelectCoordinates?: (lat: number, lon: number) => void;
}

const REFERENCE_CITIES: Array<{ name: string; region: string; lat: number; lon: number }> = [
  { name: 'Arica', region: 'Arica y Parinacota', lat: -18.47, lon: -70.31 },
  { name: 'Iquique', region: 'Tarapacá', lat: -20.23, lon: -70.14 },
  { name: 'Antofagasta', region: 'Antofagasta', lat: -23.65, lon: -70.40 },
  { name: 'La Serena', region: 'Coquimbo', lat: -29.90, lon: -71.25 },
  { name: 'Valparaíso', region: 'Valparaíso', lat: -33.05, lon: -71.62 },
  { name: 'Santiago', region: 'Metropolitana', lat: -33.45, lon: -70.66 },
  { name: 'Concepción', region: 'Biobío', lat: -36.82, lon: -73.05 },
  { name: 'Temuco', region: 'La Araucanía', lat: -38.73, lon: -72.59 },
  { name: 'Puerto Montt', region: 'Los Lagos', lat: -41.47, lon: -72.94 },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pgaToMmi(pgaG: number): { roman: string; num: number; label: string; colorClass: string } {
  const cmSec2 = pgaG * 980.665;
  // Worden et al. (2012) reversible GMICE relation for PGA (cm/s^2)
  const raw = cmSec2 <= 0.1 ? 1 : 2.2 * Math.log10(cmSec2) + 1.0;
  const mmi = Math.max(1, Math.min(10, Math.round(raw)));
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const labels = [
    'No percibido',
    'Muy débil',
    'Leve',
    'Moderado',
    'Poco fuerte',
    'Fuerte',
    'Muy fuerte',
    'Severo',
    'Violento',
    'Extremo',
  ];
  const colorClass =
    mmi >= 7
      ? 'text-rose-700 font-bold'
      : mmi >= 5
      ? 'text-orange-700 font-semibold'
      : mmi >= 3
      ? 'text-amber-700 font-medium'
      : 'text-slate-600';
  return { roman: romans[mmi - 1], num: mmi, label: labels[mmi - 1], colorClass };
}

function sdrToMomentTensor(strikeDeg: number, dipDeg: number, rakeDeg: number) {
  const s = (strikeDeg * Math.PI) / 180;
  const d = (dipDeg * Math.PI) / 180;
  const r = (rakeDeg * Math.PI) / 180;
  // Aki & Richards convention mapped to Harvard (r, t, p) = (Up, South, East)
  const mrr = Math.sin(2 * d) * Math.sin(r);
  const mtt = -Math.sin(d) * Math.cos(r) * Math.sin(2 * s) - Math.sin(2 * d) * Math.sin(r) * Math.sin(s) ** 2;
  const mpp = Math.sin(d) * Math.cos(r) * Math.sin(2 * s) - Math.sin(2 * d) * Math.sin(r) * Math.cos(s) ** 2;
  const mrt = -Math.cos(d) * Math.cos(r) * Math.cos(s) - Math.cos(2 * d) * Math.sin(r) * Math.sin(s);
  const mrp = Math.cos(d) * Math.cos(r) * Math.sin(s) - Math.cos(2 * d) * Math.sin(r) * Math.cos(s);
  const mtp = -Math.sin(d) * Math.cos(r) * Math.cos(2 * s) - 0.5 * Math.sin(2 * d) * Math.sin(r) * Math.sin(2 * s);
  return { mrr, mtt, mpp, mrt, mrp, mtp };
}

const BeachballCanvas: React.FC<{ mechanism: FocalMechanismData }> = ({ mechanism }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 128;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 12;

    const mt =
      mechanism.tensor ??
      sdrToMomentTensor(
        mechanism.nodalPlane1.strike,
        mechanism.nodalPlane1.dip,
        mechanism.nodalPlane1.rake,
      );

    // Evaluate P-wave radiation polarity on lower-hemisphere equal-area Schmidt projection
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const dx = (px - cx) / radius;
        const dy = (cy - py) / radius; // +North = up
        const r2 = dx * dx + dy * dy;
        if (r2 > 1) continue;

        // Equal-area inverse projection to take-off vector in (r=up, t=south, p=east)
        const sinTheta = Math.sqrt(Math.max(0, r2 * (2 - r2)));
        const cosTheta = 1 - r2;
        const az = Math.atan2(dx, dy); // azimuth from North clockwise

        // Lower hemisphere take-off vector: z_down = cosTheta -> r = -cosTheta
        const gR = -cosTheta;
        const gT = -sinTheta * Math.cos(az); // South = -North
        const gP = sinTheta * Math.sin(az);  // East

        const amp =
          mt.mrr * gR * gR +
          mt.mtt * gT * gT +
          mt.mpp * gP * gP +
          2 * mt.mrt * gR * gT +
          2 * mt.mrp * gR * gP +
          2 * mt.mtp * gT * gP;

        ctx.fillStyle = amp >= 0 ? '#0F172A' : '#F8FAFC';
        ctx.fillRect(px, py, 1.1, 1.1);
      }
    }

    // Crisp outer perimeter & cardinal ticks
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 9);
    ctx.fillText('S', cx, size - 2);
    ctx.fillText('O', 6, cy + 3);
    ctx.fillText('E', size - 6, cy + 3);
  }, [mechanism]);

  return <canvas ref={canvasRef} className="w-[128px] h-[128px] shrink-0 block" />;
};

export const FocalMechanismAndMmiPanel: React.FC<FocalMechanismAndMmiPanelProps> = ({
  mechanisms,
  selectedEvent,
  userGps,
  onSelectCoordinates,
}) => {
  const [selectedMechId, setSelectedMechId] = useState<string>('');

  const activeMech = useMemo(() => {
    if (mechanisms.length === 0) return null;
    if (selectedMechId) {
      const explicit = mechanisms.find((m) => m.id === selectedMechId);
      if (explicit) return explicit;
    }
    if (selectedEvent) {
      const exact = mechanisms.find((m) => m.id === selectedEvent.id);
      if (exact) return exact;
      // Pick closest moment tensor in Chile
      return [...mechanisms].sort(
        (a, b) =>
          haversineKm(a.lat, a.lon, selectedEvent.lat, selectedEvent.lon) -
          haversineKm(b.lat, b.lon, selectedEvent.lat, selectedEvent.lon),
      )[0];
    }
    return mechanisms[0];
  }, [mechanisms, selectedMechId, selectedEvent]);

  const shakeRows = useMemo(() => {
    if (!selectedEvent) return [];
    const points = [
      ...(userGps
        ? [{ name: 'Mi Ubicación GPS', region: 'GPS Activo', lat: userGps.lat, lon: userGps.lon, isGps: true }]
        : []),
      ...REFERENCE_CITIES.map((c) => ({ ...c, isGps: false })),
    ];

    return points
      .map((pt) => {
        const epiKm = haversineKm(selectedEvent.lat, selectedEvent.lon, pt.lat, pt.lon);
        const hypoKm = Math.sqrt(epiKm ** 2 + Math.max(5, selectedEvent.depthKm) ** 2);
        const pgaG = Math.min(
          1.2,
          Math.max(
            0.0002,
            Math.pow(10, 0.48 * selectedEvent.magnitude - 1.35 * Math.log10(Math.max(15, hypoKm)) - 0.85),
          ),
        );
        const mmi = pgaToMmi(pgaG);
        const pSec = hypoKm / 6.45;
        const sSec = hypoKm / 3.65;
        const eewLeadSec = Number((sSec - pSec).toFixed(1));
        return {
          ...pt,
          epiKm: Number(epiKm.toFixed(1)),
          pgaPctG: Number((pgaG * 100).toFixed(2)),
          mmi,
          pSec: Number(pSec.toFixed(1)),
          sSec: Number(sSec.toFixed(1)),
          eewLeadSec,
        };
      })
      .sort((a, b) => {
        if (a.isGps) return -1;
        if (b.isGps) return 1;
        return a.epiKm - b.epiKm;
      })
      .slice(0, 8);
  }, [selectedEvent, userGps]);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* USGS Focal Mechanism ("Pelota de Playa" / Moment Tensor) */}
      <div className="lg:col-span-5 bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-5 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">
              Mecanismo Focal USGS (Tensor de Momento)
            </h3>
          </div>
          {mechanisms.length > 0 && (
            <select
              aria-label="Seleccionar tensor de momento"
              value={activeMech?.id ?? ''}
              onChange={(e) => setSelectedMechId(e.target.value)}
              className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs font-mono text-slate-900 max-w-[200px]"
            >
              {mechanisms.map((m) => (
                <option key={m.id} value={m.id}>
                  M{m.magnitude.toFixed(1)} · {m.region}
                </option>
              ))}
            </select>
          )}
        </div>

        {activeMech ? (
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <BeachballCanvas mechanism={activeMech} />
            <div className="flex-1 space-y-2 text-xs w-full min-w-0">
              <div className="font-semibold text-slate-950 truncate" title={activeMech.place}>
                M {activeMech.magnitude.toFixed(1)} · {activeMech.region}
              </div>
              <div className="text-slate-600 truncate">{activeMech.place}</div>
              <div className="font-mono text-cyan-800 font-semibold">
                Falla: {activeMech.faultType}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono tabular-nums text-[11px] text-slate-700">
                <div>
                  <span className="text-slate-500 block">Plano Nodal 1</span>
                  <span>
                    {activeMech.nodalPlane1.strike}° / {activeMech.nodalPlane1.dip}° /{' '}
                    {activeMech.nodalPlane1.rake}°
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Plano Nodal 2</span>
                  <span>
                    {activeMech.nodalPlane2.strike}° / {activeMech.nodalPlane2.dip}° /{' '}
                    {activeMech.nodalPlane2.rake}°
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Momento M₀</span>
                  <span>{activeMech.scalarMomentNm.toExponential(2)} N·m</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Doble Cupla</span>
                  <span>{activeMech.percentDoubleCouple}% · Prof {activeMech.depthKm} km</span>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-1">
                {onSelectCoordinates && (
                  <button
                    type="button"
                    onClick={() => onSelectCoordinates(activeMech.lat, activeMech.lon)}
                    className="text-xs font-medium text-cyan-700 hover:text-cyan-900 underline"
                  >
                    Ver coordenadas ({activeMech.lat.toFixed(2)}°, {activeMech.lon.toFixed(2)}°)
                  </button>
                )}
                <a
                  href={activeMech.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950"
                >
                  USGS <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-slate-600">
            Consultando tensores de momento USGS para Chile...
          </div>
        )}
      </div>

      {/* Estimated MMI (Mercalli Modificada), PGA (%g) & Early Warning S-P Countdown */}
      <div className="lg:col-span-7 bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-300/90 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">
              Intensidad Mercalli (MMI), PGA y Margen EEW (Onda S − Onda P)
            </h3>
          </div>
          {selectedEvent && (
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              Base: M{selectedEvent.magnitude.toFixed(1)} · {selectedEvent.region} ({selectedEvent.depthKm} km)
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#DCE1EA] border-b border-slate-300/80 text-slate-700 font-mono">
              <tr>
                <th className="px-4 py-2 font-semibold">Ciudad / Punto</th>
                <th className="px-3 py-2 font-semibold text-right">Dist. Epi.</th>
                <th className="px-3 py-2 font-semibold text-right">PGA est.</th>
                <th className="px-3 py-2 font-semibold">Mercalli MMI</th>
                <th className="px-3 py-2 font-semibold text-right">Arribo P / S</th>
                <th className="px-4 py-2 font-semibold text-right">Alerta EEW (S−P)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300/60 font-mono tabular-nums">
              {shakeRows.map((row) => (
                <tr key={row.name} className={row.isGps ? 'bg-cyan-600/12' : 'hover:bg-slate-300/25'}>
                  <td className="px-4 py-2 font-sans">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                      {row.isGps && <LocateFixed className="w-3.5 h-3.5 text-cyan-700 shrink-0" />}
                      {row.name}
                    </span>
                    <span className="text-[11px] text-slate-500 ml-1.5">{row.region}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-slate-700">{row.epiKm} km</td>
                  <td className="px-3 py-2 text-right text-slate-800 font-semibold">{row.pgaPctG}%g</td>
                  <td className={`px-3 py-2 font-sans ${row.mmi.colorClass}`}>
                    {row.mmi.roman} · {row.mmi.label}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-600">
                    {row.pSec}s / {row.sSec}s
                  </td>
                  <td className="px-4 py-2 text-right font-bold text-cyan-800">
                    {row.eewLeadSec} s
                  </td>
                </tr>
              ))}
              {shakeRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-600 font-sans">
                    Selecciona un sismo en el mapa o catálogo para estimar intensidad Mercalli y ventana de alerta EEW.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
