export type LanguageCode = 'es' | 'en' | 'pt';
export type ProfileRole = 'volcanologist' | 'seismologist' | 'early_warning';
export type AccentTheme = 'cyan' | 'amber' | 'cobalt';
export type AlertLevel = 'EAV 0' | 'EAV 1' | 'EAV 2' | 'EAV 3' | 'EAV 4' | 'EAV 5';
export type ChileZoneFilter = 'all' | 'norte' | 'centro' | 'sur';

export interface C1Station {
  code: string;
  network: 'C1';
  station: string;
  city: string;
  region: string;
  zone: 'norte' | 'centro' | 'sur';
  lat: number;
  lon: number;
  sensor: string;
}

export interface StationArrivalMetrics {
  station: C1Station;
  epicentralKm: number;
  hypocentralKm: number;
  sMinusPSec: number;
  autoSelected: boolean;
}

export interface SeismicEvent {
  id: string;
  time: number;
  place: string;
  region: string;
  magnitude: number;
  magType: string;
  depthKm: number;
  lat: number;
  lon: number;
  tsunami: boolean;
  felt: number | null;
  significance: number;
  stationCount: number;
  gap: number;
  rms: number;
  url: string;
  source: 'CSN Live (EMSC)' | 'USGS Live' | 'CSN + USGS' | 'CSN-Cache';
}

export interface SeismicThresholdProbability {
  thresholdMag: number;
  label: string;
  prob24h: number;
  prob7d: number;
  prob30d: number;
  expectedReturnDays: number;
}

export interface SeismicForecast {
  windowDays: number;
  dailyRate3d: number;
  dailyRate14d: number;
  trendStatus: 'Aceleración' | 'Estable' | 'Decaimiento';
  trendRatio: number;
  dominantRegion: string;
  dominantRegionEnergyJ: number;
  dominantRegionCount: number;
  aftershockExpected24h: number;
  aftershockMainshockLabel: string | null;
  probabilities: SeismicThresholdProbability[];
  methodologyNote: string;
}

export interface GutenbergRichterStats {
  bValue: number;
  aValue: number;
  completenessMag: number;
  totalEvents: number;
  maxMagnitude: number;
  totalEnergyJoules: number;
  meanDepthKm: number;
  magnitudeBins: Array<{
    bin: string;
    minMag: number;
    count: number;
    cumulativeCount: number;
    theoreticalCount: number;
  }>;
}

export interface VolcanoTelemetryInput {
  rsam: number; // Real-time Seismic Amplitude Measurement (nm/s)
  lpVtRatio: number; // Long-Period to Volcano-Tectonic event ratio
  so2Flux: number; // SO2 emissions in metric tons/day
  deformationMmYr: number; // InSAR / GNSS radial inflation rate (mm/yr)
  thermalAnomalyC: number; // Crater thermal delta above baseline (°C)
  harmonicTremorHz: number; // Dominant harmonic tremor frequency (Hz)
}

export interface VolcanoLiveSignals {
  nearbyQuakes14d: number;
  nearbyMaxMag: number;
  latestNearbyPlace?: string;
  eonetActive: boolean;
  eonetTitle?: string;
  eonetUrl?: string;
  lastSyncAt: string;
}

export interface VolcanoRecord {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  elevationM: number;
  volcanoType: string;
  lastEruptionYear: number;
  alertLevel: AlertLevel;
  eavUpdatedAt: string;
  eavSource: 'OVDAS-SERNAGEOMIN' | 'Manual / ML';
  eavNotes?: string;
  stationCode: string;
  telemetry: VolcanoTelemetryInput;
  liveSignals?: VolcanoLiveSignals;
  history7d: Array<{
    day: string;
    rsam: number;
    so2: number;
    lpEvents: number;
    vtEvents: number;
  }>;
}

export interface VolcanoPredictionResult {
  volcanoId: string;
  eruptionProb24h: number;
  eruptionProb7d: number;
  eruptionProb30d: number;
  recommendedAlert: AlertLevel;
  ensembleConfidence: number;
  precursorTrend: 'Acelerado' | 'Elevado' | 'Basal';
  estimatedWindowDays: string;
  eruptionWindowLabel: string;
  modelBreakdown: {
    randomForestScore: number;
    lstmTemporalScore: number;
    logisticHazardScore: number;
  };
  featureImportances: Array<{
    featureKey: string;
    label: string;
    contributionPct: number;
    valueDisplay: string;
  }>;
  anomalyFlags: string[];
}

export interface FieldLogRecord {
  id: string;
  ownerId: string;
  stationCode: string;
  eventType: 'seismic' | 'volcanic' | 'calibration';
  publicSummary: string;
  magnitudeOrIndex: number;
  isEncrypted: boolean;
  encryptedPayload: string;
  decryptedNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlertRuleRecord {
  id: string;
  ownerId: string;
  region: string;
  minMagnitude: number;
  volcanoId: string;
  pushEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HvCurvePoint {
  freqHz: number;
  ratio: number;
}

export interface RealWaveformResponse {
  available: boolean;
  network: string;
  station: string;
  channel: string;
  channelsAvailable: string[];
  siteName: string;
  instrument: string;
  sampleRateHz: number;
  startTimeIso: string;
  distanceKm: number;
  pArrivalOffsetSec: number;
  sArrivalOffsetSec: number;
  sMinusPSec: number;
  peakVelocityUmS: number;
  estimatedPgaG: number;
  samples: number[]; // Primary Z trace in um/s (de-meaned)
  samplesZ: number[];
  samplesN: number[];
  samplesE: number[];
  hvRatio?: {
    siteFreqHz: number;
    peakAmplification: number;
    curve: HvCurvePoint[];
  };
  note?: string;
}

export interface VolcanoWindPlume {
  volcanoId: string;
  updatedAt: string;
  craterTempC: number;
  surfaceWindKmh: number;
  surfaceWindDirDeg: number;
  wind700hPaKmh: number;
  wind700hPaDirDeg: number; // Meteorological FROM direction
  wind500hPaKmh: number;
  wind500hPaDirDeg: number;
  wind250hPaKmh: number;
  wind250hPaDirDeg: number;
  downwindAzimuthDeg: number; // Direction ash travels TO (500 hPa)
  downwindCardinal: string;
  reach3hKm: number;
  reach6hKm: number;
  polygonCoords: Array<{ lat: number; lon: number }>;
}

export interface WeatherSnapshot {
  lat: number;
  lon: number;
  label: string;
  temperatureC: number;
  weatherCode: number;
  conditionLabel: string;
  windSpeedKmh: number;
  windDirDeg: number;
  humidityPct: number;
  updatedAt: string;
}

export interface UserGpsCoords {
  lat: number;
  lon: number;
  accuracyM?: number;
  updatedAt: string;
}

export interface FocalMechanismData {
  id: string;
  time: number;
  place: string;
  region: string;
  magnitude: number;
  depthKm: number;
  lat: number;
  lon: number;
  faultType: 'Inversa (Subducción)' | 'Normal (Extensional)' | 'Rumbo (Transcurrente)' | 'Oblicua';
  nodalPlane1: { strike: number; dip: number; rake: number };
  nodalPlane2: { strike: number; dip: number; rake: number };
  tensor?: {
    mrr: number;
    mtt: number;
    mpp: number;
    mrt: number;
    mrp: number;
    mtp: number;
  };
  scalarMomentNm: number;
  percentDoubleCouple: number;
  url: string;
}
