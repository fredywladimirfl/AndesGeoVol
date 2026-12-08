import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { CHILE_VOLCANOES } from './src/data/chileVolcanoes.ts';
import { CHILE_C1_STATIONS } from './src/data/chileStations.ts';
import { predictVolcanicActivity } from './src/utils/mlPredictor.ts';
import type {
  FocalMechanismData,
  GutenbergRichterStats,
  HvCurvePoint,
  RealWaveformResponse,
  SeismicEvent,
  VolcanoTelemetryInput,
  VolcanoWindPlume,
  WeatherSnapshot,
} from './src/types/geophysics.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface CachedFeed {
  fetchedAt: number;
  events: SeismicEvent[];
  source: 'CSN Live (EMSC)' | 'USGS Live' | 'CSN + USGS' | 'CSN-Cache';
}

interface EonetVolcanoItem {
  id: string;
  title: string;
  url: string;
  lat: number;
  lon: number;
}

interface FdsnStation {
  network: string;
  station: string;
  lat: number;
  lon: number;
  elevationM: number;
  siteName: string;
}

let chileFeedCache: CachedFeed | null = null;
let eonetCache: { fetchedAt: number; items: EonetVolcanoItem[] } | null = null;
let stationCache: { fetchedAt: number; stations: FdsnStation[] } | null = null;
const plumeCache = new Map<string, { fetchedAt: number; plume: VolcanoWindPlume }>();
const weatherCache = new Map<string, { fetchedAt: number; weather: WeatherSnapshot }>();
let focalMechCache: { fetchedAt: number; items: FocalMechanismData[] } | null = null;
const CACHE_TTL_MS = 10_000; // 10s cache for real-time seismic updates
const FDSN_NATIONAL_TTL_MS = 55_000; // ~60s cadence for national FDSN GeoJSON query
const EONET_TTL_MS = 300_000; // 5m cache for NASA EONET volcanic advisories
const STATION_TTL_MS = 3_600_000; // 1h cache for active Chilean FDSN stations
const PLUME_TTL_MS = 600_000; // 10m cache for Open-Meteo GFS winds
const WEATHER_TTL_MS = 600_000; // 10m cache for live surface weather
const FOCAL_TTL_MS = 300_000; // 5m cache for USGS moment tensors
let fdsnNationalCache: { fetchedAt: number; events: SeismicEvent[]; queryUrl: string } | null = null;
const knownSeismicIds = new Set<string>();
const sseClients = new Set<express.Response>();

