/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Layers, LocateFixed, Minus, Plus, Radio, RotateCcw, Satellite, Waves, Wind } from 'lucide-react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { EAV_BY_LEVEL, EAV_LEVELS } from '../data/eavScale.ts';
import {
  CHILE_C1_STATIONS,
  CHILE_ZONE_OPTIONS,
  formatChileLocalTime,
} from '../data/chileStations.ts';
import type {
  AccentTheme,
  AlertLevel,
  ChileZoneFilter,
  LanguageCode,
  SeismicEvent,
  UserGpsCoords,
  VolcanoPredictionResult,
  VolcanoRecord,
  VolcanoWindPlume,
} from '../types/geophysics.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

export type MapVisualMode = 'satellite' | 'hybrid' | 'terrain' | 'vector';

interface ChileHazardMapProps {
  events: SeismicEvent[];
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
  selectedEventId: string | null;
  selectedVolcanoId: string | null;
  activeStationCode?: string;
  zoneFilter?: ChileZoneFilter;
  liveSurgeEvent?: SeismicEvent | null;
  activePlume?: VolcanoWindPlume | null;
  userGps?: UserGpsCoords | null;
  onSelectEvent: (event: SeismicEvent) => void;
  onSelectStation?: (stationCode: string) => void;
  onSelectVolcano: (volcanoId: string) => void;
  onUpdateVolcanoEav: (volcanoId: string, alertLevel: AlertLevel) => Promise<void>;
  accent: AccentTheme;
  lang: LanguageCode;
  t: TranslationBundle;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

// Simplified accurate geographic outline of Chile (lon, lat)
const CHILE_COAST_POLY: Array<[number, number]> = [
  [-70.38, -18.35], [-70.18, -19.2], [-70.15, -20.22], [-70.21, -21.4],
  [-70.25, -22.1], [-70.48, -23.65], [-70.62, -25.4], [-70.85, -27.05],
  [-71.25, -28.4], [-71.36, -29.9], [-71.65, -31.6], [-71.62, -33.04],
  [-71.85, -34.4], [-72.65, -35.8], [-73.15, -36.82], [-73.65, -37.65],
  [-73.32, -39.4], [-73.75, -40.7], [-74.12, -41.9], [-74.35, -43.4],
  [-74.85, -45.2], [-75.45, -46.9], [-75.15, -48.6], [-75.25, -50.8],
  [-74.65, -52.6], [-73.45, -53.9], [-71.15, -55.1], [-67.8, -55.7],
  [-66.9, -54.8], [-68.6, -52.6], [-70.1, -52.1], [-72.3, -50.2],
  [-71.9, -47.2], [-71.6, -44.8], [-71.5, -42.2], [-71.3, -40.1],
  [-70.8, -38.1], [-70.3, -36.0], [-69.9, -33.8], [-70.0, -31.5],
  [-69.5, -28.8], [-68.5, -26.2], [-67.4, -23.5], [-68.0, -21.0],
  [-68.9, -18.5], [-69.5, -17.55], [-70.38, -18.35],
];

const SUBDUCTION_TRENCH: Array<[number, number]> = [
  [-71.9, -18.0], [-71.5, -21.0], [-71.4, -24.0], [-71.7, -27.5],
  [-72.4, -30.5], [-72.8, -33.5], [-73.8, -36.5], [-74.8, -39.5],
  [-75.5, -43.0], [-76.1, -46.5],
];

const LO_FAULT: Array<[number, number]> = [
  [-71.8, -37.9], [-72.05, -39.5], [-72.3, -41.2], [-72.8, -43.1],
  [-73.2, -44.8], [-73.5, -46.2],
];

const ATACAMA_FAULT: Array<[number, number]> = [
  [-70.05, -20.5], [-70.12, -22.5], [-70.2, -24.5], [-70.35, -26.8], [-70.55, -28.6],
];

// Historical Andean lahar drainage corridors (SERNAGEOMIN reference valleys)
const LAHAR_CHANNELS: Array<{ name: string; path: Array<[number, number]> }> = [
  { name: 'Lahar Villarrica N (Río Turbio · Pucón)', path: [[-71.93, -39.42], [-71.94, -39.35], [-71.97, -39.28]] },
  { name: 'Lahar Villarrica NO (Río Voipir)', path: [[-71.93, -39.42], [-72.05, -39.36], [-72.21, -39.29]] },
  { name: 'Lahar Villarrica S (Coñaripe · Calafquén)', path: [[-71.93, -39.42], [-71.98, -39.50], [-72.02, -39.58]] },
  { name: 'Lahar Llaima N (Río Captrén · Curacautín)', path: [[-71.73, -38.69], [-71.78, -38.55], [-71.88, -38.44]] },
  { name: 'Lahar Llaima SE (Río Trufultruful · Melipeuco)', path: [[-71.73, -38.69], [-71.68, -38.78], [-71.69, -38.86]] },
  { name: 'Lahar Calbuco N (Río Tepú · Ensenada)', path: [[-72.61, -41.33], [-72.57, -41.25], [-72.54, -41.20]] },
  { name: 'Lahar Calbuco S (Río Blanco · Correntoso)', path: [[-72.61, -41.33], [-72.66, -41.40], [-72.71, -41.47]] },
  { name: 'Lahar Nevados de Chillán (Valle Las Trancas)', path: [[-71.38, -36.86], [-71.48, -36.90], [-71.62, -36.92]] },
];

const EEW_RINGS_SEC = [10, 20, 35];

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

const CITIES: Array<{ name: string; lat: number; lon: number }> = [
  { name: 'Arica', lat: -18.47, lon: -70.31 },
  { name: 'Iquique', lat: -20.23, lon: -70.14 },
  { name: 'Antofagasta', lat: -23.65, lon: -70.4 },
  { name: 'Copiapó', lat: -27.36, lon: -70.33 },
  { name: 'La Serena', lat: -29.9, lon: -71.25 },
  { name: 'Santiago', lat: -33.45, lon: -70.66 },
  { name: 'Concepción', lat: -36.82, lon: -73.05 },
  { name: 'Temuco', lat: -38.73, lon: -72.59 },
  { name: 'Puerto Montt', lat: -41.47, lon: -72.94 },
  { name: 'Coyhaique', lat: -45.57, lon: -72.07 },
  { name: 'Punta Arenas', lat: -53.16, lon: -70.91 },
];

interface TectonicOverlayProps {
  events: SeismicEvent[];
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
  activeEvent: SeismicEvent | null;
  showHeatmap: boolean;
  showFaults: boolean;
  showPlume: boolean;
  showHazards: boolean;
  activePlume?: VolcanoWindPlume | null;
  focusTarget: { lat: number; lng: number; zoom?: number } | null;
}

const TectonicGoogleOverlays: React.FC<TectonicOverlayProps> = ({
  events,
  volcanoes,
  activeEvent,
  showHeatmap,
  showFaults,
  showPlume,
  showHazards,
  activePlume,
  focusTarget,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const laharPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const eewCirclesRef = useRef<google.maps.Circle[]>([]);
  const circlesRef = useRef<google.maps.Circle[]>([]);
  const plumePolyRef = useRef<google.maps.Polygon | null>(null);

  // Imperatively manage fault & trench polylines via useRef
  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map || !mapsLib || !showFaults) return;

    const trench = new mapsLib.Polyline({
      map,
      path: SUBDUCTION_TRENCH.map(([lng, lat]) => ({ lat, lng })),
      strokeColor: '#F59E0B',
      strokeOpacity: 0.85,
      strokeWeight: 2,
      icons: [
        {
          icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 3 },
          offset: '0',
          repeat: '12px',
        },
      ],
    });

