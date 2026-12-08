import type { C1Station, ChileZoneFilter, SeismicEvent, StationArrivalMetrics } from '../types/geophysics.ts';

export const CHILE_C1_STATIONS: C1Station[] = [
  {
    code: 'C1.AP01',
    network: 'C1',
    station: 'AP01',
    city: 'Arica',
    region: 'Arica y Parinacota',
    zone: 'norte',
    lat: -18.48,
    lon: -70.31,
    sensor: 'Trillium 120PA',
  },
  {
    code: 'C1.TA01',
    network: 'C1',
    station: 'TA01',
    city: 'Iquique',
    region: 'Tarapacá',
    zone: 'norte',
    lat: -20.23,
    lon: -70.14,
    sensor: 'STS-2.5',
  },
  {
    code: 'C1.AF02',
    network: 'C1',
    station: 'AF02',
    city: 'Falla de Atacama / Antofagasta',
    region: 'Antofagasta',
    zone: 'norte',
    lat: -23.65,
    lon: -70.4,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.AT01',
    network: 'C1',
    station: 'AT01',
    city: 'Copiapó',
    region: 'Atacama',
    zone: 'norte',
    lat: -27.37,
    lon: -70.33,
    sensor: 'Trillium 120PA',
  },
  {
    code: 'C1.GO01',
    network: 'C1',
    station: 'GO01',
    city: 'Cerro Tololo / Vicuña',
    region: 'Coquimbo',
    zone: 'norte',
    lat: -30.17,
    lon: -70.8,
    sensor: 'STS-2.5',
  },
  {
    code: 'C1.VA03',
    network: 'C1',
    station: 'VA03',
    city: 'Valparaíso',
    region: 'Valparaíso',
    zone: 'centro',
    lat: -33.05,
    lon: -71.62,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.MT05',
    network: 'C1',
    station: 'MT05',
    city: 'Cajón del Maipo',
    region: 'Metropolitana',
    zone: 'centro',
    lat: -33.64,
    lon: -70.35,
    sensor: 'Trillium 120PA',
  },
  {
    code: 'C1.OH01',
    network: 'C1',
    station: 'OH01',
    city: 'Rancagua',
    region: "O'Higgins",
    zone: 'centro',
    lat: -34.17,
    lon: -70.74,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.MA01',
    network: 'C1',
    station: 'MA01',
    city: 'Cauquenes',
    region: 'Maule',
    zone: 'centro',
    lat: -35.97,
    lon: -72.32,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.BI02',
    network: 'C1',
    station: 'BI02',
    city: 'Florida / Concepción',
    region: 'Biobío',
    zone: 'centro',
    lat: -36.82,
    lon: -72.65,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.LL02',
    network: 'C1',
    station: 'LL02',
    city: 'Lonquimay',
    region: 'La Araucanía',
    zone: 'sur',
    lat: -38.45,
    lon: -71.37,
    sensor: 'Trillium 120PA',
  },
  {
    code: 'C1.VA01',
    network: 'C1',
    station: 'VA01',
    city: 'Valdivia',
    region: 'Los Ríos',
    zone: 'sur',
    lat: -39.81,
    lon: -73.24,
    sensor: 'STS-2.5',
  },
  {
    code: 'C1.LC01',
    network: 'C1',
    station: 'LC01',
    city: 'Puerto Montt',
    region: 'Los Lagos',
    zone: 'sur',
    lat: -41.47,
    lon: -72.94,
    sensor: 'Trillium Horizon 120',
  },
  {
    code: 'C1.AY01',
    network: 'C1',
    station: 'AY01',
    city: 'Coyhaique',
    region: 'Aysén',
    zone: 'sur',
    lat: -45.57,
    lon: -72.07,
    sensor: 'Trillium 120PA',
  },
  {
    code: 'C1.MG01',
    network: 'C1',
    station: 'MG01',
    city: 'Punta Arenas',
    region: 'Magallanes',
    zone: 'sur',
    lat: -53.16,
    lon: -70.91,
    sensor: 'STS-2.5',
  },
];

export const CHILE_ZONE_OPTIONS: Array<{
  id: ChileZoneFilter;
  label: string;
  center: { lat: number; lng: number; zoom: number };
}> = [
  { id: 'all', label: 'Todo Chile', center: { lat: -35.5, lng: -71.2, zoom: 5 } },
  { id: 'norte', label: 'Zona Norte', center: { lat: -24.2, lng: -70.3, zoom: 6 } },
  { id: 'centro', label: 'Zona Centro', center: { lat: -34.8, lng: -71.2, zoom: 7 } },
  { id: 'sur', label: 'Zona Sur', center: { lat: -43.5, lng: -72.2, zoom: 6 } },
];

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function eventMatchesChileZone(lat: number, zone: ChileZoneFilter): boolean {
  if (zone === 'all') return true;
  if (zone === 'norte') return lat >= -32.2;
  if (zone === 'centro') return lat < -32.2 && lat >= -38.0;
  return lat < -38.0;
}

export function findNearestC1Station(
  eventLat: number,
  eventLon: number,
  stations: C1Station[] = CHILE_C1_STATIONS,
): { station: C1Station; epicentralKm: number } {
  let best = stations[0];
  let bestDist = Infinity;
  for (const st of stations) {
    const d = haversineDistanceKm(eventLat, eventLon, st.lat, st.lon);
    if (d < bestDist) {
      bestDist = d;
      best = st;
    }
  }
  return {
    station: best,
    epicentralKm: Number(bestDist.toFixed(1)),
  };
}

export function computeStationArrival(
  station: C1Station,
  event: Pick<SeismicEvent, 'lat' | 'lon' | 'depthKm'>,
  autoSelected = false,
): StationArrivalMetrics {
  const epicentralKm = haversineDistanceKm(event.lat, event.lon, station.lat, station.lon);
  const hypocentralKm = Math.sqrt(epicentralKm ** 2 + Math.max(0, event.depthKm) ** 2);
  const sMinusPSec = hypocentralKm / 8.3;
  return {
    station,
    epicentralKm: Number(epicentralKm.toFixed(1)),
    hypocentralKm: Number(hypocentralKm.toFixed(1)),
    sMinusPSec: Number(sMinusPSec.toFixed(2)),
    autoSelected,
  };
}

const CHILE_TIME_FORMATTER = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

export function formatChileLocalTime(epochMs: number): string {
  if (!Number.isFinite(epochMs)) return '—';
  return `${CHILE_TIME_FORMATTER.format(new Date(epochMs))} (Hora Chile)`;
}