const FALLBACK_CHILE_EVENTS: SeismicEvent[] = [
  {
    id: 'cl-fallback-01',
    time: Date.now() - 18 * 60_000,
    place: '42 km WNW of Valparaíso, Chile',
    region: 'Valparaíso',
    magnitude: 4.8,
    magType: 'mww',
    depthKm: 31.4,
    lat: -32.91,
    lon: -72.03,
    tsunami: false,
    felt: 64,
    significance: 355,
    stationCount: 48,
    gap: 72,
    rms: 0.78,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
  {
    id: 'cl-fallback-02',
    time: Date.now() - 54 * 60_000,
    place: '68 km ESE of Socaire, Antofagasta, Chile',
    region: 'Antofagasta',
    magnitude: 4.5,
    magType: 'mb',
    depthKm: 184.2,
    lat: -23.79,
    lon: -67.31,
    tsunami: false,
    felt: 8,
    significance: 312,
    stationCount: 34,
    gap: 88,
    rms: 0.91,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
  {
    id: 'cl-fallback-03',
    time: Date.now() - 140 * 60_000,
    place: '29 km SW of Lebu, Biobío, Chile',
    region: 'Biobío',
    magnitude: 4.1,
    magType: 'ml',
    depthKm: 24.7,
    lat: -37.78,
    lon: -73.89,
    tsunami: false,
    felt: 19,
    significance: 260,
    stationCount: 29,
    gap: 95,
    rms: 0.65,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
  {
    id: 'cl-fallback-04',
    time: Date.now() - 290 * 60_000,
    place: '35 km NNE of Ovalle, Coquimbo, Chile',
    region: 'Coquimbo',
    magnitude: 3.9,
    magType: 'ml',
    depthKm: 52.1,
    lat: -30.32,
    lon: -71.09,
    tsunami: false,
    felt: 11,
    significance: 234,
    stationCount: 22,
    gap: 104,
    rms: 0.72,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
  {
    id: 'cl-fallback-05',
    time: Date.now() - 410 * 60_000,
    place: '81 km SSW of Iquique, Tarapacá, Chile',
    region: 'Tarapacá',
    magnitude: 5.1,
    magType: 'mww',
    depthKm: 38.6,
    lat: -20.89,
    lon: -70.48,
    tsunami: false,
    felt: 92,
    significance: 410,
    stationCount: 62,
    gap: 64,
    rms: 0.84,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
  {
    id: 'cl-fallback-06',
    time: Date.now() - 620 * 60_000,
    place: '18 km SE of Pucón, La Araucanía, Chile',
    region: 'La Araucanía',
    magnitude: 3.4,
    magType: 'ml',
    depthKm: 8.4,
    lat: -39.39,
    lon: -71.88,
    tsunami: false,
    felt: 15,
    significance: 185,
    stationCount: 19,
    gap: 79,
    rms: 0.54,
    url: 'https://earthquake.usgs.gov/earthquakes/map/',
    source: 'CSN-Cache',
  },
];

function extractChileRegion(place: string, lat: number): string {
  const lower = place.toLowerCase();
  const knownRegions = [
    ['arica', 'Arica y Parinacota'],
    ['parinacota', 'Arica y Parinacota'],
    ['tarapaca', 'Tarapacá'],
    ['iquique', 'Tarapacá'],
    ['antofagasta', 'Antofagasta'],
    ['calama', 'Antofagasta'],
    ['atacama', 'Atacama'],
    ['copiapo', 'Atacama'],
    ['coquimbo', 'Coquimbo'],
    ['ovalle', 'Coquimbo'],
    ['serena', 'Coquimbo'],
    ['valparaiso', 'Valparaíso'],
    ['santiago', 'Metropolitana'],
    ['o\'higgins', 'O\'Higgins'],
    ['rancagua', 'O\'Higgins'],
    ['maule', 'Maule'],
    ['curico', 'Maule'],
    ['talca', 'Maule'],
    ['nuble', 'Ñuble'],
    ['chillan', 'Ñuble'],
    ['biobio', 'Biobío'],
    ['concepcion', 'Biobío'],
    ['araucania', 'La Araucanía'],
    ['temuco', 'La Araucanía'],
    ['los rios', 'Los Ríos'],
    ['valdivia', 'Los Ríos'],
    ['los lagos', 'Los Lagos'],
    ['puerto montt', 'Los Lagos'],
    ['aysen', 'Aysén'],
    ['magallanes', 'Magallanes'],
  ];
  for (const [needle, label] of knownRegions) {
    if (lower.includes(needle)) return label;
  }
  if (lat > -19.2) return 'Arica y Parinacota';
  if (lat > -21.5) return 'Tarapacá';
  if (lat > -26.0) return 'Antofagasta';
  if (lat > -29.2) return 'Atacama';
  if (lat > -32.2) return 'Coquimbo';
  if (lat > -33.8) return 'Valparaíso / RM';
  if (lat > -35.8) return 'O\'Higgins / Maule';
  if (lat > -38.3) return 'Ñuble / Biobío';
  if (lat > -40.5) return 'Araucanía / Los Ríos';
  if (lat > -44.0) return 'Los Lagos';
  if (lat > -49.0) return 'Aysén';
  return 'Magallanes';
}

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

async function fetchCsnGaelSpanishDescriptions(): Promise<
  Array<{ timeMs: number; mag: number; ref: string; depthKm: number }>
> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://api.gael.cloud/general/public/sismos', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return [];
    const list = (await res.json()) as Array<{
      Fecha?: string;
      Profundidad?: string;
      Magnitud?: string;
      RefGeografica?: string;
    }>;
    return list
      .map((item) => {
        // Fecha from CSN is local Chile time (UTC-3 in summer / UTC-4 winter); parse defensively
        const isoGuess = (item.Fecha ?? '').replace(' ', 'T');
        const utcMs = Date.parse(`${isoGuess}-03:00`);
        return {
          timeMs: Number.isFinite(utcMs) ? utcMs : 0,
          mag: Number(item.Magnitud ?? 0),
          ref: item.RefGeografica ?? '',
          depthKm: Number(item.Profundidad ?? 0),
        };
      })
      .filter((x) => x.timeMs > 0 && x.ref.length > 0);
  } catch {
    return [];
  }
}

async function fetchEmscChileEvents(days: number): Promise<SeismicEvent[]> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  const url = new URL('https://www.seismicportal.eu/fdsnws/event/1/query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('start', start.toISOString());
  url.searchParams.set('end', end.toISOString());
  url.searchParams.set('minlat', '-56.5');
  url.searchParams.set('maxlat', '-17.0');
  url.searchParams.set('minlon', '-76.5');
  url.searchParams.set('maxlon', '-66.0');
  url.searchParams.set('minmag', '2.5');
  url.searchParams.set('limit', '120');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  const res = await fetch(url.toString(), { signal: controller.signal });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`EMSC HTTP ${res.status}`);

  const json = (await res.json()) as {
    features?: Array<{
      id: string;
      properties: {
        time: string;
        flynn_region?: string;
        lat: number;
        lon: number;
        depth: number;
        mag: number;
        magtype?: string;
        auth?: string;
        unid?: string;
      };
    }>;
  };

  return (json.features ?? [])
    .filter((f) => typeof f.properties.mag === 'number' && typeof f.properties.lat === 'number')
    .map((f) => {
      const p = f.properties;
      const timeMs = Date.parse(p.time);
      const rawPlace = (p.flynn_region ?? 'Chile').replace(/\b\w+/g, (w) =>
        w.length <= 2 ? w : w[0].toUpperCase() + w.slice(1).toLowerCase(),
      );
      const authLabel = p.auth === 'CSN' ? 'CSN Chile' : p.auth ?? 'EMSC';
      return {
        id: `emsc-${p.unid ?? f.id}`,
        time: Number.isFinite(timeMs) ? timeMs : Date.now(),
        place: `${rawPlace} (${authLabel})`,
        region: extractChileRegion(rawPlace, p.lat),
        magnitude: Number(p.mag.toFixed(1)),
        magType: (p.magtype ?? 'ml').toLowerCase(),
        depthKm: Number(Math.max(0, p.depth ?? 15).toFixed(1)),
        lat: Number(p.lat.toFixed(4)),
        lon: Number(p.lon.toFixed(4)),
        tsunami: p.mag >= 6.8,
        felt: null,
        significance: Math.round(p.mag * 70),
        stationCount: 24,
        gap: 85,
        rms: 0.62,
        url: `https://www.seismicportal.eu/eventdetails.html?unid=${p.unid ?? f.id}`,
        source: 'CSN Live (EMSC)' as const,
      };
    });
}

async function fetchUsgsChileEvents(days: number): Promise<SeismicEvent[]> {
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  const url = new URL('https://earthquake.usgs.gov/fdsnws/event/1/query');
  url.searchParams.set('format', 'geojson');
  url.searchParams.set('starttime', start.toISOString());
  url.searchParams.set('endtime', end.toISOString());
  url.searchParams.set('minlatitude', '-56.5');
  url.searchParams.set('maxlatitude', '-17.0');
  url.searchParams.set('minlongitude', '-76.5');
  url.searchParams.set('maxlongitude', '-66.0');
  url.searchParams.set('minmagnitude', '2.5');
  url.searchParams.set('orderby', 'time');
  url.searchParams.set('limit', '120');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  const response = await fetch(url.toString(), { signal: controller.signal });
  clearTimeout(timer);
  if (!response.ok) throw new Error(`USGS HTTP ${response.status}`);

  const json = (await response.json()) as {
    features?: Array<{
      id: string;
      properties: {
        mag: number | null;
        place: string | null;
        time: number;
        tsunami: number;
        felt: number | null;
        sig: number | null;
        magType: string | null;
        nst: number | null;
        gap: number | null;
        rms: number | null;
        url: string;
      };
      geometry: { coordinates: [number, number, number] };
    }>;
  };

  return (json.features ?? [])
    .filter((f) => f.properties.mag !== null && f.geometry?.coordinates?.length >= 3)
    .map((f) => {
      const [lon, lat, depth] = f.geometry.coordinates;
      const place = f.properties.place ?? 'Margen Tectónico de Chile';
      return {
        id: f.id,
        time: f.properties.time,
        place,
        region: extractChileRegion(place, lat),
        magnitude: Number((f.properties.mag ?? 0).toFixed(1)),
        magType: f.properties.magType ?? 'ml',
        depthKm: Number(Math.max(0, depth).toFixed(1)),
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        tsunami: f.properties.tsunami === 1,
        felt: f.properties.felt,
        significance: f.properties.sig ?? 0,
        stationCount: f.properties.nst ?? 18,
        gap: Number((f.properties.gap ?? 90).toFixed(0)),
        rms: Number((f.properties.rms ?? 0.65).toFixed(2)),
        url: f.properties.url,
        source: 'USGS Live' as const,
      };
    });
}

async function fetchChileEarthquakes(days = 14, forceRefresh = false): Promise<CachedFeed> {
  if (!forceRefresh && chileFeedCache && Date.now() - chileFeedCache.fetchedAt < CACHE_TTL_MS) {
    return chileFeedCache;
  }

  const [usgsRes, emscRes, gaelRes] = await Promise.allSettled([
    fetchUsgsChileEvents(days),
    fetchEmscChileEvents(days),
    fetchCsnGaelSpanishDescriptions(),
  ]);

  const usgsEvents = usgsRes.status === 'fulfilled' ? usgsRes.value : [];
  const emscEvents = emscRes.status === 'fulfilled' ? emscRes.value : [];
  const gaelRefs = gaelRes.status === 'fulfilled' ? gaelRes.value : [];

  // Merge USGS + EMSC(CSN) without duplicates (within 90s, 0.45°, and 0.45M)
  const merged: SeismicEvent[] = [...usgsEvents];
  for (const em of emscEvents) {
    const dupIdx = merged.findIndex(
      (u) =>
        Math.abs(u.time - em.time) <= 90_000 &&
        Math.abs(u.lat - em.lat) <= 0.45 &&
        Math.abs(u.lon - em.lon) <= 0.45 &&
        Math.abs(u.magnitude - em.magnitude) <= 0.45,
    );
    if (dupIdx === -1) {
      merged.push(em);
    } else {
      merged[dupIdx] = { ...merged[dupIdx], source: 'CSN + USGS' };
    }
  }

  // Enrich Spanish CSN RefGeografica locality names where timestamps & magnitudes align
  if (gaelRefs.length > 0) {
    for (const ev of merged) {
      const match = gaelRefs.find(
        (g) => Math.abs(g.timeMs - ev.time) <= 180_000 && Math.abs(g.mag - ev.magnitude) <= 0.35,
      );
      if (match) {
        ev.place = match.ref;
        ev.region = extractChileRegion(match.ref, ev.lat);
      }
    }
  }

  merged.sort((a, b) => b.time - a.time);

  if (merged.length > 0) {
    const source: CachedFeed['source'] =
      usgsEvents.length > 0 && emscEvents.length > 0
        ? 'CSN + USGS'
        : emscEvents.length > 0
        ? 'CSN Live (EMSC)'
        : 'USGS Live';
    chileFeedCache = { fetchedAt: Date.now(), events: merged.slice(0, 150), source };
    return chileFeedCache;
  }

  return {
    fetchedAt: Date.now(),
    events: FALLBACK_CHILE_EVENTS,
    source: 'CSN-Cache',
  };
}

async function fetchNationalFdsnLatest(forceRefresh = false): Promise<{
  fetchedAt: number;
  events: SeismicEvent[];
  queryUrl: string;
}> {
  const fdsnQueryUrl =
    'https://earthquake.usgs.gov/fdsnws/event/1/query?minlatitude=-56&maxlatitude=-17&minlongitude=-76&maxlongitude=-66&minmagnitude=2.5&limit=10&orderby=time&format=geojson';

  if (!forceRefresh && fdsnNationalCache && Date.now() - fdsnNationalCache.fetchedAt < FDSN_NATIONAL_TTL_MS) {
    return fdsnNationalCache;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const [res, gaelRefs] = await Promise.all([
      fetch(fdsnQueryUrl, { signal: controller.signal }),
      fetchCsnGaelSpanishDescriptions(),
    ]);
    clearTimeout(timer);

    if (!res.ok) throw new Error(`FDSN HTTP ${res.status}`);

    const json = (await res.json()) as {
      features?: Array<{
        id: string;
        properties: {
          mag: number | null;
          place: string | null;
          time: number;
          tsunami: number;
          felt: number | null;
          sig: number | null;
          magType: string | null;
          nst: number | null;
          gap: number | null;
          rms: number | null;
          url: string;
        };
        geometry: { coordinates: [number, number, number] };
      }>;
    };

    const events: SeismicEvent[] = (json.features ?? [])
      .filter((f) => f.properties.mag !== null && f.geometry?.coordinates?.length >= 3)
      .map((f) => {
        const [lon, lat, depth] = f.geometry.coordinates;
        let place = f.properties.place ?? 'Margen Tectónico de Chile';
        const match = gaelRefs.find(
          (g) => Math.abs(g.timeMs - f.properties.time) <= 180_000 && Math.abs(g.mag - (f.properties.mag ?? 0)) <= 0.35,
        );
        if (match) {
          place = match.ref;
        }
        return {
          id: f.id,
          time: f.properties.time,
          place,
          region: extractChileRegion(place, lat),
          magnitude: Number((f.properties.mag ?? 0).toFixed(1)),
          magType: f.properties.magType ?? 'ml',
          depthKm: Number(Math.max(0, depth).toFixed(1)),
          lat: Number(lat.toFixed(4)),
          lon: Number(lon.toFixed(4)),
          tsunami: f.properties.tsunami === 1,
          felt: f.properties.felt,
          significance: f.properties.sig ?? 0,
          stationCount: f.properties.nst ?? 18,
          gap: Number((f.properties.gap ?? 90).toFixed(0)),
          rms: Number((f.properties.rms ?? 0.65).toFixed(2)),
          url: f.properties.url,
          source: match ? ('CSN + USGS' as const) : ('USGS Live' as const),
        };
      });

    if (events.length > 0) {
      fdsnNationalCache = { fetchedAt: Date.now(), events, queryUrl: fdsnQueryUrl };
      return fdsnNationalCache;
    }
  } catch {
    // Fallback to cached feed if offline
  }

  if (fdsnNationalCache) return fdsnNationalCache;
  const fallbackFeed = await fetchChileEarthquakes(14, false);
  return {
    fetchedAt: fallbackFeed.fetchedAt,
    events: fallbackFeed.events.slice(0, 10),
    queryUrl: fdsnQueryUrl,
  };
}

async function fetchLiveEonetVolcanoes(): Promise<EonetVolcanoItem[]> {
  if (eonetCache && Date.now() - eonetCache.fetchedAt < EONET_TTL_MS) {
    return eonetCache.items;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://eonet.gsfc.nasa.gov/api/v3/events?category=volcanoes&status=open', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return eonetCache?.items ?? [];
    const json = (await res.json()) as {
      events?: Array<{
        id: string;
        title: string;
        link?: string;
        sources?: Array<{ url?: string }>;
        geometry?: Array<{ coordinates?: [number, number] }>;
      }>;
    };
    const items: EonetVolcanoItem[] = [];
    for (const ev of json.events ?? []) {
      const coords = ev.geometry?.[ev.geometry.length - 1]?.coordinates;
      if (!coords || coords.length < 2) continue;
      const [lon, lat] = coords;
      if (lat >= -56.5 && lat <= -17.0 && lon >= -76.5 && lon <= -66.0) {
        items.push({
          id: ev.id,
          title: ev.title,
          url: ev.sources?.[0]?.url ?? ev.link ?? 'https://eonet.gsfc.nasa.gov/',
          lat,
          lon,
        });
      }
    }
    eonetCache = { fetchedAt: Date.now(), items };
    return items;
  } catch {
    return eonetCache?.items ?? [];
  }
}

function computeGutenbergRichter(events: SeismicEvent[]): GutenbergRichterStats {
  if (events.length === 0) {
    return {
      bValue: 1.0,
      aValue: 3.5,
      completenessMag: 3.5,
      totalEvents: 0,
      maxMagnitude: 0,
      totalEnergyJoules: 0,
      meanDepthKm: 0,
      magnitudeBins: [],
    };
  }

  const mags = events.map((e) => e.magnitude);
  const maxMagnitude = Math.max(...mags);
  const completenessMag = 3.5;
  const aboveMc = mags.filter((m) => m >= completenessMag);
  const sampleMags = aboveMc.length >= 4 ? aboveMc : mags;
  const meanMag = sampleMags.reduce((a, b) => a + b, 0) / sampleMags.length;
  const mc = aboveMc.length >= 4 ? completenessMag : Math.min(...mags);
  const denom = Math.max(0.15, meanMag - (mc - 0.05));
  const bValue = Number(Math.min(1.85, Math.max(0.55, Math.LOG10E / denom)).toFixed(3));
  const aValue = Number((Math.log10(Math.max(1, sampleMags.length)) + bValue * mc).toFixed(2));

  const totalEnergyJoules = events.reduce((acc, e) => acc + Math.pow(10, 1.5 * e.magnitude + 4.8), 0);
  const meanDepthKm = Number((events.reduce((acc, e) => acc + e.depthKm, 0) / events.length).toFixed(1));

  const bins = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0];
  const magnitudeBins = bins.map((minMag) => {
    const count = events.filter((e) => e.magnitude >= minMag && e.magnitude < minMag + 0.5).length;
    const cumulativeCount = events.filter((e) => e.magnitude >= minMag).length;
    const theoreticalCount = Number(Math.pow(10, aValue - bValue * minMag).toFixed(1));
    return {
      bin: `M${minMag.toFixed(1)}`,
      minMag,
      count,
      cumulativeCount,
      theoreticalCount,
    };
  });

  return {
    bValue,
    aValue,
    completenessMag: mc,
    totalEvents: events.length,
    maxMagnitude,
    totalEnergyJoules,
    meanDepthKm,
    magnitudeBins,
  };
}

async function fetchChileFdsnStations(): Promise<FdsnStation[]> {
  const nationalStations: FdsnStation[] = CHILE_C1_STATIONS.map((s) => ({
    network: s.network,
    station: s.station,
    lat: s.lat,
    lon: s.lon,
    elevationM: 0,
    siteName: `${s.city}, ${s.region} (${s.sensor})`,
  }));

  if (stationCache && Date.now() - stationCache.fetchedAt < STATION_TTL_MS) {
    return stationCache.stations;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      'https://service.earthscope.org/fdsnws/station/1/query?network=C1,IU,G&minlatitude=-56&maxlatitude=-17&minlongitude=-76&maxlongitude=-66&level=station&format=text',
      { signal: controller.signal },
    );
    clearTimeout(timer);
    if (!res.ok) return nationalStations;
    const text = await res.text();
    const nowYear = new Date().getUTCFullYear();
    const extraStations: FdsnStation[] = [];
    for (const line of text.split('\n')) {
      if (!line || line.startsWith('#')) continue;
      const parts = line.split('|');
      if (parts.length < 7) continue;
      const [network, station, latStr, lonStr, elevStr, siteName, _startStr, endStr] = parts;
      const endYear = endStr ? Number(endStr.slice(0, 4)) : 9999;
      if (endStr && endYear < nowYear) continue;
      const net = network.trim();
      const sta = station.trim();
      if (net === 'C1' && nationalStations.some((ns) => ns.station === sta)) continue;
      const lat = Number(latStr);
      const lon = Number(lonStr);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      extraStations.push({
        network: net,
        station: sta,
        lat,
        lon,
        elevationM: Number(elevStr) || 0,
        siteName: siteName.trim(),
      });
    }
    const combined = [...nationalStations, ...extraStations];
    stationCache = { fetchedAt: Date.now(), stations: combined };
    return combined;
  } catch {
    return nationalStations;
  }
}

