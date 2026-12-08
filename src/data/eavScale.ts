import type { AlertLevel } from '../types/geophysics.ts';

export interface EavLevelDefinition {
  level: AlertLevel;
  code: string;
  rank: number;
  title: string;
  timeframe: string;
  criteria: string;
  exclusionRadiusKm: number;
  colorHex: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  glyph: string;
}

export const EAV_LEVELS: EavLevelDefinition[] = [
  {
    level: 'EAV 0',
    code: 'EAV 0',
    rank: 0,
    title: 'Estado Base',
    timeframe: 'Sin erupción probable',
    criteria: 'Parámetros instrumentales sísmicos, geodésicos y geoquímicos dentro de su línea base normal.',
    exclusionRadiusKm: 0.5,
    colorHex: '#059669',
    textClass: 'text-emerald-700',
    bgClass: 'bg-emerald-500/15',
    borderClass: 'border-emerald-600/50',
    glyph: '●',
  },
  {
    level: 'EAV 1',
    code: 'EAV 1',
    rank: 1,
    title: 'Inestabilidad Menor',
    timeframe: 'Sin indicios de erupción inminente',
    criteria: 'Variaciones leves sobre el comportamiento base (sismicidad moderada, desgasificación o lago de lava activo).',
    exclusionRadiusKm: 1.0,
    colorHex: '#0284C7',
    textClass: 'text-sky-700',
    bgClass: 'bg-sky-500/15',
    borderClass: 'border-sky-600/50',
    glyph: '◐',
  },
  {
    level: 'EAV 2',
    code: 'EAV 2',
    rank: 2,
    title: 'Inestabilidad Mayor',
    timeframe: 'Potencial evolutivo hacia erupción',
    criteria: 'Aumento sostenido y significativo de sismicidad VT/LP, deformación cortical y anomalías térmicas o de SO₂.',
    exclusionRadiusKm: 3.0,
    colorHex: '#D97706',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-500/15',
    borderClass: 'border-amber-600/50',
    glyph: '◆',
  },
  {
    level: 'EAV 3',
    code: 'EAV 3',
    rank: 3,
    title: 'Erupción Menor',
    timeframe: 'Erupción acotada al área cratérica',
    criteria: 'Proceso eruptivo de baja magnitud cuyos impactos permanecen confinados al cráter y su entorno inmediato.',
    exclusionRadiusKm: 5.0,
    colorHex: '#EA580C',
    textClass: 'text-orange-700',
    bgClass: 'bg-orange-500/15',
    borderClass: 'border-orange-600/50',
    glyph: '▲',
  },
  {
    level: 'EAV 4',
    code: 'EAV 4',
    rank: 4,
    title: 'Erupción Moderada',
    timeframe: 'Alcance hacia zonas próximas',
    criteria: 'Actividad eruptiva intermedia con proyección de balísticos, caída de tefra y lahares en zonas proximales.',
    exclusionRadiusKm: 8.0,
    colorHex: '#E11D48',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-500/15',
    borderClass: 'border-rose-600/50',
    glyph: '▼',
  },
  {
    level: 'EAV 5',
    code: 'EAV 5',
    rank: 5,
    title: 'Erupción Mayor',
    timeframe: 'Alto impacto regional y distal',
    criteria: 'Erupción de gran magnitud con columnas eruptivas sostenidas, flujos piroclásticos y lahares distales.',
    exclusionRadiusKm: 15.0,
    colorHex: '#991B1B',
    textClass: 'text-red-900',
    bgClass: 'bg-red-700/15',
    borderClass: 'border-red-800/55',
    glyph: '✖',
  },
];

export const EAV_BY_LEVEL: Record<AlertLevel, EavLevelDefinition> = {
  'EAV 0': EAV_LEVELS[0],
  'EAV 1': EAV_LEVELS[1],
  'EAV 2': EAV_LEVELS[2],
  'EAV 3': EAV_LEVELS[3],
  'EAV 4': EAV_LEVELS[4],
  'EAV 5': EAV_LEVELS[5],
};
