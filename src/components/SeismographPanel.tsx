import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Flame, Pause, Play, Radio, Zap } from 'lucide-react';
import {
  CHILE_C1_STATIONS,
  computeStationArrival,
  formatChileLocalTime,
} from '../data/chileStations.ts';
import type {
  AccentTheme,
  RealWaveformResponse,
  SeismicEvent,
  VolcanoRecord,
  VolcanoTelemetryInput,
} from '../types/geophysics.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface SeismographPanelProps {
  mode?: 'seismic' | 'volcanic';
  layout?: 'stacked' | 'split';
  selectedEvent: SeismicEvent | null;
  activeStationCode?: string;
  stationAutoSelected?: boolean;
  onSelectStation?: (stationCode: string) => void;
  onSimulateLatestReal?: () => void;
  selectedVolcano: VolcanoRecord | null;
  volcanoTelemetryOverride?: VolcanoTelemetryInput;
  volcanoes?: VolcanoRecord[];
  onSelectVolcano?: (volcanoId: string) => void;
  arrivalNonce?: number;
  liveSurgeEvent?: SeismicEvent | null;
  onDismissLiveSurge?: () => void;
  accent: AccentTheme;
  t: TranslationBundle;
}

type BandpassMode = 'raw' | 'body' | 'volcanic_lp' | 'teleseismic';
type ColormapMode = 'viridis' | 'inferno' | 'cyan_amber';
type PacketType = 'tectonic' | 'volcanic_lp' | 'volcanic_vt' | 'volcanic_tremor';

interface PhaseMarker {
  pos: number; // sample index 0..BUFFER_SIZE-1
  label: string;
  sublabel?: string;
  color: string;
}

const SAMPLE_RATE = 50; // 50 Hz -> Nyquist 25 Hz
const BUFFER_SIZE = 450; // 9 seconds visible
const FFT_SIZE = 128; // 64 frequency bins (0 - 25 Hz)
const SPEC_COLS = 220;

function computeFftBins(slice: number[]): { bins: number[]; peakFreqHz: number } {
  const bins: number[] = [];
  let maxMag = 0;
  let maxBin = 1;
  for (let k = 0; k < FFT_SIZE / 2; k++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < FFT_SIZE; i++) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
      const angle = (2 * Math.PI * k * i) / FFT_SIZE;
      const x = (slice[i] ?? 0) * hann;
      re += x * Math.cos(angle);
      im -= x * Math.sin(angle);
    }
    const mag = Math.sqrt(re * re + im * im) / (FFT_SIZE / 2);
    const db = 20 * Math.log10(Math.max(1e-4, mag));
    const norm = Math.max(0, Math.min(1, (db + 52) / 48));
    bins.push(norm);
    if (k > 0 && norm > maxMag) {
      maxMag = norm;
      maxBin = k;
    }
  }
  return {
    bins,
    peakFreqHz: Number(((maxBin * SAMPLE_RATE) / FFT_SIZE).toFixed(2)),
  };
}

function colormapRGB(norm: number, mode: ColormapMode): [number, number, number] {
  const v = Math.max(0, Math.min(1, norm));
  if (mode === 'cyan_amber') {
    if (v < 0.35) {
      const k = v / 0.35;
      return [7, Math.round(14 + k * 45), Math.round(28 + k * 90)];
    }
    if (v < 0.7) {
      const k = (v - 0.35) / 0.35;
      return [Math.round(6 + k * 230), Math.round(182 - k * 24), Math.round(212 - k * 195)];
    }
    const k = (v - 0.7) / 0.3;
    return [Math.round(236 + k * 19), Math.round(158 - k * 95), Math.round(17 + k * 55)];
  }
  if (mode === 'inferno') {
    if (v < 0.33) return [Math.round(v * 3 * 90), 12, Math.round(20 + v * 3 * 110)];
    if (v < 0.66) {
      const k = (v - 0.33) * 3;
      return [Math.round(90 + k * 145), Math.round(12 + k * 80), Math.round(130 - k * 90)];
    }
    const k = (v - 0.66) * 3;
    return [Math.round(235 + k * 20), Math.round(92 + k * 155), Math.round(40 + k * 150)];
  }
  if (v < 0.4) {
    const k = v / 0.4;
    return [Math.round(40 - k * 10), Math.round(15 + k * 110), Math.round(75 + k * 65)];
  }
  if (v < 0.75) {
    const k = (v - 0.4) / 0.35;
    return [Math.round(30 + k * 75), Math.round(125 + k * 75), Math.round(140 - k * 60)];
  }
  const k = (v - 0.75) / 0.25;
  return [Math.round(105 + k * 145), Math.round(200 + k * 45), Math.round(80 - k * 45)];
}

function createInitialBaseline(): {
  bhz: number[];
  bhn: number[];
  bhe: number[];
  cols: number[][];
} {
  const bhz: number[] = [];
  const bhn: number[] = [];
  const bhe: number[] = [];
  for (let i = 0; i < BUFFER_SIZE; i++) {
    const tSec = i / SAMPLE_RATE;
    bhz.push(0.08 * Math.sin(2 * Math.PI * 0.32 * tSec) + (Math.random() - 0.5) * 0.1);
    bhn.push(0.07 * Math.cos(2 * Math.PI * 0.28 * tSec) + (Math.random() - 0.5) * 0.1);
    bhe.push(0.07 * Math.sin(2 * Math.PI * 0.35 * tSec + 0.8) + (Math.random() - 0.5) * 0.1);
  }
  const cols: number[][] = [];
  for (let c = 0; c < SPEC_COLS; c++) {
    const offset = Math.max(0, BUFFER_SIZE - FFT_SIZE - Math.floor(((SPEC_COLS - 1 - c) / SPEC_COLS) * 180));
    const slice = bhz.slice(offset, offset + FFT_SIZE);
    cols.push(computeFftBins(slice).bins);
  }
  return { bhz, bhn, bhe, cols };
}