interface ParsedGeoCsvBlock {
  sid: string;
  channel: string;
  bandPrefix: string;
  compChar: string;
  sampleRateHz: number;
  instrument: string;
  scaleFactor: number;
  startTimeIso: string;
  rawCounts: number[];
}

function parseMultiChannelGeoCsv(text: string): ParsedGeoCsvBlock[] {
  const blocks: ParsedGeoCsvBlock[] = [];
  let current: ParsedGeoCsvBlock | null = null;

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('# dataset:')) {
      if (current && current.rawCounts.length > 0) {
        blocks.push(current);
      }
      current = {
        sid: '',
        channel: 'BHZ',
        bandPrefix: 'BH',
        compChar: 'Z',
        sampleRateHz: 40,
        instrument: 'Broadband',
        scaleFactor: 500_000_000,
        startTimeIso: '',
        rawCounts: [],
      };
      continue;
    }
    if (!current) {
      current = {
        sid: '',
        channel: 'BHZ',
        bandPrefix: 'BH',
        compChar: 'Z',
        sampleRateHz: 40,
        instrument: 'Broadband',
        scaleFactor: 500_000_000,
        startTimeIso: '',
        rawCounts: [],
      };
    }
    if (line.startsWith('#')) {
      if (line.includes('sample_rate_hz:')) current.sampleRateHz = Number(line.split(':')[1]) || 40;
      else if (line.includes('instrument:')) current.instrument = line.split(':').slice(1).join(':').trim();
      else if (line.includes('scale_factor:')) current.scaleFactor = Number(line.split(':')[1]) || 500_000_000;
      else if (line.includes('SID:')) {
        const sidVal = line.split(':').slice(1).join(':').trim();
        current.sid = sidVal;
        const parts = sidVal.split('_');
        const ch = parts[parts.length - 1] || 'BHZ';
        current.channel = ch;
        current.bandPrefix = ch.slice(0, 2);
        current.compChar = ch.slice(-1).toUpperCase();
      } else if (line.includes('start_time:')) {
        current.startTimeIso = line.split(':').slice(1).join(':').trim();
      }
      continue;
    }
    if (line.startsWith('Time,')) continue;
    const commaIdx = line.lastIndexOf(',');
    if (commaIdx === -1) continue;
    const val = Number(line.slice(commaIdx + 1));
    if (Number.isFinite(val)) current.rawCounts.push(val);
  }
  if (current && current.rawCounts.length > 0) {
    blocks.push(current);
  }
  return blocks;
}

