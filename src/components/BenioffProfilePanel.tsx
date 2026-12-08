import React, { useEffect, useMemo, useRef } from 'react';
import { Compass, Waves } from 'lucide-react';
import type { SeismicEvent } from '../types/geophysics.ts';

interface BenioffProfilePanelProps {
  events: SeismicEvent[];
  selectedEvent: SeismicEvent | null;
  onSelectEvent: (event: SeismicEvent) => void;
}

const CHILE_PORTS = [
  { name: 'Arica', lat: -18.47, lon: -70.31 },
  { name: 'Iquique', lat: -20.23, lon: -70.14 },
  { name: 'Antofagasta', lat: -23.65, lon: -70.4 },
  { name: 'Valparaíso', lat: -33.04, lon: -71.62 },
  { name: 'Talcahuano', lat: -36.72, lon: -73.12 },
  { name: 'Puerto Montt', lat: -41.47, lon: -72.94 },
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

function classifySubductionZone(ev: SeismicEvent): { label: string; colorClass: string } {
  if (ev.depthKm < 22 && ev.lon > -71.2) {
    return { label: 'Cortical Superficial (Falla Andina)', colorClass: 'text-amber-800' };
  }
  if (ev.depthKm <= 48) {
    return { label: 'Interplaca Subducción Somero (Nazca–Sudamérica)', colorClass: 'text-rose-800' };
  }
  if (ev.depthKm <= 150) {
    return { label: 'Intraplaca Profundidad Intermedia', colorClass: 'text-amber-800' };
  }
  return { label: 'Intraplaca Profundo (Plano Benioff)', colorClass: 'text-cyan-800' };
}

export const BenioffProfilePanel: React.FC<BenioffProfilePanelProps> = ({
  events,
  selectedEvent,
  onSelectEvent,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const minLon = -76.0;
  const maxLon = -66.0;
  const maxDepth = 300;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#151C27';
    ctx.fillRect(0, 0, w, h);

    const padL = 42;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const toX = (lon: number) => padL + ((lon - minLon) / (maxLon - minLon)) * plotW;
    const toY = (depth: number) => padT + (Math.min(maxDepth, Math.max(0, depth)) / maxDepth) * plotH;

    // Depth grid lines
    ctx.font = '10px "JetBrains Mono", monospace';
    [0, 50, 100, 150, 200, 250, 300].forEach((d) => {
      const y = toY(d);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(`${d}km`, 4, y + 3);
    });

    // Longitude labels (Trench -> Coast -> Andes)
    [-75, -73, -71, -69, -67].forEach((lon) => {
      const x = toX(lon);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, h - padB);
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.fillText(`${lon}°`, x - 12, h - 8);
    });

    // Reference Nazca Wadati-Benioff subduction slab zone (~25 deg dip from -73.8 trench)
    ctx.save();
    ctx.fillStyle = 'rgba(6, 182, 212, 0.08)';
    ctx.beginPath();
    ctx.moveTo(toX(-74.0), toY(5));
    ctx.lineTo(toX(-66.5), toY(235));
    ctx.lineTo(toX(-66.5), toY(275));
    ctx.lineTo(toX(-74.4), toY(28));
    ctx.closePath();
    ctx.fill();

    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(toX(-74.1), toY(12));
    ctx.lineTo(toX(-66.5), toY(252));
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.font = '10px "IBM Plex Sans", sans-serif';
    ctx.fillText('Fosa Nazca', toX(-75.2), padT + 12);
    ctx.fillText('Costa', toX(-71.8), padT + 12);
    ctx.fillText('Cordillera', toX(-68.3), padT + 12);

    // Plot seismic hypocenters
    events.forEach((ev) => {
      const x = toX(ev.lon);
      const y = toY(ev.depthKm);
      const isSelected = selectedEvent?.id === ev.id;
      const r = Math.max(3, (ev.magnitude - 1.9) * 2.4);
      const color = ev.depthKm < 45 ? '#EF4444' : ev.depthKm < 120 ? '#F59E0B' : '#06B6D4';

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#FACC15' : `${color}99`;
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#FFFFFF' : color;
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();

      if (isSelected) {
        const tag = `M${ev.magnitude.toFixed(1)} · ${ev.depthKm} km (${ev.region})`;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(tag).width;
        const bx = Math.min(w - tw - 14, Math.max(padL + 4, x + r + 6));
        const by = Math.max(padT + 14, y - 12);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(bx, by - 11, tw + 10, 16);
        ctx.fillStyle = '#FDE047';
        ctx.fillText(tag, bx + 5, by);
      }
    });
  }, [events, selectedEvent]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const padL = 42;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = rect.width - padL - padR;
    const plotH = rect.height - padT - padB;

    let closest: SeismicEvent | null = null;
    let bestDist = 18;
    for (const ev of events) {
      const ex = padL + ((ev.lon - minLon) / (maxLon - minLon)) * plotW;
      const ey = padT + (Math.min(maxDepth, Math.max(0, ev.depthKm)) / maxDepth) * plotH;
      const dist = Math.hypot(ex - cx, ey - cy);
      if (dist < bestDist) {
        bestDist = dist;
        closest = ev;
      }
    }
    if (closest) onSelectEvent(closest);
  };

  const tsunamiAnalysis = useMemo(() => {
    if (!selectedEvent) return null;
    const zone = classifySubductionZone(selectedEvent);
    const isOffshoreOrCoastal = selectedEvent.lon <= -70.6 && selectedEvent.depthKm <= 65;

    let status = 'Sin potencial tsunamigénico';
    let statusClass = 'text-emerald-800';
    if (selectedEvent.tsunami || (selectedEvent.magnitude >= 6.8 && isOffshoreOrCoastal)) {
      status = 'Alerta / Evaluación SHOA-PTWC Activa';
      statusClass = 'text-rose-800';
    } else if (selectedEvent.magnitude >= 5.8 && isOffshoreOrCoastal) {
      status = 'Vigilancia Costera Preventiva (M≥5.8 somero)';
      statusClass = 'text-amber-800';
    }

    // Approximate tsunami propagation speed (~360 km/h average across Nazca trench + continental shelf)
    const portEtas = CHILE_PORTS.map((port) => {
      const distKm = haversineKm(selectedEvent.lat, selectedEvent.lon, port.lat, port.lon);
      const etaMin = Math.max(4, Math.round((distKm / 360) * 60));
      return {
        port: port.name,
        distKm: Math.round(distKm),
        etaMin,
      };
    }).sort((a, b) => a.distKm - b.distKm);

    return { zone, status, statusClass, portEtas };
  }, [selectedEvent]);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Benioff Subduction Cross-Section */}
      <div className="lg:col-span-7 bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden flex flex-col">
        <div className="px-4 py-2.5 border-b border-slate-300/90 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-700 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">
              Perfil de Subducción Wadati-Benioff (Nazca–Sudamérica · 0–300 km)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-600">
            Clic en foco para inspeccionar
          </span>
        </div>
        <div className="h-[230px]">
          <canvas
            ref={canvasRef}
            onClick={handleCanvasClick}
            className="w-full h-full block cursor-crosshair"
          />
        </div>
      </div>

      {/* Right: Tectonic Classification & Tsunami Port ETA */}
      <div className="lg:col-span-5 bg-[#EAEEF4] border border-slate-300/90 rounded-lg p-4 flex flex-col justify-between gap-3">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-300/80 pb-2">
            <div className="flex items-center gap-2">
              <Waves className="w-4 h-4 text-cyan-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Régimen Tectónico y Arribo Tsunami (SHOA)
              </h3>
            </div>
            {selectedEvent && (
              <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                M {selectedEvent.magnitude.toFixed(1)} · {selectedEvent.depthKm} km
              </span>
            )}
          </div>

          {tsunamiAnalysis && selectedEvent ? (
            <>
              <div className="text-xs space-y-1">
                <div>
                  <span className="text-slate-600">Régimen: </span>
                  <strong className={tsunamiAnalysis.zone.colorClass}>{tsunamiAnalysis.zone.label}</strong>
                </div>
                <div>
                  <span className="text-slate-600">Evaluación Tsunami: </span>
                  <strong className={tsunamiAnalysis.statusClass}>{tsunamiAnalysis.status}</strong>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                {tsunamiAnalysis.portEtas.map((p) => (
                  <div
                    key={p.port}
                    className="bg-[#E0E5EE] border border-slate-300/80 rounded px-2.5 py-1.5 text-xs"
                  >
                    <div className="font-semibold text-slate-900 truncate">{p.port}</div>
                    <div className="font-mono text-[11px] text-slate-700 tabular-nums">
                      ~{p.etaMin} min · {p.distKm} km
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-600 py-6 text-center">
              Selecciona un sismo para clasificar su plano de subducción y tiempos de arribo costero.
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-600 leading-snug">
          Tiempos teóricos estimados desde el epicentro hacia puertos de Chile según batimetría de margen continental (~360 km/h).
        </p>
      </div>
    </section>
  );
};
