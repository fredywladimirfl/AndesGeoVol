import type { GutenbergRichterStats, SeismicEvent, SeismicForecast } from '../types/geophysics.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes real-time statistical seismic hazard projections for Chile
 * from the live merged CSN + USGS event catalog using:
 * - Gutenberg-Richter recurrence rates (a, b parameters)
 * - Short-term vs 14-day rate acceleration (clustering factor)
 * - Poisson exceedance probabilities P(N >= 1 in T) = 1 - exp(-lambda * T)
 * - Omori-Utsu 24h aftershock estimate for recent M >= 4.8 mainshocks
 */
export function computeSeismicForecast(
  events: SeismicEvent[],
  stats: GutenbergRichterStats,
  nowMs: number = Date.now(),
): SeismicForecast {
  const windowDays = 14;
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  const recent3dEvents = events.filter((ev) => nowMs - ev.time <= threeDaysMs);

  const dailyRate14d = Number((events.length / windowDays).toFixed(2));
  const dailyRate3d = Number((recent3dEvents.length / 3).toFixed(2));
  const trendRatio = dailyRate14d > 0 ? Number((dailyRate3d / dailyRate14d).toFixed(2)) : 1;

  let trendStatus: SeismicForecast['trendStatus'] = 'Estable';
  if (trendRatio >= 1.25) trendStatus = 'Aceleración';
  else if (trendRatio <= 0.75) trendStatus = 'Decaimiento';

  // Regional seismic energy release ranking (J = 10^(1.5M + 4.8))
  const regionMap: Record<string, { energy: number; count: number }> = {};
  for (const ev of events) {
    const key = ev.region || 'Chile';
    if (!regionMap[key]) regionMap[key] = { energy: 0, count: 0 };
    regionMap[key].energy += Math.pow(10, 1.5 * ev.magnitude + 4.8);
    regionMap[key].count += 1;
  }

  let dominantRegion = 'Margen Central Chile';
  let dominantRegionEnergyJ = 0;
  let dominantRegionCount = 0;
  for (const [region, info] of Object.entries(regionMap)) {
    if (info.energy > dominantRegionEnergyJ) {
      dominantRegion = region;
      dominantRegionEnergyJ = info.energy;
      dominantRegionCount = info.count;
    }
  }

  // Omori-Utsu 24h aftershock expectation if a recent M >= 4.8 mainshock occurred within 7 days
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const strongestRecent = events
    .filter((ev) => nowMs - ev.time <= sevenDaysMs && ev.magnitude >= 4.8)
    .sort((a, b) => b.magnitude - a.magnitude)[0];

  let aftershockExpected24h = 0;
  let aftershockMainshockLabel: string | null = null;
  if (strongestRecent) {
    const daysSince = Math.max(0.08, (nowMs - strongestRecent.time) / (24 * 60 * 60 * 1000));
    // Reasenberg-Jones productivity calibration for Chilean subduction zone (M >= 3.0)
    const k = Math.pow(10, -1.67 + 0.91 * (strongestRecent.magnitude - 3.0));
    const c = 0.05;
    const p = 1.08;
    const integral =
      (Math.pow(daysSince + 1 + c, 1 - p) - Math.pow(daysSince + c, 1 - p)) / (1 - p);
    aftershockExpected24h = Number(Math.max(0, k * integral).toFixed(1));
    aftershockMainshockLabel = `M${strongestRecent.magnitude.toFixed(1)} · ${strongestRecent.region}`;
  }

  // Gutenberg-Richter daily exceedance rates lambda(>=M) modulated mildly by 3d clustering factor
  const clusteringBoost = clamp(0.7 + 0.3 * trendRatio, 0.75, 1.45);
  const thresholds = [
    { mag: 4.5, label: 'M ≥ 4.5 (Moderado)' },
    { mag: 5.0, label: 'M ≥ 5.0 (Fuerte)' },
    { mag: 6.0, label: 'M ≥ 6.0 (Mayor)' },
    { mag: 7.0, label: 'M ≥ 7.0 (Terremoto)' },
  ];

  const probabilities = thresholds.map((th) => {
    const expected14d = Math.pow(10, stats.aValue - stats.bValue * th.mag);
    const lambdaDaily = Math.max(0.0004, (expected14d / windowDays) * clusteringBoost);
    const prob = (days: number) =>
      Number(clamp((1 - Math.exp(-lambdaDaily * days)) * 100, 0.1, 99.5).toFixed(1));
    const expectedReturnDays = Number(Math.min(3650, Math.max(0.2, 1 / lambdaDaily)).toFixed(1));
    return {
      thresholdMag: th.mag,
      label: th.label,
      prob24h: prob(1),
      prob7d: prob(7),
      prob30d: prob(30),
      expectedReturnDays,
    };
  });

  return {
    windowDays,
    dailyRate3d,
    dailyRate14d,
    trendStatus,
    trendRatio,
    dominantRegion,
    dominantRegionEnergyJ,
    dominantRegionCount,
    aftershockExpected24h,
    aftershockMainshockLabel,
    probabilities,
    methodologyNote:
      'Estimación estadística en tiempo real (Gutenberg-Richter + Poisson + Omori-Utsu) sobre el catálogo CSN/USGS vigente; no constituye predicción determinista de hora exacta.',
  };
}