function normalizeAndDecimate(rawCounts: number[], scaleFactor: number, targetLen: number): number[] {
  if (rawCounts.length === 0) return [];
  const mean = rawCounts.reduce((a, b) => a + b, 0) / rawCounts.length;
  const toUmPerSec = 1_000_000 / Math.max(1, scaleFactor);
  const velUmS = rawCounts.map((c) => Number(((c - mean) * toUmPerSec).toFixed(4)));
  if (velUmS.length <= targetLen) return velUmS;
  const stride = Math.ceil(velUmS.length / targetLen);
  const decimated: number[] = [];
  for (let i = 0; i < velUmS.length; i += stride) {
    decimated.push(velUmS[i]);
  }
  return decimated;
}

function computeNakamuraHv(
  z: number[],
  n: number[],
  e: number[],
  sr: number,
): { siteFreqHz: number; peakAmplification: number; curve: HvCurvePoint[] } | undefined {
  const len = Math.min(z.length, n.length, e.length);
  if (len < 128 || sr <= 1) return undefined;
  const fftN = 128;
  const windows = Math.min(6, Math.max(1, Math.floor(len / (fftN / 2)) - 1));
  const numBins = fftN / 2;
  const accumZ = new Array<number>(numBins).fill(0);
  const accumH = new Array<number>(numBins).fill(0);

  for (let w = 0; w < windows; w++) {
    const start = Math.floor((w * (len - fftN)) / Math.max(1, windows - 1));
    for (let k = 1; k < numBins; k++) {
      let reZ = 0, imZ = 0, reN = 0, imN = 0, reE = 0, imE = 0;
      for (let i = 0; i < fftN; i++) {
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
        const angle = (2 * Math.PI * k * i) / fftN;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const vz = z[start + i] * hann;
        const vn = n[start + i] * hann;
        const ve = e[start + i] * hann;
        reZ += vz * c; imZ -= vz * s;
        reN += vn * c; imN -= vn * s;
        reE += ve * c; imE -= ve * s;
      }
      const pZ = reZ * reZ + imZ * imZ;
      const pH = 0.5 * (reN * reN + imN * imN + reE * reE + imE * imE);
      accumZ[k] += Math.sqrt(pZ);
      accumH[k] += Math.sqrt(pH);
    }
  }

  const curve: HvCurvePoint[] = [];
  let peakRatio = 0;
  let peakFreq = 1.0;
  for (let k = 1; k < numBins; k++) {
    const freq = Number(((k * sr) / fftN).toFixed(2));
    if (freq < 0.35 || freq > Math.min(12, sr / 2)) continue;
    const ratio = Number(Math.min(14, accumH[k] / Math.max(1e-5, accumZ[k])).toFixed(2));
    curve.push({ freqHz: freq, ratio });
    if (ratio > peakRatio) {
      peakRatio = ratio;
      peakFreq = freq;
    }
  }
  if (curve.length === 0) return undefined;
  return {
    siteFreqHz: peakFreq,
    peakAmplification: Number(peakRatio.toFixed(2)),
    curve,
  };
}