    const loFault = new mapsLib.Polyline({
      map,
      path: LO_FAULT.map(([lng, lat]) => ({ lat, lng })),
      strokeColor: '#F43F5E',
      strokeOpacity: 0.85,
      strokeWeight: 2,
    });

    const atacamaFault = new mapsLib.Polyline({
      map,
      path: ATACAMA_FAULT.map(([lng, lat]) => ({ lat, lng })),
      strokeColor: '#F43F5E',
      strokeOpacity: 0.85,
      strokeWeight: 2,
    });

    polylinesRef.current = [trench, loFault, atacamaFault];

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, mapsLib, showFaults]);

  // Imperatively manage seismic & volcanic risk heatmap halos via useRef
  useEffect(() => {
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!map || !mapsLib || !showHeatmap) return;

    const nextCircles: google.maps.Circle[] = [];

    events.slice(0, 60).forEach((ev) => {
      const color = ev.magnitude >= 5.0 ? '#EF4444' : ev.magnitude >= 4.0 ? '#F59E0B' : '#06B6D4';
      const radiusM = Math.max(18000, Math.pow(2.15, ev.magnitude - 2.0) * 14000);
      nextCircles.push(
        new mapsLib.Circle({
          map,
          center: { lat: ev.lat, lng: ev.lon },
          radius: radiusM,
          strokeColor: color,
          strokeOpacity: 0.35,
          strokeWeight: 1,
          fillColor: color,
          fillOpacity: Math.min(0.32, 0.1 + (ev.magnitude - 2.5) * 0.055),
          clickable: false,
        }),
      );
    });

    volcanoes.forEach((v) => {
      const eavDef = EAV_BY_LEVEL[v.alertLevel];
      nextCircles.push(
        new mapsLib.Circle({
          map,
          center: { lat: v.lat, lng: v.lon },
          radius: Math.max(12000, eavDef.exclusionRadiusKm * 8000),
          strokeColor: eavDef.colorHex,
          strokeOpacity: 0.65,
          strokeWeight: 1.4,
          fillColor: eavDef.colorHex,
          fillOpacity: v.alertLevel === 'EAV 0' ? 0.1 : 0.24,
          clickable: false,
        }),
      );
    });

    circlesRef.current = nextCircles;

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, mapsLib, showHeatmap, events, volcanoes]);

  // Imperatively manage volcanic ash dispersion plume polygon via useRef
  useEffect(() => {
    if (plumePolyRef.current) {
      plumePolyRef.current.setMap(null);
      plumePolyRef.current = null;
    }
    if (!map || !mapsLib || !showPlume || !activePlume || activePlume.polygonCoords.length < 3) {
      return;
    }
    const poly = new mapsLib.Polygon({
      map,
      paths: activePlume.polygonCoords.map((pt) => ({ lat: pt.lat, lng: pt.lon })),
      strokeColor: '#F97316',
      strokeOpacity: 0.9,
      strokeWeight: 1.6,
      fillColor: '#FB923C',
      fillOpacity: 0.28,
      clickable: false,
    });
    plumePolyRef.current = poly;
    return () => {
      if (plumePolyRef.current) {
        plumePolyRef.current.setMap(null);
        plumePolyRef.current = null;
      }
    };
  }, [map, mapsLib, showPlume, activePlume]);

  // Imperatively manage EEW S-wave warning rings & historical lahar channels
  useEffect(() => {
    laharPolylinesRef.current.forEach((p) => p.setMap(null));
    laharPolylinesRef.current = [];
    eewCirclesRef.current.forEach((c) => c.setMap(null));
    eewCirclesRef.current = [];
    if (!map || !mapsLib || !showHazards) return;

    laharPolylinesRef.current = LAHAR_CHANNELS.map(
      (ch) =>
        new mapsLib.Polyline({
          map,
          path: ch.path.map(([lng, lat]) => ({ lat, lng })),
          strokeColor: '#FB7185',
          strokeOpacity: 0.9,
          strokeWeight: 2.6,
          icons: [
            {
              icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 2.5 },
              offset: '0',
              repeat: '8px',
            },
          ],
          clickable: false,
        }),
    );

    if (activeEvent) {
      eewCirclesRef.current = EEW_RINGS_SEC.map(
        (sec) =>
          new mapsLib.Circle({
            map,
            center: { lat: activeEvent.lat, lng: activeEvent.lon },
            radius: sec * 3650, // Vs ~3.65 km/s = 3650 m/s
            strokeColor: sec === 10 ? '#F43F5E' : sec === 20 ? '#F59E0B' : '#22D3EE',
            strokeOpacity: 0.72,
            strokeWeight: 1.5,
            fillOpacity: 0,
            clickable: false,
          }),
      );
    }

    return () => {
      laharPolylinesRef.current.forEach((p) => p.setMap(null));
      laharPolylinesRef.current = [];
      eewCirclesRef.current.forEach((c) => c.setMap(null));
      eewCirclesRef.current = [];
    };
  }, [map, mapsLib, showHazards, activeEvent]);

  // Smooth pan when user clicks focus button or selects item
  const focusLat = focusTarget?.lat ?? null;
  const focusLng = focusTarget?.lng ?? null;
  const focusZoom = focusTarget?.zoom ?? null;
  useEffect(() => {
    if (!map || focusLat === null || focusLng === null) return;
    map.panTo({ lat: focusLat, lng: focusLng });
    if (focusZoom !== null) {
      map.setZoom(focusZoom);
    }
  }, [map, focusLat, focusLng, focusZoom]);

  return null;
};