export const SeismographPanel: React.FC<SeismographPanelProps> = ({
  mode = 'seismic',
  layout = 'stacked',
  selectedEvent,
  activeStationCode = 'C1.MT05',
  stationAutoSelected = true,
  onSelectStation,
  onSimulateLatestReal,
  selectedVolcano,
  volcanoTelemetryOverride,
  volcanoes,
  onSelectVolcano,
  arrivalNonce = 0,
  liveSurgeEvent = null,
  onDismissLiveSurge,
  accent,
  t,
}) => {
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [bandpass, setBandpass] = useState<BandpassMode>('raw');
  const [gain, setGain] = useState<number>(2);
  const [paused, setPaused] = useState(false);
  const [colormap, setColormap] = useState<ColormapMode>(mode === 'volcanic' ? 'inferno' : 'cyan_amber');
  const [probe, setProbe] = useState<{ freqHz: number; db: number; timeOffsetS: number } | null>(null);
  const [staLtaRatio, setStaLtaRatio] = useState<number>(1.24);
  const [peakFreqHz, setPeakFreqHz] = useState<number>(2.1);

  const [streamSource, setStreamSource] = useState<'fdsn' | 'continuous'>(mode === 'seismic' ? 'fdsn' : 'continuous');
  const [realWaveform, setRealWaveform] = useState<RealWaveformResponse | null>(null);
  const [loadingFdsn, setLoadingFdsn] = useState<boolean>(false);

  const fdsnWaveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fdsnSpecCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fdsnCursorRef = useRef<number>(0);
  const fdsnSpecColsRef = useRef<number[][]>([]);

  const initialRef = useRef<ReturnType<typeof createInitialBaseline> | null>(null);
  if (!initialRef.current) {
    initialRef.current = createInitialBaseline();
  }

  const bhzRef = useRef<number[]>(initialRef.current.bhz);
  const bhnRef = useRef<number[]>(initialRef.current.bhn);
  const bheRef = useRef<number[]>(initialRef.current.bhe);
  const specColsRef = useRef<number[][]>(initialRef.current.cols);
  const markersRef = useRef<PhaseMarker[]>([]);
  const burstCountdownRef = useRef<number>(0);
  const burstTotalRef = useRef<number>(120);
  const sOnsetStepRef = useRef<number>(32);
  const packetTypeRef = useRef<PacketType>(mode === 'volcanic' ? 'volcanic_lp' : 'tectonic');
  const tickRef = useRef<number>(BUFFER_SIZE);

  const activeTelemetry = volcanoTelemetryOverride ?? selectedVolcano?.telemetry ?? null;
  const activeStation =
    CHILE_C1_STATIONS.find((s) => s.code === activeStationCode) ?? CHILE_C1_STATIONS[6];
  const stationArrival = selectedEvent
    ? computeStationArrival(activeStation, selectedEvent, stationAutoSelected)
    : null;
  const sMinusPRef = useRef<number>(stationArrival?.sMinusPSec ?? 5.0);
  useEffect(() => {
    if (stationArrival) {
      sMinusPRef.current = stationArrival.sMinusPSec;
    }
  }, [stationArrival]);

  // Fetch genuine EarthScope FDSN broadband waveform for the selected earthquake & active C1 station
  useEffect(() => {
    if (mode !== 'seismic' || !selectedEvent) {
      setRealWaveform(null);
      return;
    }
    let cancelled = false;
    setLoadingFdsn(true);
    const params = new URLSearchParams({
      lat: String(selectedEvent.lat),
      lon: String(selectedEvent.lon),
      depth: String(selectedEvent.depthKm),
      time: String(selectedEvent.time),
      mag: String(selectedEvent.magnitude),
      station: activeStation.station,
    });
    fetch(`/api/v1/seismic/waveform?${params.toString()}`)
      .then((res) => (res.ok ? (res.json() as Promise<RealWaveformResponse>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setRealWaveform(data);
        }
      })
      .catch(() => {
        if (!cancelled) setRealWaveform(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingFdsn(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, selectedEvent?.id, activeStation.station]);

  // Reset FDSN scroll cursor when new waveform arrives & auto-resume
  useEffect(() => {
    if (realWaveform?.available) {
      fdsnCursorRef.current = 0;
      setPaused(false);
    }
  }, [realWaveform?.startTimeIso, realWaveform?.station]);

  // Animate Real FDSN 3-Component Waveform (BHZ/BHN/BHE) + True STFT Spectrogram as a live-scrolling stream
  useEffect(() => {
    const zSource =
      realWaveform?.samplesZ && realWaveform.samplesZ.length > 0
        ? realWaveform.samplesZ
        : realWaveform?.samples ?? [];
    if (mode !== 'seismic' || streamSource !== 'fdsn' || !realWaveform?.available || zSource.length === 0) {
      return;
    }

    const applyFilter = (raw: number[]): number[] => {
      if (raw.length === 0) return [];
      const out: number[] = [];
      let prev = 0;
      for (let i = 0; i < raw.length; i++) {
        const x = raw[i];
        let y = x;
        if (bandpass === 'body') {
          y = x - prev * 0.72;
        } else if (bandpass === 'volcanic_lp') {
          y = 0.65 * x + 0.35 * prev;
        } else if (bandpass === 'teleseismic') {
          y = 0.22 * x + 0.78 * prev;
        }
        prev = y;
        out.push(y);
      }
      return out;
    };

    const sr = Math.max(5, realWaveform.sampleRateHz);
    const totalLen = zSource.length;
    const filteredZ = applyFilter(zSource);
    const filteredN = applyFilter(realWaveform.samplesN ?? []);
    const filteredE = applyFilter(realWaveform.samplesE ?? []);

    const hasThreeComp = filteredN.length >= 60 && filteredE.length >= 60;
    const allMags = [
      ...filteredZ.map((v) => Math.abs(v)),
      ...filteredN.map((v) => Math.abs(v)),
      ...filteredE.map((v) => Math.abs(v)),
    ];
    const maxAbs = Math.max(...allMags, 0.05);
    const windowSamples = Math.min(totalLen, Math.max(120, Math.round(sr * 24))); // 24s scrolling viewport
    const windowSec = windowSamples / sr;

    // Precompute normalized STFT columns across the real vertical (Z) trace
    const numTotalCols = 160;
    const normAll = filteredZ.map((v) => v / maxAbs);
    const allCols: Array<{ bins: number[]; peakFreqHz: number }> = [];
    for (let c = 0; c < numTotalCols; c++) {
      const endIdx = Math.floor((c / numTotalCols) * totalLen);
      const slice: number[] = [];
      for (let k = FFT_SIZE - 1; k >= 0; k--) {
        const idx = ((endIdx - k) % totalLen + totalLen) % totalLen;
        slice.push(normAll[idx]);
      }
      allCols.push(computeFftBins(slice));
    }

    let animId = 0;
    let lastTime = performance.now();

    const drawFdsnFrame = (now: number) => {
      animId = requestAnimationFrame(drawFdsnFrame);
      if (now - lastTime < 42) return;
      lastTime = now;

      if (!paused) {
        const stepSamples = Math.max(1, Math.round(sr * 0.14));
        fdsnCursorRef.current = (fdsnCursorRef.current + stepSamples) % totalLen;
      }

      const head = fdsnCursorRef.current;

      const sliceWindow = (src: number[]) => {
        if (src.length === 0) return [];
        const len = src.length;
        const win: number[] = [];
        for (let i = windowSamples - 1; i >= 0; i--) {
          const idx = ((head - i) % len + len) % len;
          win.push(src[idx]);
        }
        return win;
      };

      const visibleZ = sliceWindow(filteredZ);
      const visibleN = hasThreeComp ? sliceWindow(filteredN) : [];
      const visibleE = hasThreeComp ? sliceWindow(filteredE) : [];

      const staSlice = visibleZ.slice(-Math.max(8, Math.round(sr * 0.6)));
      const ltaSlice = visibleZ.slice(-Math.max(40, Math.round(sr * 6)));
      const sta = staSlice.reduce((a, b) => a + Math.abs(b), 0) / Math.max(1, staSlice.length);
      const lta = ltaSlice.reduce((a, b) => a + Math.abs(b), 0) / Math.max(1, ltaSlice.length);
      setStaLtaRatio(Number((sta / Math.max(0.01, lta)).toFixed(2)));

      const headColIdx = Math.floor((head / totalLen) * numTotalCols) % numTotalCols;
      const nyquist = sr / 2;
      const activeCol = allCols[headColIdx];
      if (activeCol) {
        setPeakFreqHz(Number(((activeCol.peakFreqHz / (SAMPLE_RATE / 2)) * nyquist).toFixed(2)));
      }

      const waveCanvas = fdsnWaveCanvasRef.current;
      if (waveCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = waveCanvas.clientWidth;
        const h = waveCanvas.clientHeight;
        if (w > 0 && h > 0) {
          waveCanvas.width = w * dpr;
          waveCanvas.height = h * dpr;
          const ctx = waveCanvas.getContext('2d');
          if (ctx) {
            ctx.scale(dpr, dpr);
            ctx.fillStyle = '#151C27';
            ctx.fillRect(0, 0, w, h);

            ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
            ctx.lineWidth = 1;
            const totalGridSec = Math.floor(windowSec);
            for (let sec = 0; sec <= totalGridSec; sec += 4) {
              const gx = (sec / windowSec) * w;
              ctx.beginPath();
              ctx.moveTo(gx, 0);
              ctx.lineTo(gx, h);
              ctx.stroke();
              const labelSec = Number((((head - windowSamples + sec * sr) / sr + totalLen / sr) % (totalLen / sr)).toFixed(0));
              ctx.fillStyle = '#64748B';
              ctx.font = '9px "JetBrains Mono", monospace';
              ctx.fillText(`+${labelSec}s`, gx + 3, h - 5);
            }

            const primaryColor = accent === 'amber' ? '#F59E0B' : '#22D3EE';
            const tracks = hasThreeComp
              ? [
                  { label: `${realWaveform.channel} (Vert)`, data: visibleZ, color: primaryColor },
                  { label: `${realWaveform.channelsAvailable?.[1] ?? 'BHN'} (N-S)`, data: visibleN, color: '#38BDF8' },
                  { label: `${realWaveform.channelsAvailable?.[2] ?? 'BHE'} (E-O)`, data: visibleE, color: '#A78BFA' },
                ]
              : [{ label: `${realWaveform.channel} (Vert)`, data: visibleZ, color: primaryColor }];

            const laneH = (h - 20) / tracks.length;
            tracks.forEach((tr, idx) => {
              const topY = 18 + laneH * idx;
              const midY = topY + laneH / 2;

              ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
              ctx.beginPath();
              ctx.moveTo(0, topY + laneH);
              ctx.lineTo(w, topY + laneH);
              ctx.stroke();

              ctx.fillStyle = '#94A3B8';
              ctx.font = '9px "JetBrains Mono", monospace';
              ctx.fillText(tr.label, 8, topY + 12);

              ctx.strokeStyle = tr.color;
              ctx.lineWidth = 1.3;
              ctx.beginPath();
              tr.data.forEach((v, i) => {
                const x = (i / Math.max(1, tr.data.length - 1)) * w;
                const norm = Math.max(-0.92, Math.min(0.92, (v / maxAbs) * (gain * 0.56)));
                const y = midY - norm * (laneH * 0.43);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              });
              ctx.stroke();
            });

            ctx.fillStyle = '#E2E8F0';
            ctx.font = 'bold 10px "JetBrains Mono", monospace';
            ctx.fillText(
              `${realWaveform.network}.${realWaveform.station} (${hasThreeComp ? '3C Z/N/E' : realWaveform.channel}) · PGV ${realWaveform.peakVelocityUmS} µm/s · PGA ${realWaveform.estimatedPgaG}g · EN FLUJO`,
              8,
              13,
            );

            // Moving P & S phase markers synchronized with the scrolling FDSN traces
            const drawScrollingPhase = (offsetSec: number, label: string, color: string) => {
              const targetIdx = Math.round(offsetSec * sr);
              const behind = ((head - targetIdx) % totalLen + totalLen) % totalLen;
              if (behind < 0 || behind > windowSamples) return;
              const xFrac = (windowSamples - behind) / windowSamples;
              const mx = xFrac * w;
              ctx.save();
              ctx.setLineDash([4, 3]);
              ctx.strokeStyle = color;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(mx, 18);
              ctx.lineTo(mx, h - 16);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
              const tw = ctx.measureText(label).width;
              const bx = Math.min(w - tw - 12, Math.max(4, mx + 4));
              ctx.fillRect(bx, 20, tw + 10, 16);
              ctx.fillStyle = color;
              ctx.fillText(label, bx + 5, 31);
              ctx.restore();
            };

            drawScrollingPhase(realWaveform.pArrivalOffsetSec, `P · ${selectedEvent?.region ?? ''}`, '#F59E0B');
            drawScrollingPhase(realWaveform.sArrivalOffsetSec, `S (S-P ${realWaveform.sMinusPSec}s)`, '#38BDF8');
          }
        }
      }

      const specCanvas = fdsnSpecCanvasRef.current;
      if (specCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = specCanvas.clientWidth;
        const h = specCanvas.clientHeight;
        if (w > 0 && h > 0) {
          specCanvas.width = w * dpr;
          specCanvas.height = h * dpr;
          const ctx = specCanvas.getContext('2d');
          if (ctx) {
            ctx.scale(dpr, dpr);
            ctx.fillStyle = '#151C27';
            ctx.fillRect(0, 0, w, h);

            const visibleColsCount = Math.max(24, Math.round((windowSamples / totalLen) * numTotalCols));
            const visCols: number[][] = [];
            for (let i = visibleColsCount - 1; i >= 0; i--) {
              const ci = ((headColIdx - i) % numTotalCols + numTotalCols) % numTotalCols;
              visCols.push(allCols[ci].bins);
            }
            fdsnSpecColsRef.current = visCols;

            const numBins = FFT_SIZE / 2;
            const colW = w / visCols.length;
            const rowH = h / numBins;

            visCols.forEach((bins, colIdx) => {
              const x = colIdx * colW;
              bins.forEach((val, binIdx) => {
                const y = h - (binIdx + 1) * rowH;
                const [r, g, b] = colormapRGB(val, colormap);
                ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
                ctx.fillRect(x, y, Math.ceil(colW) + 0.5, Math.ceil(rowH) + 0.5);
              });
            });

            ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
            ctx.font = '10px "JetBrains Mono", monospace';
            [0.2, 0.4, 0.6, 0.8].forEach((frac) => {
              const freq = Number((frac * nyquist).toFixed(1));
              const y = h - frac * h;
              ctx.strokeStyle = 'rgba(255,255,255,0.14)';
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(w, y);
              ctx.stroke();
              ctx.fillText(`${freq} Hz`, 6, y - 3);
            });
          }
        }
      }
    };

    animId = requestAnimationFrame(drawFdsnFrame);
    return () => cancelAnimationFrame(animId);
  }, [mode, streamSource, realWaveform, paused, bandpass, gain, colormap, accent, selectedEvent]);

  const injectImmediateTectonicArrival = useCallback(
    (ev: SeismicEvent | null, customSMinusPSec?: number) => {
      const mag = ev ? ev.magnitude : 4.4;
      const depth = ev ? ev.depthKm : 35;
      const magFactor = Math.max(0.75, (mag - 2.1) * 0.9);
      const sMinusP = customSMinusPSec ?? sMinusPRef.current ?? (depth < 45 ? 3.2 : 6.0);
      const sLagSamples = Math.min(
        BUFFER_SIZE - 90,
        Math.max(16, Math.round(sMinusP <= 6.2 ? sMinusP * SAMPLE_RATE : 6.2 * SAMPLE_RATE + (sMinusP - 6.2) * 8)),
      );

      packetTypeRef.current = 'tectonic';
      burstTotalRef.current = Math.max(135, sLagSamples + 95);
      sOnsetStepRef.current = sLagSamples;

      // Seed an immediate visible P-wave onset pulse into the right edge (0 ms latency)
      const pSeedSamples = 14;
      markersRef.current.push({
        pos: BUFFER_SIZE - pSeedSamples,
        label: ev ? `P · ${activeStation.code} · M${ev.magnitude.toFixed(1)}` : `P · ${activeStation.code}`,
        sublabel: ev ? `${ev.region} · ${ev.place}` : undefined,
        color: '#F59E0B',
      });

      for (let p = 0; p < pSeedSamples; p++) {
        tickRef.current += 1;
        const timeSec = tickRef.current / SAMPLE_RATE;
        const env = Math.sin(((p + 1) / pSeedSamples) * (Math.PI * 0.65));
        const z = env * magFactor * 0.86 * Math.sin(2 * Math.PI * 9.8 * timeSec) + (Math.random() - 0.5) * 0.1;
        const n = env * magFactor * 0.36 * Math.sin(2 * Math.PI * 8.9 * timeSec) + (Math.random() - 0.5) * 0.1;
        const e = env * magFactor * 0.32 * Math.cos(2 * Math.PI * 9.2 * timeSec) + (Math.random() - 0.5) * 0.1;

        bhzRef.current.push(z);
        bhnRef.current.push(n);
        bheRef.current.push(e);
        bhzRef.current.shift();
        bhnRef.current.shift();
        bheRef.current.shift();
      }

      // Update markers positions & push immediate spectrogram columns so P-wave shows up immediately
      markersRef.current = markersRef.current
        .map((m) => (m.pos === BUFFER_SIZE - pSeedSamples ? m : { ...m, pos: m.pos - pSeedSamples }))
        .filter((m) => m.pos >= 0);

      for (let colStep = 0; colStep < 4; colStep++) {
        const { bins, peakFreqHz: nextPeak } = computeFftBins(bhzRef.current.slice(-FFT_SIZE));
        specColsRef.current.push(bins);
        if (specColsRef.current.length > SPEC_COLS) specColsRef.current.shift();
        setPeakFreqHz(nextPeak);
      }

      burstCountdownRef.current = burstTotalRef.current - pSeedSamples;
    },
    [activeStation.code],
  );

  // Auto-switch to 0ms Monitor 50 Hz and resume stream whenever a brand-new live earthquake surges
  useEffect(() => {
    if (mode === 'seismic' && liveSurgeEvent) {
      setStreamSource('continuous');
      setPaused(false);
    }
  }, [mode, liveSurgeEvent]);

  // Trigger seismic trace arrival immediately whenever a new earthquake surges, is selected, or active station changes
  useEffect(() => {
    if (mode === 'seismic' && selectedEvent) {
      injectImmediateTectonicArrival(selectedEvent, stationArrival?.sMinusPSec);
    }
  }, [mode, selectedEvent, activeStation.code, arrivalNonce, injectImmediateTectonicArrival, stationArrival?.sMinusPSec]);

  useEffect(() => {
    if (mode === 'volcanic' && selectedVolcano?.id) {
      packetTypeRef.current = 'volcanic_lp';
      burstTotalRef.current = 110;
      burstCountdownRef.current = 95;
      markersRef.current.push({
        pos: BUFFER_SIZE - 2,
        label: `LP · ${selectedVolcano.stationCode}`,
        color: '#F59E0B',
      });
    }
  }, [mode, selectedVolcano?.id, selectedVolcano?.stationCode]);

  const triggerPacket = (kind: PacketType) => {
    setPaused(false);
    if (kind === 'tectonic') {
      injectImmediateTectonicArrival(selectedEvent);
      return;
    }
    packetTypeRef.current = kind;
    burstTotalRef.current = kind === 'volcanic_tremor' ? 160 : 110;
    burstCountdownRef.current = burstTotalRef.current;
    markersRef.current.push({
      pos: BUFFER_SIZE - 2,
      label: kind === 'volcanic_lp' ? 'LP' : kind === 'volcanic_vt' ? 'VT' : 'Tremor',
      color: kind === 'volcanic_vt' ? '#FB7185' : '#F59E0B',
    });
  };

  useEffect(() => {
    let animId = 0;
    let lastTime = performance.now();

    const stepSimulation = (now: number) => {
      animId = requestAnimationFrame(stepSimulation);
      if (paused) return;
      if (now - lastTime < 38) return;
      lastTime = now;

      const magFactor =
        mode === 'seismic' && selectedEvent ? Math.max(0.75, (selectedEvent.magnitude - 2.1) * 0.9) : 1.0;
      const depthKm = selectedEvent ? selectedEvent.depthKm : 35;
      const tremorFreq = activeTelemetry ? activeTelemetry.harmonicTremorHz : 1.9;
      const rsamScale = activeTelemetry ? Math.min(2.6, Math.max(0.35, activeTelemetry.rsam / 95)) : 0.8;
      const lpVtRatio = activeTelemetry ? activeTelemetry.lpVtRatio : 1.5;

      const samplesPerFrame = 2;

      for (let s = 0; s < samplesPerFrame; s++) {
        tickRef.current += 1;
        const n = tickRef.current;
        const timeSec = n / SAMPLE_RATE;

        // Microseism + continuous harmonic volcanic tremor + integer overtones (2*f0, 3*f0)
        const harmonicBase =
          0.11 * rsamScale * Math.sin(2 * Math.PI * tremorFreq * timeSec + 0.35 * Math.sin(timeSec * 0.6)) +
          (mode === 'volcanic'
            ? 0.055 * rsamScale * Math.sin(2 * Math.PI * (tremorFreq * 2) * timeSec + 0.7) +
              0.028 * rsamScale * Math.sin(2 * Math.PI * (tremorFreq * 3) * timeSec)
            : 0);

        let rawZ =
          0.1 * Math.sin(2 * Math.PI * 0.32 * timeSec) +
          harmonicBase +
          (Math.random() - 0.5) * (0.12 + (mode === 'volcanic' ? 0.03 * rsamScale : 0));

        let rawN =
          0.08 * Math.cos(2 * Math.PI * 0.28 * timeSec) +
          harmonicBase * 0.85 +
          (Math.random() - 0.5) * 0.12;

        let rawE =
          0.08 * Math.sin(2 * Math.PI * 0.35 * timeSec + 0.8) +
          harmonicBase * 0.8 +
          (Math.random() - 0.5) * 0.12;

        // Spontaneous micro-LP pulses proportional to LP/VT ratio in volcanic mode
        if (mode === 'volcanic' && burstCountdownRef.current === 0 && Math.random() < 0.004 * Math.min(3, lpVtRatio)) {
          packetTypeRef.current = lpVtRatio >= 1.5 ? 'volcanic_lp' : 'volcanic_vt';
          burstTotalRef.current = 70;
          burstCountdownRef.current = 70;
        }

        if (burstCountdownRef.current > 0) {
          const pType = packetTypeRef.current;
          const total = burstTotalRef.current;
          if (pType === 'tectonic') {
            const progress = total - burstCountdownRef.current;
            const sOnset = sOnsetStepRef.current;
            if (progress === sOnset) {
              markersRef.current.push({
                pos: BUFFER_SIZE - 1,
                label: `S (S-P ${sMinusPRef.current.toFixed(1)}s)`,
                color: '#38BDF8',
              });
            }
            if (progress < sOnset) {
              const pFreq = depthKm < 45 ? 10.6 : 8.4;
              const env = Math.sin((progress / sOnset) * Math.PI);
              rawZ += env * magFactor * 0.84 * Math.sin(2 * Math.PI * pFreq * timeSec);
              rawN += env * magFactor * 0.35 * Math.sin(2 * Math.PI * (pFreq - 0.7) * timeSec);
              rawE += env * magFactor * 0.31 * Math.cos(2 * Math.PI * (pFreq - 0.4) * timeSec);
            } else {
              const sProg = progress - sOnset;
              const decay = depthKm < 45 ? 0.031 : 0.04;
              const env = Math.exp(-sProg * decay);
              const sFreq = depthKm < 45 ? 1.85 : 2.6;
              rawZ += env * magFactor * 0.72 * Math.sin(2 * Math.PI * (sFreq + 0.5) * timeSec);
              rawN += env * magFactor * 1.24 * Math.sin(2 * Math.PI * sFreq * timeSec + 0.5);
              rawE += env * magFactor * 1.15 * Math.cos(2 * Math.PI * (sFreq - 0.25) * timeSec);
            }
          } else if (pType === 'volcanic_lp') {
            const u = (total - burstCountdownRef.current) / total;
            const env = Math.sin(u * Math.PI) * Math.exp(-u * 1.1) * 1.45 * rsamScale;
            rawZ += env * (0.55 * Math.sin(2 * Math.PI * tremorFreq * timeSec) + 0.35 * Math.sin(2 * Math.PI * 2.75 * timeSec));
            rawN += env * 0.45 * Math.cos(2 * Math.PI * 1.9 * timeSec);
            rawE += env * 0.42 * Math.sin(2 * Math.PI * 2.2 * timeSec);
          } else if (pType === 'volcanic_vt') {
            const progress = total - burstCountdownRef.current;
            const env = progress < 18 ? progress / 18 : Math.exp(-(progress - 18) * 0.055);
            rawZ += env * 0.9 * Math.sin(2 * Math.PI * 11.4 * timeSec);
            rawN += env * 0.85 * Math.sin(2 * Math.PI * 9.2 * timeSec + 0.4);
            rawE += env * 0.82 * Math.cos(2 * Math.PI * 12.8 * timeSec);
          } else if (pType === 'volcanic_tremor') {
            const glide = tremorFreq + 0.35 * Math.sin(timeSec * 0.9);
            const env = 0.72 * rsamScale;
            rawZ +=
              env *
              (0.65 * Math.sin(2 * Math.PI * glide * timeSec) +
                0.38 * Math.sin(2 * Math.PI * (glide * 2) * timeSec) +
                0.22 * Math.sin(2 * Math.PI * (glide * 3) * timeSec));
            rawN += env * 0.55 * Math.cos(2 * Math.PI * glide * timeSec);
            rawE += env * 0.52 * Math.sin(2 * Math.PI * (glide * 2) * timeSec);
          }
          burstCountdownRef.current -= 1;
        }

        let filteredZ = rawZ;
        let filteredN = rawN;
        let filteredE = rawE;
        if (bandpass === 'body') {
          filteredZ = rawZ - 0.08 * Math.sin(2 * Math.PI * 0.32 * timeSec);
          filteredN = rawN - 0.07 * Math.cos(2 * Math.PI * 0.28 * timeSec);
          filteredE = rawE - 0.07 * Math.sin(2 * Math.PI * 0.35 * timeSec);
        } else if (bandpass === 'volcanic_lp') {
          filteredZ = 0.7 * rawZ + 0.3 * (bhzRef.current[bhzRef.current.length - 1] || 0);
          filteredN = 0.7 * rawN + 0.3 * (bhnRef.current[bhnRef.current.length - 1] || 0);
          filteredE = 0.7 * rawE + 0.3 * (bheRef.current[bheRef.current.length - 1] || 0);
        } else if (bandpass === 'teleseismic') {
          filteredZ = 0.25 * rawZ + 0.75 * (bhzRef.current[bhzRef.current.length - 1] || 0);
          filteredN = 0.25 * rawN + 0.75 * (bhnRef.current[bhnRef.current.length - 1] || 0);
          filteredE = 0.25 * rawE + 0.75 * (bheRef.current[bheRef.current.length - 1] || 0);
        }

        bhzRef.current.push(filteredZ);
        bhnRef.current.push(filteredN);
        bheRef.current.push(filteredE);
        if (bhzRef.current.length > BUFFER_SIZE) bhzRef.current.shift();
        if (bhnRef.current.length > BUFFER_SIZE) bhnRef.current.shift();
        if (bheRef.current.length > BUFFER_SIZE) bheRef.current.shift();
      }

      // Advance phase markers in sync with rolling buffer
      markersRef.current = markersRef.current
        .map((m) => ({ ...m, pos: m.pos - samplesPerFrame }))
        .filter((m) => m.pos >= 0);

      const zArr = bhzRef.current;
      const staWindow = zArr.slice(-15);
      const ltaWindow = zArr.slice(-180);
      const sta = staWindow.reduce((a, b) => a + Math.abs(b), 0) / Math.max(1, staWindow.length);
      const lta = ltaWindow.reduce((a, b) => a + Math.abs(b), 0) / Math.max(1, ltaWindow.length);
      setStaLtaRatio(Number((sta / Math.max(0.02, lta)).toFixed(2)));

      const { bins, peakFreqHz: nextPeak } = computeFftBins(zArr.slice(-FFT_SIZE));
      setPeakFreqHz(nextPeak);

      specColsRef.current.push(bins);
      if (specColsRef.current.length > SPEC_COLS) specColsRef.current.shift();

      drawCanvases();
    };

    const drawCanvases = () => {
      const waveCanvas = waveCanvasRef.current;
      const specCanvas = specCanvasRef.current;
      if (waveCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = waveCanvas.clientWidth;
        const h = waveCanvas.clientHeight;
        if (w > 0 && h > 0) {
          waveCanvas.width = w * dpr;
          waveCanvas.height = h * dpr;
          const ctx = waveCanvas.getContext('2d');
          if (ctx) {
            ctx.scale(dpr, dpr);
            ctx.fillStyle = '#151C27';
            ctx.fillRect(0, 0, w, h);

            ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
            ctx.lineWidth = 1;
            for (let gx = 0; gx < w; gx += w / 9) {
              ctx.beginPath();
              ctx.moveTo(gx, 0);
              ctx.lineTo(gx, h);
              ctx.stroke();
            }

            const primaryColor =
              mode === 'volcanic' ? '#F59E0B' : accent === 'amber' ? '#F59E0B' : '#06B6D4';

            const channels = [
              { label: 'BHZ (Vert)', data: bhzRef.current, color: primaryColor },
              { label: 'BHN (N-S)', data: bhnRef.current, color: '#38BDF8' },
              { label: 'BHE (E-W)', data: bheRef.current, color: '#A78BFA' },
            ];

            const laneH = h / 3;
            channels.forEach((ch, idx) => {
              const midY = laneH * idx + laneH / 2;
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
              ctx.beginPath();
              ctx.moveTo(0, laneH * (idx + 1));
              ctx.lineTo(w, laneH * (idx + 1));
              ctx.stroke();

              ctx.fillStyle = '#94A3B8';
              ctx.font = '10px "JetBrains Mono", monospace';
              ctx.fillText(ch.label, 8, laneH * idx + 14);

              ctx.strokeStyle = ch.color;
              ctx.lineWidth = 1.35;
              ctx.beginPath();
              ch.data.forEach((val, i) => {
                const x = (i / (BUFFER_SIZE - 1)) * w;
                const clamped = Math.max(-0.92, Math.min(0.92, val * gain * 0.55));
                const y = midY - clamped * (laneH * 0.44);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              });
              ctx.stroke();
            });

            // Phase arrival markers (P & S waves with earthquake location, name & magnitude)
            markersRef.current.forEach((m) => {
              const mx = (m.pos / (BUFFER_SIZE - 1)) * w;
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = m.color;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.moveTo(mx, 0);
              ctx.lineTo(mx, h);
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.font = 'bold 10px "JetBrains Mono", monospace';
              const textW = ctx.measureText(m.label).width;
              const subText = m.sublabel ? m.sublabel.slice(0, 32) : '';
              const subW = subText ? ctx.measureText(subText).width : 0;
              const boxW = Math.max(textW, subW) + 10;
              const boxH = subText ? 28 : 16;
              const bx = Math.min(w - boxW - 4, Math.max(4, mx + 4));

              ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
              ctx.fillRect(bx, 4, boxW, boxH);
              ctx.fillStyle = m.color;
              ctx.fillText(m.label, bx + 5, 15);
              if (subText) {
                ctx.font = '9px "IBM Plex Sans", sans-serif';
                ctx.fillStyle = '#E2E8F0';
                ctx.fillText(subText, bx + 5, 27);
              }
              ctx.restore();
            });
          }
        }
      }

      if (specCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = specCanvas.clientWidth;
        const h = specCanvas.clientHeight;
        if (w > 0 && h > 0) {
          specCanvas.width = w * dpr;
          specCanvas.height = h * dpr;
          const ctx = specCanvas.getContext('2d');
          if (ctx) {
            ctx.scale(dpr, dpr);
            ctx.fillStyle = '#151C27';
            ctx.fillRect(0, 0, w, h);

            const cols = specColsRef.current;
            const numBins = FFT_SIZE / 2;
            const colWidth = w / Math.max(1, SPEC_COLS);
            const rowHeight = h / numBins;

            cols.forEach((bins, colIdx) => {
              const x = colIdx * colWidth;
              bins.forEach((val, binIdx) => {
                const y = h - (binIdx + 1) * rowHeight;
                const [r, g, b] = colormapRGB(val, colormap);
                ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
                ctx.fillRect(x, y, Math.ceil(colWidth) + 0.5, Math.ceil(rowHeight) + 0.5);
              });
            });

            ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
            ctx.font = '10px "JetBrains Mono", monospace';
            [5, 10, 15, 20].forEach((freq) => {
              const y = h - (freq / 25) * h;
              ctx.strokeStyle = 'rgba(255,255,255,0.12)';
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(w, y);
              ctx.stroke();
              ctx.fillText(`${freq} Hz`, 6, y - 3);
            });

            // Aligned phase markers on Spectrogram
            markersRef.current.forEach((m) => {
              const mx = (m.pos / (BUFFER_SIZE - 1)) * w;
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = '#FFFFFF';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(mx, 0);
              ctx.lineTo(mx, h);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.font = 'bold 10px "JetBrains Mono", monospace';
              const textW = ctx.measureText(m.label).width;
              const bx = Math.min(w - textW - 14, Math.max(4, mx + 4));
              ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
              ctx.fillRect(bx, 4, textW + 10, 16);
              ctx.fillStyle = m.color;
              ctx.fillText(m.label, bx + 5, 15);
              ctx.restore();
            });
          }
        }
      }
    };

    animId = requestAnimationFrame(stepSimulation);
    return () => cancelAnimationFrame(animId);
  }, [mode, paused, bandpass, gain, colormap, selectedEvent, activeTelemetry, accent]);

  const panelGridClass = layout === 'split' ? 'grid grid-cols-1 lg:grid-cols-2 gap-4' : 'space-y-4';
  const waveHeightClass = layout === 'split' ? 'h-[210px]' : 'h-[220px]';
  const specHeightClass = layout === 'split' ? 'h-[210px]' : 'h-[190px]';

  return (
    <div className="space-y-3">
      {/* Live In-Situ Surge Indicator */}
      {liveSurgeEvent && (
        <div className="bg-amber-500/20 border border-amber-600/50 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-amber-950">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Radio className="w-4 h-4 text-amber-700 shrink-0" />
              Sismo Detectado In-Situ ({activeStation.code}):
            </span>
            <span className="font-mono tabular-nums font-bold text-rose-800">
              M {liveSurgeEvent.magnitude.toFixed(1)}
            </span>
            <span className="text-amber-800">·</span>
            <span>
              <strong>Ref.:</strong> {liveSurgeEvent.place} ({liveSurgeEvent.region})
            </span>
            <span className="text-amber-800">·</span>
            <span className="font-mono tabular-nums text-slate-900">
              Prof. {liveSurgeEvent.depthKm} km · {formatChileLocalTime(liveSurgeEvent.time)}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {mode === 'seismic' && streamSource === 'continuous' && (
              <button
                type="button"
                onClick={() => setStreamSource('fdsn')}
                className="text-cyan-900 hover:text-slate-950 font-semibold underline text-xs whitespace-nowrap"
              >
                Ver traza FDSN Real →
              </button>
            )}
            {onDismissLiveSurge && (
              <button
                type="button"
                onClick={onDismissLiveSurge}
                className="text-amber-900 hover:text-slate-950 font-semibold underline text-xs whitespace-nowrap shrink-0"
              >
                Aceptar
              </button>
            )}
          </div>
        </div>
      )}

      {/* Active C1 Station & Hypocentral S-P Readout Strip */}
      {mode === 'seismic' && selectedEvent && stationArrival && (
        <div className="bg-[#E0E5EE] border border-slate-300/90 rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-slate-800 tabular-nums">
            <span className="font-bold text-cyan-800">
              {stationArrival.station.code} · {stationArrival.station.city} ({stationArrival.station.region})
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-700">{stationArrival.station.sensor}</span>
            <span className="text-slate-400">·</span>
            <span className={stationArrival.autoSelected ? 'text-emerald-800 font-semibold' : 'text-slate-600'}>
              {stationArrival.autoSelected ? 'Auto-cercanía FDSN' : 'Selección manual'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-800">
            <span>
              D<sub>epi</sub>: <strong>{stationArrival.epicentralKm} km</strong>
            </span>
            <span className="text-slate-400">·</span>
            <span>
              D<sub>hipo</sub>: <strong>{stationArrival.hypocentralKm} km</strong>
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-amber-800 font-bold">
              S − P = {stationArrival.sMinusPSec.toFixed(2)} s
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-700">{formatChileLocalTime(selectedEvent.time)}</span>
          </div>
        </div>
      )}

      {/* Control Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {mode === 'seismic' && (
            <div className="flex items-center gap-2">
              <span className="text-slate-600 font-medium">Estación C1:</span>
              <select
                aria-label="Seleccionar estación sísmica nacional C1"
                value={activeStation.code}
                onChange={(e) => onSelectStation?.(e.target.value)}
                className="bg-slate-50 border border-slate-300 rounded px-2.5 py-1 text-slate-900 font-mono text-xs font-medium focus:outline-none focus:border-cyan-600 max-w-[270px]"
              >
                {CHILE_C1_STATIONS.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.code} · {st.city} ({st.sensor})
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'volcanic' && volcanoes && onSelectVolcano && (
            <div className="flex items-center gap-2">
              <span className="text-slate-600 font-medium">Volcán:</span>
              <select
                aria-label="Seleccionar volcán"
                value={selectedVolcano?.id ?? ''}
                onChange={(e) => onSelectVolcano(e.target.value)}
                className="bg-slate-50 border border-slate-300 rounded px-2.5 py-1 text-slate-900 font-mono text-xs font-medium focus:outline-none focus:border-cyan-600"
              >
                {volcanoes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {`${v.name} · ${v.stationCode} (${v.alertLevel})`}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-slate-600">{t.filterBand}:</span>
            <select
              value={bandpass}
              onChange={(e) => setBandpass(e.target.value as BandpassMode)}
              className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-slate-900 font-mono text-xs focus:outline-none focus:border-cyan-600"
            >
              <option value="raw">Raw (0–25 Hz)</option>
              <option value="body">Ondas P/S (1–12 Hz)</option>
              <option value="volcanic_lp">LP Volcánico (0.5–4 Hz)</option>
              <option value="teleseismic">Telesísmico (0.05–1 Hz)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-600">{t.gainLabel}:</span>
            {[1, 2, 5].map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGain(g)}
                className={`px-2 py-1 rounded text-xs font-mono border transition-colors ${
                  gain === g
                    ? 'bg-cyan-600/15 border-cyan-600/60 text-cyan-800 font-semibold'
                    : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-950'
                }`}
              >
                {g}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 font-mono tabular-nums text-slate-700">
            <span>STA/LTA:</span>
            <span className={staLtaRatio >= 2.5 ? 'text-rose-700 font-semibold' : 'text-cyan-700 font-semibold'}>
              {staLtaRatio.toFixed(2)}
            </span>
            <span className="text-slate-400">·</span>
            <span>f₀: {peakFreqHz.toFixed(2)} Hz</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'seismic' && (
            <div className="flex items-center bg-slate-200/80 border border-slate-300 rounded p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setStreamSource('fdsn')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  streamSource === 'fdsn'
                    ? 'bg-cyan-700 text-white font-semibold'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                Registro Real FDSN
              </button>
              <button
                type="button"
                onClick={() => setStreamSource('continuous')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  streamSource === 'continuous'
                    ? 'bg-cyan-700 text-white font-semibold'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                Monitor 50 Hz
              </button>
            </div>
          )}

          {mode === 'volcanic' ? (
            <>
              <button
                type="button"
                onClick={() => triggerPacket('volcanic_lp')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-500/15 text-amber-800 border border-amber-600/45 rounded hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5" />
                Sismo LP
              </button>
              <button
                type="button"
                onClick={() => triggerPacket('volcanic_tremor')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-orange-500/15 text-orange-800 border border-orange-600/45 rounded hover:bg-orange-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Flame className="w-3.5 h-3.5" />
                Tremor Armónico
              </button>
              <button
                type="button"
                onClick={() => triggerPacket('volcanic_vt')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-rose-500/15 text-rose-800 border border-rose-600/45 rounded hover:bg-rose-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Activity className="w-3.5 h-3.5" />
                Sismo VT
              </button>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {onSimulateLatestReal && (
                <button
                  type="button"
                  onClick={() => {
                    setStreamSource('continuous');
                    setPaused(false);
                    onSimulateLatestReal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 text-white rounded hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0 shadow-sm"
                >
                  <Radio className="w-3.5 h-3.5" />
                  Simular último sismo real
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStreamSource('continuous');
                  triggerPacket('tectonic');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/15 text-amber-800 border border-amber-600/45 rounded hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5" />
                {t.injectWave}
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-50 text-slate-800 border border-slate-300 rounded hover:bg-white transition-colors whitespace-nowrap shrink-0"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? t.resumeStream : t.pauseStream}
          </button>
        </div>
      </div>

      {/* Real EarthScope FDSN Station Metadata Strip */}
      {mode === 'seismic' && streamSource === 'fdsn' && (
        <div className="bg-[#E0E5EE] border border-slate-300/90 rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          {loadingFdsn ? (
            <span className="font-mono text-cyan-800">
              Consultando estación CSN / EarthScope FDSN más cercana al epicentro...
            </span>
          ) : realWaveform?.available ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-800 font-mono">
              <span className="font-bold text-emerald-800">
                TRAZA REAL FDSN · {realWaveform.network}.{realWaveform.station} (
                {realWaveform.channelsAvailable?.length > 1 ? '3C Z/N/E' : realWaveform.channel})
              </span>
              <span className="text-slate-400">·</span>
              <span>{realWaveform.siteName} ({realWaveform.distanceKm} km)</span>
              <span className="text-slate-400">·</span>
              <span>S-P: <strong>{realWaveform.sMinusPSec}s</strong></span>
              <span className="text-slate-400">·</span>
              <span>PGA est.: <strong>{realWaveform.estimatedPgaG}g</strong></span>
              {realWaveform.hvRatio && (
                <>
                  <span className="text-slate-400">·</span>
                  <span className="text-cyan-900">
                    Nakamura H/V: <strong>f₀ sitio {realWaveform.hvRatio.siteFreqHz} Hz</strong> ({realWaveform.hvRatio.peakAmplification}x)
                  </span>
                </>
              )}
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">{realWaveform.instrument}</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <span className="text-slate-700 font-mono">
                {realWaveform?.note ?? 'Estación FDSN sin cobertura para este sismo.'} Mostrando monitor continuo 50 Hz.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Seismograph & Spectrogram Canvases (Stacked or Side-by-Side In-Situ) */}
      <div className={panelGridClass}>
        {/* 3-Component or Real FDSN Seismograph */}
        <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-slate-300/90">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 min-w-0">
              {mode === 'volcanic' ? (
                <Flame className="w-4 h-4 text-amber-700 shrink-0" />
              ) : (
                <Activity className="w-4 h-4 text-cyan-700 shrink-0" />
              )}
              <span className="truncate">
                {mode === 'volcanic'
                  ? `Sismógrafo Volcánico 3 Componentes — ${selectedVolcano?.name ?? 'OVDAS'}`
                  : streamSource === 'fdsn' && realWaveform?.available
                  ? `Sismograma Real FDSN (${realWaveform.network}.${realWaveform.station} · ${selectedEvent?.region ?? ''})`
                  : t.seismographTitle}
              </span>
            </div>
            <span className="text-xs font-mono text-slate-600 tabular-nums whitespace-nowrap shrink-0">
              {mode === 'seismic' && streamSource === 'fdsn' && realWaveform?.available
                ? `${realWaveform.network}.${realWaveform.station} · ${realWaveform.sampleRateHz} Hz · M ${selectedEvent?.magnitude.toFixed(1) ?? '-'}`
                : mode === 'seismic' && selectedEvent
                ? `${activeStation.code} · M ${selectedEvent.magnitude.toFixed(1)} · 50 Hz`
                : `${selectedVolcano ? `Estación ${selectedVolcano.stationCode}` : 'Red CSN-CL'} · ${
                    activeTelemetry && mode === 'volcanic' ? `RSAM ${Math.round(activeTelemetry.rsam)} nm/s · ` : ''
                  }50 Hz`}
            </span>
          </div>
          <div className={waveHeightClass}>
            {mode === 'seismic' && streamSource === 'fdsn' && realWaveform?.available ? (
              <canvas ref={fdsnWaveCanvasRef} className="w-full h-full block" />
            ) : (
              <canvas ref={waveCanvasRef} className="w-full h-full block" />
            )}
          </div>
        </div>

        {/* STFT Spectrogram Waterfall */}
        <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-300/90">
            <span className="text-sm font-semibold text-slate-900 truncate">
              {mode === 'volcanic'
                ? layout === 'split'
                  ? 'Espectrograma Volcánico STFT (0–25 Hz)'
                  : 'Espectrograma Volcánico STFT (Armónicos · LP · VT, 0–25 Hz)'
                : t.spectrogramTitle}
            </span>
            <div className="flex items-center gap-2 text-xs shrink-0">
              <select
                value={colormap}
                onChange={(e) => setColormap(e.target.value as ColormapMode)}
                className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-slate-800 font-mono text-xs"
              >
                <option value="cyan_amber">Escala Cyan-Ámbar</option>
                <option value="inferno">Escala Inferno</option>
                <option value="viridis">Escala Viridis</option>
              </select>
              {probe && (
                <span className="font-mono tabular-nums text-cyan-700 font-semibold">
                  {probe.freqHz.toFixed(1)} Hz · {probe.db.toFixed(1)} dB
                </span>
              )}
            </div>
          </div>
          <div className={`relative ${specHeightClass}`}>
            {mode === 'seismic' && streamSource === 'fdsn' && realWaveform?.available ? (
              <canvas
                ref={fdsnSpecCanvasRef}
                onMouseMove={(e) => {
                  const canvas = fdsnSpecCanvasRef.current;
                  if (!canvas || fdsnSpecColsRef.current.length === 0) return;
                  const rect = canvas.getBoundingClientRect();
                  const y = e.clientY - rect.top;
                  const nyquist = Math.max(2.5, realWaveform.sampleRateHz / 2);
                  const freqHz = Math.max(0, Math.min(nyquist, (1 - y / rect.height) * nyquist));
                  const cols = fdsnSpecColsRef.current;
                  const colIdx = Math.min(
                    cols.length - 1,
                    Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * cols.length)),
                  );
                  const binIdx = Math.min(63, Math.max(0, Math.floor((freqHz / nyquist) * 64)));
                  const norm = cols[colIdx]?.[binIdx] ?? 0;
                  const db = -52 + norm * 48;
                  setProbe({
                    freqHz,
                    db,
                    timeOffsetS: Number((((rect.width - (e.clientX - rect.left)) / rect.width) * 24).toFixed(1)),
                  });
                }}
                onMouseLeave={() => setProbe(null)}
                className="w-full h-full cursor-crosshair block"
              />
            ) : (
              <canvas
                ref={specCanvasRef}
                onMouseMove={(e) => {
                  const canvas = specCanvasRef.current;
                  if (!canvas) return;
                  const rect = canvas.getBoundingClientRect();
                  const y = e.clientY - rect.top;
                  const freqHz = Math.max(0, Math.min(25, (1 - y / rect.height) * 25));
                  const colIdx = Math.min(
                    specColsRef.current.length - 1,
                    Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * specColsRef.current.length)),
                  );
                  const binIdx = Math.min(63, Math.max(0, Math.floor((freqHz / 25) * 64)));
                  const norm = specColsRef.current[colIdx]?.[binIdx] ?? 0;
                  const db = -52 + norm * 48;
                  setProbe({
                    freqHz,
                    db,
                    timeOffsetS: Number((((rect.width - (e.clientX - rect.left)) / rect.width) * 9).toFixed(1)),
                  });
                }}
                onMouseLeave={() => setProbe(null)}
                className="w-full h-full cursor-crosshair block"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