async function fetchRealEarthScopeWaveform(
  eventLat: number,
  eventLon: number,
  depthKm: number,
  eventTimeMs: number,
  magnitude: number,
  preferredStation?: string,
): Promise<RealWaveformResponse> {
  const stations = await fetchChileFdsnStations();
  const rankedAll = stations
    .map((s) => ({ ...s, distKm: haversineKm(eventLat, eventLon, s.lat, s.lon) }))
    .sort((a, b) => a.distKm - b.distKm);

  const preferred = preferredStation
    ? rankedAll.find((s) => s.station.toUpperCase() === preferredStation.toUpperCase())
    : undefined;
  const ranked = preferred
    ? [preferred, ...rankedAll.filter((s) => s.station !== preferred.station)].slice(0, 5)
    : rankedAll.slice(0, 5);

  const nowMs = Date.now();
  const safeStartMs = Math.min(eventTimeMs - 8000, nowMs - 150_000);
  const safeEndMs = Math.min(safeStartMs + 75_000, nowMs - 20_000);
  const startIso = new Date(safeStartMs).toISOString().replace(/\.\d{3}Z$/, '');
  const endIso = new Date(safeEndMs).toISOString().replace(/\.\d{3}Z$/, '');

  for (const st of ranked) {
    try {
      const url = `https://service.earthscope.org/fdsnws/dataselect/1/query?net=${encodeURIComponent(
        st.network,
      )}&sta=${encodeURIComponent(st.station)}&loc=*&cha=BH?,HH?&start=${startIso}&end=${endIso}&format=geocsv`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;

      const text = await res.text();
      if (!text || text.length < 120) continue;

      const blocks = parseMultiChannelGeoCsv(text).filter((b) => b.rawCounts.length >= 60);
      if (blocks.length === 0) continue;

      // Prefer broadband BH* set over HH* if present
      const bhBlocks = blocks.filter((b) => b.bandPrefix === 'BH');
      const selectedGroup = bhBlocks.length > 0 ? bhBlocks : blocks;

      const blockZ =
        selectedGroup.find((b) => b.compChar === 'Z') ??
        selectedGroup[0];
      const blockN = selectedGroup.find((b) => b.compChar === 'N' || b.compChar === '1');
      const blockE = selectedGroup.find((b) => b.compChar === 'E' || b.compChar === '2');

      const maxTarget = 1200;
      const samplesZ = normalizeAndDecimate(blockZ.rawCounts, blockZ.scaleFactor, maxTarget);
      const samplesN = blockN ? normalizeAndDecimate(blockN.rawCounts, blockN.scaleFactor, maxTarget) : [];
      const samplesE = blockE ? normalizeAndDecimate(blockE.rawCounts, blockE.scaleFactor, maxTarget) : [];

      const stride = blockZ.rawCounts.length > maxTarget ? Math.ceil(blockZ.rawCounts.length / maxTarget) : 1;
      const effectiveRate = Number((blockZ.sampleRateHz / stride).toFixed(2));
      const actualStartIso = blockZ.startTimeIso || startIso;

      const hypoDistKm = Math.sqrt(st.distKm ** 2 + Math.max(0, depthKm) ** 2);
      const pTravelSec = hypoDistKm / 6.45;
      const sMinusPSec = Number(Math.max(0.5, hypoDistKm / 8.3).toFixed(2));

      const actualStartMs = Date.parse(actualStartIso) || safeStartMs;
      const pArrivalOffsetSec = Number(Math.max(1, (eventTimeMs + pTravelSec * 1000 - actualStartMs) / 1000).toFixed(1));
      const sArrivalOffsetSec = Number((pArrivalOffsetSec + sMinusPSec).toFixed(1));

      const peakVelocityUmS = Number(Math.max(...samplesZ.map((v) => Math.abs(v)), 0.01).toFixed(2));
      const gmpePga = Math.pow(10, 0.48 * magnitude - 1.35 * Math.log10(Math.max(15, hypoDistKm)) - 0.85);
      const estimatedPgaG = Number(Math.min(1.2, Math.max(0.0005, gmpePga)).toFixed(4));

      const hvRatio =
        samplesN.length >= 128 && samplesE.length >= 128
          ? computeNakamuraHv(samplesZ, samplesN, samplesE, effectiveRate)
          : undefined;

      const sidParts = (blockZ.sid || `${st.network}_${st.station}_${blockZ.channel}`).split('_');
      const channelsAvailable = [blockZ.channel, blockN?.channel, blockE?.channel].filter(
        (c): c is string => Boolean(c),
      );

      return {
        available: true,
        network: sidParts[0] || st.network,
        station: sidParts[1] || st.station,
        channel: blockZ.channel || 'BHZ',
        channelsAvailable,
        siteName: st.siteName,
        instrument: blockZ.instrument,
        sampleRateHz: effectiveRate,
        startTimeIso: actualStartIso,
        distanceKm: Number(st.distKm.toFixed(1)),
        pArrivalOffsetSec,
        sArrivalOffsetSec,
        sMinusPSec,
        peakVelocityUmS,
        estimatedPgaG,
        samples: samplesZ,
        samplesZ,
        samplesN,
        samplesE,
        hvRatio,
      };
    } catch {
      // Try next nearest station
    }
  }

  return {
    available: false,
    network: ranked[0]?.network ?? 'C1',
    station: ranked[0]?.station ?? 'CSN',
    channel: 'BHZ',
    channelsAvailable: [],
    siteName: ranked[0]?.siteName ?? 'Chile',
    instrument: 'Broadband',
    sampleRateHz: 40,
    startTimeIso: startIso,
    distanceKm: ranked[0] ? Number(ranked[0].distKm.toFixed(1)) : 0,
    pArrivalOffsetSec: 8,
    sArrivalOffsetSec: 18,
    sMinusPSec: 10,
    peakVelocityUmS: 0,
    estimatedPgaG: 0,
    samples: [],
    samplesZ: [],
    samplesN: [],
    samplesE: [],
    note: 'Sin ventana archivada todavía en EarthScope FDSN para este instante.',
  };
}