export const ChileHazardMap: React.FC<ChileHazardMapProps> = ({
  events,
  volcanoes,
  selectedEventId,
  selectedVolcanoId,
  activeStationCode = 'C1.MT05',
  zoneFilter = 'all',
  liveSurgeEvent,
  activePlume,
  userGps,
  onSelectEvent,
  onSelectStation,
  onSelectVolcano,
  onUpdateVolcanoEav,
  accent,
  lang,
  t,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [mapMode, setMapMode] = useState<MapVisualMode>(MAPS_API_KEY ? 'satellite' : 'vector');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showFaults, setShowFaults] = useState(true);
  const [showVolcanoes, setShowVolcanoes] = useState(true);
  const [showStations, setShowStations] = useState(true);
  const [showPlume, setShowPlume] = useState(true);
  const [showHazards, setShowHazards] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lon: number; riskIndex: number } | null>(null);

  const [infoTarget, setInfoTarget] = useState<
    | { kind: 'volcano'; volcano: VolcanoRecord & { prediction: VolcanoPredictionResult } }
    | { kind: 'event'; event: SeismicEvent }
    | null
  >(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);

  const activeDisplayEvent = useMemo(
    () =>
      liveSurgeEvent ??
      events.find((ev) => ev.id === selectedEventId) ??
      events[0] ??
      null,
    [liveSurgeEvent, events, selectedEventId],
  );

  // Sync map focus smoothly when macro-zone filter changes
  useEffect(() => {
    const zoneDef = CHILE_ZONE_OPTIONS.find((z) => z.id === zoneFilter);
    if (!zoneDef) return;
    setFocusTarget(zoneDef.center);
    if (zoneFilter === 'all') {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } else if (zoneFilter === 'norte') {
      setZoom(2.1);
      setPan({ x: 0, y: 170 });
    } else if (zoneFilter === 'centro') {
      setZoom(2.4);
      setPan({ x: 0, y: 15 });
    } else {
      setZoom(1.9);
      setPan({ x: 0, y: -135 });
    }
  }, [zoneFilter]);

  // Auto-focus and open details whenever a new earthquake surges in real time
  useEffect(() => {
    if (!liveSurgeEvent) return;
    setInfoTarget({ kind: 'event', event: liveSurgeEvent });
    setFocusTarget({ lat: liveSurgeEvent.lat, lng: liveSurgeEvent.lon, zoom: 7 });
  }, [liveSurgeEvent]);

  const minLon = -77.2;
  const maxLon = -65.8;
  const minLat = -56.5;
  const maxLat = -17.0;

  const accentHex = accent === 'amber' ? '#F59E0B' : accent === 'cobalt' ? '#3B82F6' : '#06B6D4';

  const projectPoint = useMemo(() => {
    return (lon: number, lat: number, width: number, height: number) => {
      const baseScaleX = width / (maxLon - minLon);
      const baseScaleY = height / (maxLat - minLat);
      const scale = Math.min(baseScaleX, baseScaleY) * 0.92 * zoom;
      const cx = width / 2 + pan.x;
      const cy = height / 2 + pan.y;
      const midLon = (minLon + maxLon) / 2;
      const midLat = (minLat + maxLat) / 2;
      const x = cx + (lon - midLon) * scale * 0.84;
      const y = cy - (lat - midLat) * scale;
      return { x, y, scale };
    };
  }, [zoom, pan]);

  const unprojectPoint = (x: number, y: number, width: number, height: number) => {
    const baseScaleX = width / (maxLon - minLon);
    const baseScaleY = height / (maxLat - minLat);
    const scale = Math.min(baseScaleX, baseScaleY) * 0.92 * zoom;
    const cx = width / 2 + pan.x;
    const cy = height / 2 + pan.y;
    const midLon = (minLon + maxLon) / 2;
    const midLat = (minLat + maxLat) / 2;
    const lon = midLon + (x - cx) / (scale * 0.84);
    const lat = midLat - (y - cy) / scale;
    return { lon, lat };
  };

  const computeRiskAt = (lat: number, lon: number): number => {
    let risk = 0;
    for (const ev of events) {
      const d2 = (ev.lat - lat) ** 2 + (ev.lon - lon) ** 2;
      const weight = Math.pow(1.75, ev.magnitude - 2.5);
      risk += weight * Math.exp(-d2 / 1.8);
    }
    for (const v of volcanoes) {
      const d2 = (v.lat - lat) ** 2 + (v.lon - lon) ** 2;
      const vWeight = v.prediction.eruptionProb7d / 18 + 0.6;
      risk += vWeight * Math.exp(-d2 / 0.9);
    }
    return Math.min(100, Math.round(risk * 14));
  };

  // Vector canvas render (used when mapMode === 'vector')
  useEffect(() => {
    if (mapMode !== 'vector') return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#1E2633';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(203, 213, 225, 0.1)';
    ctx.lineWidth = 1;
    for (let lon = -76; lon <= -66; lon += 2) {
      const p1 = projectPoint(lon, minLat, width, height);
      const p2 = projectPoint(lon, maxLat, width, height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
    for (let lat = -55; lat <= -18; lat += 5) {
      const p1 = projectPoint(minLon, lat, width, height);
      const p2 = projectPoint(maxLon, lat, width, height);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(`${Math.abs(lat)}°S`, 8, p1.y - 3);
    }

    ctx.beginPath();
    CHILE_COAST_POLY.forEach(([lon, lat], idx) => {
      const p = projectPoint(lon, lat, width, height);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fillStyle = '#2B3547';
    ctx.fill();
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    if (showHeatmap) {
      const step = 12;
      for (let gx = 0; gx < width; gx += step) {
        for (let gy = 0; gy < height; gy += step) {
          const { lon, lat } = unprojectPoint(gx + step / 2, gy + step / 2, width, height);
          if (lat < minLat || lat > maxLat || lon < minLon || lon > maxLon) continue;

          let density = 0;
          for (const ev of events) {
            const d2 = (ev.lat - lat) ** 2 + (ev.lon - lon) ** 2;
            if (d2 < 9) density += Math.pow(1.65, ev.magnitude - 2.5) * Math.exp(-d2 / 1.45);
          }
          for (const v of volcanoes) {
            const d2 = (v.lat - lat) ** 2 + (v.lon - lon) ** 2;
            if (d2 < 6) density += (0.5 + v.prediction.eruptionProb7d / 20) * Math.exp(-d2 / 0.75);
          }

          if (density > 0.25) {
            const norm = Math.min(1, density / 6.5);
            let r = 6;
            let g = 182;
            let b = 212;
            if (norm > 0.65) {
              r = 239;
              g = Math.round(68 + (1 - norm) * 180);
              b = 68;
            } else if (norm > 0.35) {
              r = 245;
              g = 158;
              b = 11;
            }
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(norm * 0.42).toFixed(3)})`;
            ctx.fillRect(gx, gy, step, step);
          }
        }
      }
    }

    if (showFaults) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      SUBDUCTION_TRENCH.forEach(([lon, lat], idx) => {
        const p = projectPoint(lon, lat, width, height);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.6)';
      ctx.lineWidth = 1.3;
      [LO_FAULT, ATACAMA_FAULT].forEach((fault) => {
        ctx.beginPath();
        fault.forEach(([lon, lat], idx) => {
          const p = projectPoint(lon, lat, width, height);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      });
      ctx.restore();
    }

    ctx.font = '10px "IBM Plex Sans", sans-serif';
    CITIES.forEach((city) => {
      const p = projectPoint(city.lon, city.lat, width, height);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      ctx.fillText(city.name, p.x + 6, p.y + 3);
    });

    events.forEach((ev) => {
      const p = projectPoint(ev.lon, ev.lat, width, height);
      const radius = Math.max(3.5, (ev.magnitude - 1.8) * 3.1);
      const isSelected = ev.id === selectedEventId;

      let fill = '#06B6D4';
      if (ev.depthKm < 45) fill = '#EF4444';
      else if (ev.depthKm < 120) fill = '#F59E0B';

      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = fill + '55';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.2 : 1.2;
      ctx.strokeStyle = isSelected ? '#FFFFFF' : fill;
      ctx.stroke();

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + 5, 0, Math.PI * 2);
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        const titleText = `M${ev.magnitude.toFixed(1)} · ${ev.region}`;
        const nameText = ev.place.length > 34 ? `${ev.place.slice(0, 31)}...` : ev.place;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        const w1 = ctx.measureText(titleText).width;
        ctx.font = '10px "IBM Plex Sans", sans-serif';
        const w2 = ctx.measureText(nameText).width;
        const boxW = Math.max(w1, w2) + 12;
        const boxX = Math.min(width - boxW - 6, p.x + radius + 8);
        const boxY = Math.max(6, p.y - 16);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fillRect(boxX, boxY, boxW, 28);
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 1;
        ctx.strokeRect(boxX, boxY, boxW, 28);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        ctx.fillText(titleText, boxX + 6, boxY + 11);
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '10px "IBM Plex Sans", sans-serif';
        ctx.fillText(nameText, boxX + 6, boxY + 23);
      }
    });

    if (showPlume && activePlume && activePlume.polygonCoords.length >= 3) {
      ctx.save();
      ctx.beginPath();
      activePlume.polygonCoords.forEach((pt, idx) => {
        const p = projectPoint(pt.lon, pt.lat, width, height);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#FB923C';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      const tip = activePlume.polygonCoords[3];
      if (tip) {
        const tp = projectPoint(tip.lon, tip.lat, width, height);
        ctx.fillStyle = '#FDBA74';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(`Pluma 500hPa → ${activePlume.downwindCardinal}`, tp.x + 6, tp.y);
      }
      ctx.restore();
    }

    if (showHazards) {
      // Historical lahar channels
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
      ctx.lineWidth = 1.6;
      LAHAR_CHANNELS.forEach((ch) => {
        ctx.beginPath();
        ch.path.forEach(([lon, lat], idx) => {
          const p = projectPoint(lon, lat, width, height);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      });

      // EEW S-wave circles around active event
      if (activeDisplayEvent) {
        const ep = projectPoint(activeDisplayEvent.lon, activeDisplayEvent.lat, width, height);
        const kmPerDegLat = 111.32;
        const pxPerKm = (projectPoint(activeDisplayEvent.lon, activeDisplayEvent.lat + 1, width, height).y - ep.y) / -kmPerDegLat;
        EEW_RINGS_SEC.forEach((sec) => {
          const radKm = sec * 3.65;
          const rPx = Math.abs(radKm * pxPerKm);
          if (rPx < 4) return;
          ctx.beginPath();
          ctx.arc(ep.x, ep.y, rPx, 0, Math.PI * 2);
          ctx.strokeStyle = sec === 10 ? '#F43F5E' : sec === 20 ? '#F59E0B' : '#22D3EE';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '9px "JetBrains Mono", monospace';
          ctx.fillText(`S ${sec}s`, ep.x + rPx * 0.72, ep.y - rPx * 0.72);
        });
      }
      ctx.restore();
    }

    if (showVolcanoes) {
      volcanoes.forEach((v) => {
        const p = projectPoint(v.lon, v.lat, width, height);
        const isSelected = v.id === selectedVolcanoId;
        const size = isSelected ? 8.5 : 6.5;
        const color = EAV_BY_LEVEL[v.alertLevel].colorHex;

        ctx.beginPath();
        ctx.moveTo(p.x, p.y - size);
        ctx.lineTo(p.x - size * 0.85, p.y + size * 0.7);
        ctx.lineTo(p.x + size * 0.85, p.y + size * 0.7);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#FFFFFF' : '#07090E';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.stroke();

        if (zoom >= 1.25 || isSelected) {
          ctx.fillStyle = '#F8FAFC';
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillText(`${v.stationCode} (${EAV_BY_LEVEL[v.alertLevel].code})`, p.x + 9, p.y + 3);
        }
      });
    }

    if (showStations) {
      CHILE_C1_STATIONS.forEach((st) => {
        const p = projectPoint(st.lon, st.lat, width, height);
        const isActive = st.code === activeStationCode;
        const size = isActive ? 6.5 : 4.5;

        ctx.save();
        ctx.fillStyle = isActive ? '#22D3EE' : '#CBD5E1';
        ctx.strokeStyle = isActive ? '#FFFFFF' : '#0F172A';
        ctx.lineWidth = isActive ? 2 : 1;
        ctx.fillRect(p.x - size, p.y - size, size * 2, size * 2);
        ctx.strokeRect(p.x - size, p.y - size, size * 2, size * 2);
        if (isActive || zoom >= 1.4) {
          ctx.fillStyle = isActive ? '#67E8F9' : '#CBD5E1';
          ctx.font = isActive ? 'bold 10px "JetBrains Mono", monospace' : '9px "JetBrains Mono", monospace';
          ctx.fillText(st.code, p.x + size + 4, p.y + 3);
        }
        ctx.restore();
      });
    }

    if (userGps) {
      const gp = projectPoint(userGps.lon, userGps.lat, width, height);
      ctx.save();
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#06B6D4';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#E0F2FE';
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.fillText('Mi GPS', gp.x + 10, gp.y + 3);
      ctx.restore();
    }
  }, [
    mapMode,
    events,
    volcanoes,
    selectedEventId,
    selectedVolcanoId,
    activeStationCode,
    activeDisplayEvent,
    showHeatmap,
    showFaults,
    showVolcanoes,
    showStations,
    showPlume,
    showHazards,
    activePlume,
    userGps,
    zoom,
    pan,
    projectPoint,
    accentHex,
  ]);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;

      if (showVolcanoes) {
        for (const v of volcanoes) {
          const p = projectPoint(v.lon, v.lat, rect.width, rect.height);
          if (Math.hypot(p.x - cx, p.y - cy) < 12) {
            onSelectVolcano(v.id);
            return;
          }
        }
      }

      if (showStations && onSelectStation) {
        for (const st of CHILE_C1_STATIONS) {
          const p = projectPoint(st.lon, st.lat, rect.width, rect.height);
          if (Math.hypot(p.x - cx, p.y - cy) < 12) {
            onSelectStation(st.code);
            return;
          }
        }
      }

      let closest: SeismicEvent | null = null;
      let closestDist = 16;
      for (const ev of events) {
        const p = projectPoint(ev.lon, ev.lat, rect.width, rect.height);
        const dist = Math.hypot(p.x - cx, p.y - cy);
        if (dist < closestDist) {
          closestDist = dist;
          closest = ev;
        }
      }
      if (closest) {
        onSelectEvent(closest);
      }
    },
    [events, volcanoes, showVolcanoes, showStations, projectPoint, onSelectEvent, onSelectStation, onSelectVolcano],
  );

  const googleMapType = mapMode === 'vector' ? 'satellite' : mapMode;

  return (
    <div className="flex flex-col h-full bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden">
      {/* Header & Map Layer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-300/90">
        <div className="flex items-center gap-2 min-w-0">
          <Satellite className="w-4 h-4 text-cyan-700 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 tracking-tight truncate">{t.mapTitle}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Base Map Mode Switcher */}
          <div className="flex items-center bg-slate-200/80 border border-slate-300 rounded p-0.5 mr-1">
            {(
              [
                ['satellite', 'Satelital'],
                ['hybrid', 'Híbrido'],
                ['terrain', 'Relieve'],
                ['vector', 'Vector'],
              ] as Array<[MapVisualMode, string]>
            ).map(([mode, label]) => {
              const disabled = mode !== 'vector' && !MAPS_API_KEY;
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={disabled}
                  onClick={() => setMapMode(mode)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    mapMode === mode
                      ? 'bg-cyan-700 text-white font-semibold'
                      : 'text-slate-600 hover:text-slate-900 disabled:opacity-40'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showHeatmap
                ? 'bg-cyan-600/15 border-cyan-600/50 text-cyan-800'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            {t.heatmapLayer}
          </button>
          <button
            type="button"
            onClick={() => setShowFaults((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showFaults
                ? 'bg-amber-500/15 border-amber-600/50 text-amber-800'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            {t.faultsLayer}
          </button>
          <button
            type="button"
            onClick={() => setShowVolcanoes((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showVolcanoes
                ? 'bg-emerald-500/15 border-emerald-600/50 text-emerald-800'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            {t.volcanoLayer}
          </button>
          <button
            type="button"
            onClick={() => setShowStations((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showStations
                ? 'bg-sky-500/15 border-sky-600/50 text-sky-900'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Estaciones C1
          </button>
          <button
            type="button"
            onClick={() => setShowPlume((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showPlume
                ? 'bg-orange-500/15 border-orange-600/50 text-orange-800'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            Pluma Ceniza
          </button>
          <button
            type="button"
            onClick={() => setShowHazards((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showHazards
                ? 'bg-rose-500/15 border-rose-600/50 text-rose-800'
                : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            EEW y Lahares
          </button>
        </div>
      </div>

      {/* Interactive Map Stage */}
      <div ref={containerRef} className="relative flex-1 min-h-[450px] h-[520px] bg-[#1E2633] select-none">
        {mapMode !== 'vector' && MAPS_API_KEY ? (
          <APIProvider apiKey={MAPS_API_KEY} language={lang} region="CL">
            <GoogleMap
              defaultCenter={{ lat: -35.5, lng: -71.2 }}
              defaultZoom={5}
              mapId="DEMO_MAP_ID"
              mapTypeId={googleMapType}
              gestureHandling="greedy"
              disableDefaultUI={true}
              zoomControl={true}
              scaleControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
              style={{ width: '100%', height: '100%' }}
              onClick={() => setInfoTarget(null)}
            >
              <TectonicGoogleOverlays
                events={events}
                volcanoes={volcanoes}
                activeEvent={activeDisplayEvent}
                showHeatmap={showHeatmap}
                showFaults={showFaults}
                showPlume={showPlume}
                showHazards={showHazards}
                activePlume={activePlume}
                focusTarget={focusTarget}
              />

              {/* User Browser GPS Pin */}
              {userGps && (
                <AdvancedMarker
                  position={{ lat: userGps.lat, lng: userGps.lon }}
                  zIndex={120}
                  title="Mi Ubicación GPS"
                  onClick={() => setFocusTarget({ lat: userGps.lat, lng: userGps.lon, zoom: 8 })}
                >
                  <div className="flex flex-col items-center cursor-pointer">
                    <div className="w-5 h-5 rounded-full bg-cyan-500 border-2 border-white shadow-lg flex items-center justify-center">
                      <LocateFixed className="w-3 h-3 text-white" />
                    </div>
                    <span className="mt-0.5 px-1.5 py-0.5 rounded bg-cyan-950/90 border border-cyan-400 text-[10px] font-mono text-cyan-100 whitespace-nowrap">
                      Mi GPS
                    </span>
                  </div>
                </AdvancedMarker>
              )}

              {/* Seismic Epicenters */}
              {events.slice(0, 60).map((ev) => {
                const isSelected = ev.id === selectedEventId;
                const isLiveSurge = ev.id === liveSurgeEvent?.id;
                const fill = ev.depthKm < 45 ? '#EF4444' : ev.depthKm < 120 ? '#F59E0B' : '#06B6D4';
                const sizePx = Math.round(Math.max(10, (ev.magnitude - 1.8) * 5.5));
                return (
                  <AdvancedMarker
                    key={ev.id}
                    position={{ lat: ev.lat, lng: ev.lon }}
                    zIndex={isLiveSurge ? 100 : isSelected ? 60 : 10}
                    title={`M${ev.magnitude.toFixed(1)} · Lugar: ${ev.region} · ${ev.place}`}
                    onClick={() => {
                      onSelectEvent(ev);
                      setInfoTarget({ kind: 'event', event: ev });
                    }}
                  >
                    <div className="flex flex-col items-center cursor-pointer">
                      <div
                        style={{
                          width: sizePx,
                          height: sizePx,
                          backgroundColor: `${fill}99`,
                          border: isSelected || isLiveSurge ? '2.5px solid #FFFFFF' : `1.5px solid ${fill}`,
                          borderRadius: '9999px',
                          boxShadow: isLiveSurge ? '0 0 0 4px rgba(245, 158, 11, 0.45)' : undefined,
                        }}
                      />
                      {(isSelected || isLiveSurge) && (
                        <div className="mt-1 px-2 py-0.5 rounded bg-slate-900/90 border border-slate-600/80 text-left shadow-md max-w-[200px]">
                          <div className="text-[10px] font-mono font-bold text-amber-300 whitespace-nowrap">
                            M{ev.magnitude.toFixed(1)} · {ev.region}
                          </div>
                          <div className="text-[10px] text-slate-100 truncate">
                            {ev.place}
                          </div>
                        </div>
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* National C1 Seismic Stations (15 Real Stations Arica -> Punta Arenas) */}
              {showStations &&
                CHILE_C1_STATIONS.map((st) => {
                  const isActive = st.code === activeStationCode;
                  return (
                    <AdvancedMarker
                      key={st.code}
                      position={{ lat: st.lat, lng: st.lon }}
                      zIndex={isActive ? 95 : 25}
                      title={`${st.code} · ${st.city}, ${st.region} (${st.sensor})`}
                      onClick={() => {
                        onSelectStation?.(st.code);
                        setFocusTarget({ lat: st.lat, lng: st.lon, zoom: 7 });
                      }}
                    >
                      <div className="flex flex-col items-center cursor-pointer">
                        <div
                          className={`w-3 h-3 rounded-xs border shadow ${
                            isActive
                              ? 'bg-cyan-400 border-white ring-2 ring-cyan-400/60 scale-125'
                              : 'bg-slate-200 border-slate-900 opacity-90'
                          }`}
                        />
                        {isActive && (
                          <span className="mt-0.5 px-1.5 py-0.5 rounded bg-cyan-950/95 border border-cyan-400 text-[10px] font-mono font-semibold text-cyan-100 whitespace-nowrap">
                            {st.code} · {st.city}
                          </span>
                        )}
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {/* Active Chilean Volcanoes with Official EAV Scale */}
              {showVolcanoes &&
                volcanoes.map((v) => {
                  const eav = EAV_BY_LEVEL[v.alertLevel];
                  const isSelected = v.id === selectedVolcanoId;
                  return (
                    <AdvancedMarker
                      key={v.id}
                      position={{ lat: v.lat, lng: v.lon }}
                      title={`${v.name} — ${eav.code} (${eav.level})`}
                      onClick={() => {
                        onSelectVolcano(v.id);
                        setInfoTarget({ kind: 'volcano', volcano: v });
                        setFocusTarget({ lat: v.lat, lng: v.lon, zoom: 8 });
                      }}
                    >
                      <div className="flex flex-col items-center cursor-pointer">
                        <svg
                          width={isSelected ? 24 : 20}
                          height={isSelected ? 22 : 18}
                          viewBox="0 0 24 22"
                          className="drop-shadow"
                        >
                          <polygon
                            points="12,2 22,20 2,20"
                            fill={eav.colorHex}
                            stroke={isSelected ? '#FFFFFF' : '#07090E'}
                            strokeWidth={isSelected ? 2.5 : 1.5}
                          />
                        </svg>
                        <span className="mt-0.5 px-1 py-0.5 rounded bg-[#07090E]/85 text-[10px] font-mono text-slate-100 whitespace-nowrap">
                          {v.stationCode} · {eav.code}
                        </span>
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {infoTarget && infoTarget.kind === 'volcano' && (
                <InfoWindow
                  position={{ lat: infoTarget.volcano.lat, lng: infoTarget.volcano.lon }}
                  onCloseClick={() => setInfoTarget(null)}
                >
                  <div className="text-slate-900 p-1 max-w-[240px] space-y-1.5">
                    <div className="font-semibold text-xs">{infoTarget.volcano.name}</div>
                    <div className="text-[11px] text-slate-600">
                      {infoTarget.volcano.region} · {infoTarget.volcano.elevationM} m
                    </div>
                    <div className="text-[11px] font-mono">
                      Vigente: <strong>{infoTarget.volcano.alertLevel}</strong> (
                      {EAV_BY_LEVEL[infoTarget.volcano.alertLevel].title})
                    </div>
                    <div className="text-[11px] font-mono">
                      ML 7d: {infoTarget.volcano.prediction.eruptionProb7d}% · RSAM {infoTarget.volcano.telemetry.rsam}
                    </div>
                    <div className="grid grid-cols-3 gap-1 pt-1">
                      {EAV_LEVELS.map((def) => (
                        <button
                          key={def.level}
                          type="button"
                          onClick={async () => {
                            await onUpdateVolcanoEav(infoTarget.volcano.id, def.level);
                            setInfoTarget({
                              kind: 'volcano',
                              volcano: { ...infoTarget.volcano, alertLevel: def.level },
                            });
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-slate-300 hover:bg-slate-100 whitespace-nowrap"
                          style={{ color: def.colorHex }}
                        >
                          {def.code}
                        </button>
                      ))}
                    </div>
                  </div>
                </InfoWindow>
              )}

              {infoTarget && infoTarget.kind === 'event' && (
                <InfoWindow
                  position={{ lat: infoTarget.event.lat, lng: infoTarget.event.lon }}
                  onCloseClick={() => setInfoTarget(null)}
                >
                  <div className="text-slate-900 p-1 max-w-[250px] space-y-1">
                    <div className="font-mono font-bold text-xs text-slate-950">
                      Magnitud M {infoTarget.event.magnitude.toFixed(1)} {infoTarget.event.magType}
                    </div>
                    <div className="text-[11px] font-semibold text-cyan-800">
                      Lugar: {infoTarget.event.region}
                    </div>
                    <div className="text-[11px] text-slate-800">
                      Nombre: {infoTarget.event.place}
                    </div>
                    <div className="text-[11px] font-mono text-slate-600 pt-0.5">
                      Prof: {infoTarget.event.depthKm} km · {formatChileLocalTime(infoTarget.event.time)}
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>

            {/* Quick Reset Chile View Button */}
            <button
              type="button"
              onClick={() => setFocusTarget({ lat: -35.5, lng: -71.2, zoom: 5 })}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#EAEEF4]/95 border border-slate-300 text-slate-800 hover:text-slate-950 rounded shadow-sm"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Vista Chile
            </button>
          </APIProvider>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              onMouseDown={(e) => {
                setIsDragging(true);
                dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
              }}
              onMouseMove={(e) => {
                const canvas = canvasRef.current;
                if (canvas) {
                  const rect = canvas.getBoundingClientRect();
                  const { lon, lat } = unprojectPoint(
                    e.clientX - rect.left,
                    e.clientY - rect.top,
                    rect.width,
                    rect.height,
                  );
                  setHoverCoords({ lat, lon, riskIndex: computeRiskAt(lat, lon) });
                }
                if (isDragging && dragStartRef.current) {
                  setPan({
                    x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
                    y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
                  });
                }
              }}
              onMouseUp={() => {
                setIsDragging(false);
                dragStartRef.current = null;
              }}
              onMouseLeave={() => {
                setIsDragging(false);
                dragStartRef.current = null;
              }}
              className="w-full h-full cursor-crosshair block"
            />

            <div className="absolute top-3 right-3 flex flex-col gap-1 bg-[#EAEEF4]/95 border border-slate-300 rounded p-1 shadow-sm">
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(4.5, Number((z * 1.25).toFixed(2))))}
                className="p-1.5 text-slate-700 hover:text-slate-950 hover:bg-slate-200 rounded transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(0.8, Number((z / 1.25).toFixed(2))))}
                className="p-1.5 text-slate-700 hover:text-slate-950 hover:bg-slate-200 rounded transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Reset view"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="p-1.5 text-slate-700 hover:text-slate-950 hover:bg-slate-200 rounded transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {hoverCoords && (
              <div className="absolute top-3 left-3 bg-[#EAEEF4]/95 border border-slate-300 rounded px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-800 pointer-events-none shadow-sm">
                <span>{hoverCoords.lat.toFixed(2)}°</span>
                <span className="mx-2 text-slate-400">·</span>
                <span>{hoverCoords.lon.toFixed(2)}°</span>
                <span className="mx-2 text-slate-400">·</span>
                <span className="text-amber-700 font-semibold">Riesgo {hoverCoords.riskIndex}/100</span>
              </div>
            )}
          </>
        )}

        {/* Active / Live Surge Earthquake Callout (Location, Name & Magnitude) */}
        {activeDisplayEvent && (
          <div
            className={`absolute bottom-3 left-3 max-w-[330px] rounded px-3 py-2 text-[11px] shadow-md pointer-events-none border ${
              liveSurgeEvent?.id === activeDisplayEvent.id
                ? 'bg-amber-950/92 border-amber-400 text-amber-50'
                : 'bg-[#EAEEF4]/95 border-slate-300 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className={`text-[10px] font-mono font-bold uppercase tracking-wide ${
                  liveSurgeEvent?.id === activeDisplayEvent.id ? 'text-amber-300' : 'text-cyan-700'
                }`}
              >
                {liveSurgeEvent?.id === activeDisplayEvent.id ? 'Sismo en vivo' : 'Sismo focalizado'}
              </span>
              <span className="font-mono font-bold tabular-nums text-xs">
                M {activeDisplayEvent.magnitude.toFixed(1)} {activeDisplayEvent.magType}
              </span>
            </div>
            <div className="font-semibold text-xs mt-0.5 truncate">
              Lugar: {activeDisplayEvent.region}
            </div>
            <div
              className={`text-[11px] truncate ${
                liveSurgeEvent?.id === activeDisplayEvent.id ? 'text-amber-100' : 'text-slate-700'
              }`}
            >
              Nombre: {activeDisplayEvent.place}
            </div>
            <div
              className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                liveSurgeEvent?.id === activeDisplayEvent.id ? 'text-amber-200/80' : 'text-slate-600'
              }`}
            >
              Prof. {activeDisplayEvent.depthKm} km · {activeDisplayEvent.lat.toFixed(2)}°,{' '}
              {activeDisplayEvent.lon.toFixed(2)}°
            </div>
            {userGps && (
              <div
                className={`text-[10px] font-mono tabular-nums mt-1 font-semibold ${
                  liveSurgeEvent?.id === activeDisplayEvent.id ? 'text-cyan-300' : 'text-cyan-800'
                }`}
              >
                {(() => {
                  const dKm = haversineKm(userGps.lat, userGps.lon, activeDisplayEvent.lat, activeDisplayEvent.lon);
                  const hypo = Math.sqrt(dKm ** 2 + Math.max(0, activeDisplayEvent.depthKm) ** 2);
                  const eewSec = hypo / 8.3;
                  return `A ${dKm.toFixed(0)} km de tu GPS · S−P = ${eewSec.toFixed(1)}s`;
                })()}
              </div>
            )}
          </div>
        )}

        {/* EAV & Depth Legend */}
        <div className="absolute bottom-3 right-3 bg-[#EAEEF4]/95 border border-slate-300 rounded px-3 py-2 text-[11px] text-slate-800 space-y-1 pointer-events-none shadow-sm">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" /> &lt;45km
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" /> 45-120km
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-600 inline-block" /> &gt;120km
            </span>
          </div>
          <div className="text-[10px] text-slate-700 font-mono">
            ▲ EAV (0–5): <span className="text-emerald-700 font-semibold">0 Base</span> ·{' '}
            <span className="text-sky-700 font-semibold">1 Menor</span> ·{' '}
            <span className="text-amber-700 font-semibold">2 Mayor</span> ·{' '}
            <span className="text-orange-700 font-semibold">3–5 Erupción</span>
          </div>
        </div>
      </div>
    </div>
  );
};