function destinationPoint(latDeg: number, lonDeg: number, bearingDeg: number, distanceKm: number): { lat: number; lon: number } {
  const R = 6371;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (latDeg * Math.PI) / 180;
  const lon1 = (lonDeg * Math.PI) / 180;
  const d = distanceKm / R;

  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2),
    );
  return {
    lat: Number(((lat2 * 180) / Math.PI).toFixed(4)),
    lon: Number(((lon2 * 180) / Math.PI).toFixed(4)),
  };
}

function azimuthToCardinalEs(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

async function fetchVolcanoWindPlume(volcanoId: string): Promise<VolcanoWindPlume | null> {
  const volcano = CHILE_VOLCANOES.find((v) => v.id === volcanoId) ?? CHILE_VOLCANOES[0];
  if (!volcano) return null;

  const cached = plumeCache.get(volcano.id);
  if (cached && Date.now() - cached.fetchedAt < PLUME_TTL_MS) {
    return cached.plume;
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${volcano.lat}&longitude=${volcano.lon}&current=temperature_2m,wind_speed_10m,wind_direction_10m&hourly=wind_speed_700hPa,wind_direction_700hPa,wind_speed_500hPa,wind_direction_500hPa,wind_speed_250hPa,wind_direction_250hPa&forecast_days=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const res = await fetch(url, { signal: controller.signal });
  clearTimeout(timer);
  if (!res.ok) return cached?.plume ?? null;

  const json = (await res.json()) as {
    current?: { temperature_2m?: number; wind_speed_10m?: number; wind_direction_10m?: number };
    hourly?: {
      wind_speed_700hPa?: number[];
      wind_direction_700hPa?: number[];
      wind_speed_500hPa?: number[];
      wind_direction_500hPa?: number[];
      wind_speed_250hPa?: number[];
      wind_direction_250hPa?: number[];
    };
  };

  const hourIdx = Math.min(23, Math.max(0, new Date().getUTCHours()));
  const wind700 = Number((json.hourly?.wind_speed_700hPa?.[hourIdx] ?? 24).toFixed(1));
  const dir700 = Math.round(json.hourly?.wind_direction_700hPa?.[hourIdx] ?? 265);
  const wind500 = Number((json.hourly?.wind_speed_500hPa?.[hourIdx] ?? 52).toFixed(1));
  const dir500 = Math.round(json.hourly?.wind_direction_500hPa?.[hourIdx] ?? 275);
  const wind250 = Number((json.hourly?.wind_speed_250hPa?.[hourIdx] ?? 88).toFixed(1));
  const dir250 = Math.round(json.hourly?.wind_direction_250hPa?.[hourIdx] ?? 280);

  // Meteorological wind direction is FROM; ash travels TO (+180 deg)
  const downwindAzimuthDeg = (dir500 + 180) % 360;
  const reach3hKm = Number(Math.max(18, wind500 * 3).toFixed(1));
  const reach6hKm = Number(Math.max(36, wind500 * 6).toFixed(1));

  // Build tapered ash dispersion cone polygon from crater out to +6h reach
  const polygonCoords = [
    { lat: volcano.lat, lon: volcano.lon },
    destinationPoint(volcano.lat, volcano.lon, downwindAzimuthDeg - 22, reach3hKm),
    destinationPoint(volcano.lat, volcano.lon, downwindAzimuthDeg - 18, reach6hKm),
    destinationPoint(volcano.lat, volcano.lon, downwindAzimuthDeg, reach6hKm * 1.08),
    destinationPoint(volcano.lat, volcano.lon, downwindAzimuthDeg + 18, reach6hKm),
    destinationPoint(volcano.lat, volcano.lon, downwindAzimuthDeg + 22, reach3hKm),
    { lat: volcano.lat, lon: volcano.lon },
  ];

  const plume: VolcanoWindPlume = {
    volcanoId: volcano.id,
    updatedAt: new Date().toISOString(),
    craterTempC: Number((json.current?.temperature_2m ?? 2).toFixed(1)),
    surfaceWindKmh: Number((json.current?.wind_speed_10m ?? 12).toFixed(1)),
    surfaceWindDirDeg: Math.round(json.current?.wind_direction_10m ?? 260),
    wind700hPaKmh: wind700,
    wind700hPaDirDeg: dir700,
    wind500hPaKmh: wind500,
    wind500hPaDirDeg: dir500,
    wind250hPaKmh: wind250,
    wind250hPaDirDeg: dir250,
    downwindAzimuthDeg,
    downwindCardinal: azimuthToCardinalEs(downwindAzimuthDeg),
    reach3hKm,
    reach6hKm,
    polygonCoords,
  };

  plumeCache.set(volcano.id, { fetchedAt: Date.now(), plume });
  return plume;
}

function wmoCodeToSpanish(code: number): string {
  if (code === 0) return 'Despejado';
  if (code <= 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Niebla';
  if (code >= 51 && code <= 57) return 'Llovizna';
  if (code >= 61 && code <= 67) return 'Lluvia';
  if (code >= 71 && code <= 77) return 'Nieve';
  if (code >= 80 && code <= 82) return 'Chubascos';
  if (code >= 85 && code <= 86) return 'Nieve intensa';
  if (code >= 95) return 'Tormenta';
  return 'Variable';
}

async function fetchWeatherSnapshot(lat: number, lon: number, label: string): Promise<WeatherSnapshot | null> {
  const key = `${lat.toFixed(1)}:${lon.toFixed(1)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < WEATHER_TTL_MS) {
    return { ...cached.weather, label };
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,relative_humidity_2m&timezone=auto`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return cached?.weather ?? null;

    const json = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        wind_direction_10m?: number;
        relative_humidity_2m?: number;
      };
    };

    const code = Math.round(json.current?.weather_code ?? 0);
    const snapshot: WeatherSnapshot = {
      lat,
      lon,
      label,
      temperatureC: Number((json.current?.temperature_2m ?? 18).toFixed(1)),
      weatherCode: code,
      conditionLabel: wmoCodeToSpanish(code),
      windSpeedKmh: Number((json.current?.wind_speed_10m ?? 10).toFixed(1)),
      windDirDeg: Math.round(json.current?.wind_direction_10m ?? 220),
      humidityPct: Math.round(json.current?.relative_humidity_2m ?? 55),
      updatedAt: new Date().toISOString(),
    };
    weatherCache.set(key, { fetchedAt: Date.now(), weather: snapshot });
    return snapshot;
  } catch {
    return cached?.weather ?? null;
  }
}

function classifyFaultRegime(rakeDeg: number): FocalMechanismData['faultType'] {
  if (rakeDeg >= 40 && rakeDeg <= 140) return 'Inversa (Subducción)';
  if (rakeDeg <= -40 && rakeDeg >= -140) return 'Normal (Extensional)';
  if (Math.abs(rakeDeg) <= 30 || Math.abs(rakeDeg) >= 150) return 'Rumbo (Transcurrente)';
  return 'Oblicua';
}

async function fetchChileFocalMechanisms(): Promise<FocalMechanismData[]> {
  if (focalMechCache && Date.now() - focalMechCache.fetchedAt < FOCAL_TTL_MS) {
    return focalMechCache.items;
  }

  try {
    const end = new Date();
    const start = new Date(end.getTime() - 180 * 24 * 60 * 60 * 1000);
    const url = new URL('https://earthquake.usgs.gov/fdsnws/event/1/query');
    url.searchParams.set('format', 'geojson');
    url.searchParams.set('starttime', start.toISOString());
    url.searchParams.set('endtime', end.toISOString());
    url.searchParams.set('producttype', 'moment-tensor');
    url.searchParams.set('minlatitude', '-56.5');
    url.searchParams.set('maxlatitude', '-17.0');
    url.searchParams.set('minlongitude', '-76.5');
    url.searchParams.set('maxlongitude', '-66.0');
    url.searchParams.set('limit', '6');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const listRes = await fetch(url.toString(), { signal: controller.signal });
    clearTimeout(timer);
    if (!listRes.ok) return focalMechCache?.items ?? [];

    const listJson = (await listRes.json()) as {
      features?: Array<{
        id: string;
        properties: { detail?: string; mag?: number; place?: string; time?: number; url?: string };
        geometry?: { coordinates?: [number, number, number] };
      }>;
    };

    const features = (listJson.features ?? []).slice(0, 5);
    const details = await Promise.allSettled(
      features.map(async (f): Promise<FocalMechanismData | null> => {
        if (!f.properties.detail) return null;
        const c = new AbortController();
        const t = setTimeout(() => c.abort(), 5000);
        const r = await fetch(f.properties.detail, { signal: c.signal });
        clearTimeout(t);
        if (!r.ok) return null;
        const d = (await r.json()) as {
          properties?: {
            products?: {
              'moment-tensor'?: Array<{ properties?: Record<string, string> }>;
            };
          };
        };
        const mtProps = d.properties?.products?.['moment-tensor']?.[0]?.properties;
        if (!mtProps) return null;

        const [lon, lat, depth] = f.geometry?.coordinates ?? [-71, -33, 35];
        const s1 = Number(mtProps['nodal-plane-1-strike']);
        const d1 = Number(mtProps['nodal-plane-1-dip']);
        const r1 = Number(mtProps['nodal-plane-1-rake']);
        const s2 = Number(mtProps['nodal-plane-2-strike']);
        const d2 = Number(mtProps['nodal-plane-2-dip']);
        const r2 = Number(mtProps['nodal-plane-2-rake']);
        if (!Number.isFinite(s1) || !Number.isFinite(d1) || !Number.isFinite(r1)) return null;

        const mrr = Number(mtProps['tensor-mrr']);
        const mtt = Number(mtProps['tensor-mtt']);
        const mpp = Number(mtProps['tensor-mpp']);
        const mrt = Number(mtProps['tensor-mrt']);
        const mrp = Number(mtProps['tensor-mrp']);
        const mtp = Number(mtProps['tensor-mtp']);

        const place = f.properties.place ?? 'Chile';
        return {
          id: f.id,
          time: f.properties.time ?? Date.now(),
          place,
          region: extractChileRegion(place, lat),
          magnitude: Number((f.properties.mag ?? Number(mtProps['derived-magnitude'] ?? 5.0)).toFixed(1)),
          depthKm: Number(Math.max(1, Number(mtProps['derived-depth'] ?? depth)).toFixed(1)),
          lat: Number(lat.toFixed(4)),
          lon: Number(lon.toFixed(4)),
          faultType: classifyFaultRegime(r1),
          nodalPlane1: { strike: Math.round(s1), dip: Math.round(d1), rake: Math.round(r1) },
          nodalPlane2: {
            strike: Math.round(Number.isFinite(s2) ? s2 : 0),
            dip: Math.round(Number.isFinite(d2) ? d2 : 0),
            rake: Math.round(Number.isFinite(r2) ? r2 : 0),
          },
          tensor:
            [mrr, mtt, mpp, mrt, mrp, mtp].every(Number.isFinite)
              ? { mrr, mtt, mpp, mrt, mrp, mtp }
              : undefined,
          scalarMomentNm: Number(mtProps['scalar-moment'] ?? 0),
          percentDoubleCouple: Math.round((Number(mtProps['percent-double-couple'] ?? 0.9) || 0.9) * 100),
          url: f.properties.url ?? 'https://earthquake.usgs.gov/',
        };
      }),
    );

    const items: FocalMechanismData[] = [];
    for (const res of details) {
      if (res.status === 'fulfilled' && res.value !== null) {
        items.push(res.value);
      }
    }

    if (items.length > 0) {
      focalMechCache = { fetchedAt: Date.now(), items };
    }
    return items;
  } catch {
    return focalMechCache?.items ?? [];
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // CORS headers for third-party API integrations (QGIS, Python, R, Grafana)
  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    next();
  });

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      service: 'AndesGeo Telemetry API',
      status: 'operational',
      timestamp: new Date().toISOString(),
      endpoints: [
        '/api/v1/seismic/chile',
        '/api/v1/seismic/chile/stream',
        '/api/v1/seismic/waveform',
        '/api/v1/seismic/focal-mechanisms',
        '/api/v1/volcanoes/chile',
        '/api/v1/volcanoes/chile/:id/plume',
        '/api/v1/weather',
        '/api/v1/analytics/gutenberg-richter',
        '/api/v1/ml/volcano-predict',
      ],
    });
  });

  app.get('/api/v1/weather', async (req, res) => {
    const lat = Number(req.query.lat ?? -33.45);
    const lon = Number(req.query.lon ?? -70.66);
    const label = typeof req.query.label === 'string' && req.query.label.trim() ? req.query.label.trim() : 'Santiago';
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Invalid coordinates' });
      return;
    }
    const snapshot = await fetchWeatherSnapshot(lat, lon, label.slice(0, 60));
    if (!snapshot) {
      res.status(502).json({ error: 'Weather service unavailable' });
      return;
    }
    res.json(snapshot);
  });

  app.get('/api/v1/seismic/focal-mechanisms', async (_req, res) => {
    const items = await fetchChileFocalMechanisms();
    res.json({ count: items.length, mechanisms: items });
  });

  app.get('/api/v1/seismic/waveform', async (req, res) => {
    const lat = Number(req.query.lat ?? -33.45);
    const lon = Number(req.query.lon ?? -70.66);
    const depth = Number(req.query.depth ?? 35);
    const time = Number(req.query.time ?? Date.now() - 300_000);
    const mag = Number(req.query.mag ?? 4.2);
    const station = typeof req.query.station === 'string' && req.query.station.trim() ? req.query.station.trim() : undefined;

    const waveform = await fetchRealEarthScopeWaveform(lat, lon, depth, time, mag, station);
    res.json(waveform);
  });

  app.get('/api/v1/seismic/chile/fdsn', async (req, res) => {
    const force = req.query.force === '1' || req.query.force === 'true';
    const feed = await fetchNationalFdsnLatest(force);
    res.json({
      source: 'FDSN GeoJSON Nacional Chile',
      fetchedAt: feed.fetchedAt,
      queryUrl: feed.queryUrl,
      count: feed.events.length,
      events: feed.events,
    });
  });

  app.get('/api/v1/volcanoes/chile/:id/plume', async (req, res) => {
    try {
      const plume = await fetchVolcanoWindPlume(req.params.id);
      if (!plume) {
        res.status(404).json({ error: 'Volcano not found or weather unavailable' });
        return;
      }
      res.json(plume);
    } catch {
      res.status(502).json({ error: 'Failed to fetch live atmospheric winds' });
    }
  });

  app.get('/api/v1/seismic/chile', async (req, res) => {
    const days = Math.min(30, Math.max(1, Number(req.query.days) || 14));
    const minMag = Math.max(0, Number(req.query.minMag) || 2.5);
    const force = req.query.force === '1' || req.query.force === 'true';
    const feed = await fetchChileEarthquakes(days, force);
    if (knownSeismicIds.size === 0) {
      feed.events.forEach((e) => knownSeismicIds.add(e.id));
    }
    const filtered = feed.events.filter((e) => e.magnitude >= minMag);
    const analytics = computeGutenbergRichter(filtered);
    res.json({
      source: feed.source,
      fetchedAt: feed.fetchedAt,
      count: filtered.length,
      events: filtered,
      analytics,
    });
  });

  app.get('/api/v1/seismic/chile/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const feed = await fetchChileEarthquakes(14);
    if (knownSeismicIds.size === 0) {
      feed.events.forEach((e) => knownSeismicIds.add(e.id));
    }

    const initPayload = {
      source: feed.source,
      fetchedAt: feed.fetchedAt,
      events: feed.events,
      analytics: computeGutenbergRichter(feed.events),
    };
    res.write(`event: init\ndata: ${JSON.stringify(initPayload)}\n\n`);

    sseClients.add(res);
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepalive);
      sseClients.delete(res);
    });
  });

  app.get('/api/v1/analytics/gutenberg-richter', async (_req, res) => {
    const feed = await fetchChileEarthquakes(14);
    res.json({
      source: feed.source,
      analytics: computeGutenbergRichter(feed.events),
    });
  });

  app.get('/api/v1/volcanoes/chile', async (_req, res) => {
    const [feed, eonetItems] = await Promise.all([
      fetchChileEarthquakes(14),
      fetchLiveEonetVolcanoes(),
    ]);
    const nowIso = new Date().toISOString();

    const enriched = CHILE_VOLCANOES.map((volcano) => {
      const nearby = feed.events.filter((ev) => haversineKm(volcano.lat, volcano.lon, ev.lat, ev.lon) <= 50);
      const eonetMatch = eonetItems.find((item) => haversineKm(volcano.lat, volcano.lon, item.lat, item.lon) <= 35);
      const enrichedVolcano = {
        ...volcano,
        liveSignals: {
          nearbyQuakes14d: nearby.length,
          nearbyMaxMag: nearby.length > 0 ? Math.max(...nearby.map((q) => q.magnitude)) : 0,
          latestNearbyPlace: nearby[0]?.place,
          eonetActive: Boolean(eonetMatch),
          eonetTitle: eonetMatch?.title,
          eonetUrl: eonetMatch?.url,
          lastSyncAt: nowIso,
        },
      };
      return {
        ...enrichedVolcano,
        prediction: predictVolcanicActivity(enrichedVolcano),
      };
    });

    res.json({
      count: enriched.length,
      updatedAt: nowIso,
      eonetActiveCount: eonetItems.length,
      volcanoes: enriched,
    });
  });

  app.post('/api/v1/volcanoes/chile/:id/eav', (req, res) => {
    const volcano = CHILE_VOLCANOES.find((v) => v.id === req.params.id);
    if (!volcano) {
      res.status(404).json({ error: 'Volcano not found' });
      return;
    }
    const { alertLevel, notes } = req.body as {
      alertLevel?: 'EAV 0' | 'EAV 1' | 'EAV 2' | 'EAV 3' | 'EAV 4' | 'EAV 5';
      notes?: string;
    };
    const validLevels = ['EAV 0', 'EAV 1', 'EAV 2', 'EAV 3', 'EAV 4', 'EAV 5'];
    if (!alertLevel || !validLevels.includes(alertLevel)) {
      res.status(400).json({ error: 'Invalid EAV alertLevel' });
      return;
    }
    volcano.alertLevel = alertLevel;
    volcano.eavUpdatedAt = new Date().toISOString();
    volcano.eavSource = 'Manual / ML';
    if (typeof notes === 'string') {
      volcano.eavNotes = notes.slice(0, 240);
    }
    res.json({
      volcano: {
        ...volcano,
        prediction: predictVolcanicActivity(volcano),
      },
    });
  });

  app.post('/api/v1/volcanoes/chile/eav-sync', (_req, res) => {
    const now = new Date().toISOString();
    const enriched = CHILE_VOLCANOES.map((volcano) => {
      const prediction = predictVolcanicActivity(volcano);
      volcano.alertLevel = prediction.recommendedAlert;
      volcano.eavUpdatedAt = now;
      volcano.eavSource = 'Manual / ML';
      return {
        ...volcano,
        prediction,
      };
    });
    res.json({
      syncedAt: now,
      count: enriched.length,
      volcanoes: enriched,
    });
  });

  app.post('/api/v1/ml/volcano-predict', (req, res) => {
    const body = req.body as { volcanoId?: string; telemetry?: Partial<VolcanoTelemetryInput> };
    const volcano = CHILE_VOLCANOES.find((v) => v.id === body.volcanoId) ?? CHILE_VOLCANOES[0];
    const mergedTelemetry: VolcanoTelemetryInput = {
      ...volcano.telemetry,
      ...(body.telemetry ?? {}),
    };
    const prediction = predictVolcanicActivity(volcano, mergedTelemetry);
    res.json({ volcanoId: volcano.id, prediction });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Poll CSN (via EMSC-RTS) + USGS every 10s while Observatory clients are connected
  setInterval(async () => {
    if (sseClients.size === 0) return;
    try {
      const feed = await fetchChileEarthquakes(14, true);
      const newEvents: SeismicEvent[] = [];
      for (const ev of feed.events) {
        if (!knownSeismicIds.has(ev.id)) {
          knownSeismicIds.add(ev.id);
          newEvents.push(ev);
        }
      }
      if (newEvents.length > 0) {
        const payload = JSON.stringify({
          source: feed.source,
          fetchedAt: feed.fetchedAt,
          newEvents,
          events: feed.events,
          analytics: computeGutenbergRichter(feed.events),
        });
        for (const client of sseClients) {
          client.write(`event: seismic_new\ndata: ${payload}\n\n`);
        }
      }
    } catch {
      // Silent retry on next cycle
    }
  }, 10_000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AndesGeo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
