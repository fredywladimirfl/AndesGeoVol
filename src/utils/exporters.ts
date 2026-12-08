import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { GutenbergRichterStats, SeismicEvent, VolcanoPredictionResult, VolcanoRecord } from '../types/geophysics.ts';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSeismicCSV(events: SeismicEvent[], filename = 'andesgeo_sismos_chile.csv') {
  const headers = [
    'ID',
    'Timestamp_UTC',
    'Region',
    'Place',
    'Magnitude',
    'MagType',
    'Depth_km',
    'Latitude',
    'Longitude',
    'Stations',
    'RMS',
    'Tsunami_Flag',
    'Source',
  ];
  const rows = events.map((e) => [
    e.id,
    new Date(e.time).toISOString(),
    `"${e.region.replace(/"/g, '""')}"`,
    `"${e.place.replace(/"/g, '""')}"`,
    e.magnitude.toFixed(1),
    e.magType,
    e.depthKm.toFixed(1),
    e.lat.toFixed(4),
    e.lon.toFixed(4),
    e.stationCount,
    e.rms.toFixed(2),
    e.tsunami ? 'YES' : 'NO',
    e.source,
  ]);
  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function exportObservatoryJSON(
  events: SeismicEvent[],
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>,
  stats: GutenbergRichterStats,
  filename = 'andesgeo_observatorio_chile.json',
) {
  const payload = {
    exportedAt: new Date().toISOString(),
    country: 'Chile',
    gutenbergRichter: stats,
    seismicCatalog: events,
    volcanicAssessments: volcanoes.map((v) => ({
      id: v.id,
      name: v.name,
      region: v.region,
      alertLevel: v.alertLevel,
      telemetry: v.telemetry,
      mlPrediction: v.prediction,
    })),
  };
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
    filename,
  );
}

export function exportObservatoryExcel(
  events: SeismicEvent[],
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>,
  stats: GutenbergRichterStats,
  filename = 'andesgeo_estadistica_chile.xlsx',
) {
  const wb = XLSX.utils.book_new();

  const seismicRows = events.map((e) => ({
    ID: e.id,
    Fecha_UTC: new Date(e.time).toISOString(),
    Region: e.region,
    Localizacion: e.place,
    Magnitud: e.magnitude,
    Tipo: e.magType,
    Profundidad_km: e.depthKm,
    Latitud: e.lat,
    Longitud: e.lon,
    Estaciones: e.stationCount,
    RMS_s: e.rms,
    Energia_Joules: Number(Math.pow(10, 1.5 * e.magnitude + 4.8).toExponential(2)),
  }));
  const wsSeismic = XLSX.utils.json_to_sheet(seismicRows);
  XLSX.utils.book_append_sheet(wb, wsSeismic, 'Catalogo_Sismico');

  const volcanoRows = volcanoes.map((v) => ({
    Volcan: v.name,
    Region: v.region,
    Alerta_Actual: v.alertLevel,
    Alerta_ML: v.prediction.recommendedAlert,
    Prob_7d_pct: v.prediction.eruptionProb7d,
    Prob_30d_pct: v.prediction.eruptionProb30d,
    RSAM_nms: v.telemetry.rsam,
    LP_VT_Ratio: v.telemetry.lpVtRatio,
    SO2_t_dia: v.telemetry.so2Flux,
    Deformacion_mm_a: v.telemetry.deformationMmYr,
    Anomalia_Termica_C: v.telemetry.thermalAnomalyC,
    Confianza_ML_pct: v.prediction.ensembleConfidence,
  }));
  const wsVolcanoes = XLSX.utils.json_to_sheet(volcanoRows);
  XLSX.utils.book_append_sheet(wb, wsVolcanoes, 'Prediccion_Volcanica_ML');

  const grRows = stats.magnitudeBins.map((b) => ({
    Bin_Magnitud: b.bin,
    Conteo_Intervalo: b.count,
    Conteo_Acumulado: b.cumulativeCount,
    Modelo_Teorico: b.theoreticalCount,
  }));
  const wsGR = XLSX.utils.json_to_sheet(grRows);
  XLSX.utils.book_append_sheet(wb, wsGR, 'Gutenberg_Richter');

  const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename,
  );
}

export function exportObservatoryPDF(
  events: SeismicEvent[],
  volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>,
  stats: GutenbergRichterStats,
  filename = 'andesgeo_reporte_oficial.pdf',
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(11, 14, 23);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(16);
  doc.text('AndesGeo — Reporte Geofisico Nacional (Chile)', 14, 15);
  doc.setFontSize(9);
  doc.setTextColor(148, 163, 184);
  doc.text(`Emitido: ${new Date().toISOString()} | Estacion de Control Sismologico y Vulcanologico`, 14, 23);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('1. Parametros Estadisticos Gutenberg-Richter (Ventana 14 dias)', 14, 42);

  doc.setFontSize(9.5);
  doc.text(
    `Total Sismos: ${stats.totalEvents}   |   Mag. Maxima: M${stats.maxMagnitude.toFixed(1)}   |   Valor-b: ${stats.bValue.toFixed(3)}   |   Prof. Media: ${stats.meanDepthKm} km   |   Energia: ${stats.totalEnergyJoules.toExponential(2)} J`,
    14,
    49,
  );

  autoTable(doc, {
    startY: 55,
    head: [['Fecha UTC', 'Region', 'Mag', 'Prof (km)', 'Lat / Lon', 'Localizacion']],
    body: events.slice(0, 16).map((e) => [
      new Date(e.time).toISOString().slice(0, 16).replace('T', ' '),
      e.region,
      `${e.magnitude.toFixed(1)} ${e.magType}`,
      e.depthKm.toFixed(1),
      `${e.lat.toFixed(2)}, ${e.lon.toFixed(2)}`,
      e.place,
    ]),
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  doc.setFontSize(11);
  doc.text('2. Evaluacion Predictiva de Actividad Volcanica (Ensamble ML)', 14, finalY + 12);

  autoTable(doc, {
    startY: finalY + 16,
    head: [['Volcan', 'Region', 'Alerta', 'Prob. 7d', 'RSAM (nm/s)', 'SO2 (t/d)', 'Confianza ML']],
    body: volcanoes.map((v) => [
      v.name,
      v.region,
      v.prediction.recommendedAlert,
      `${v.prediction.eruptionProb7d}%`,
      String(v.telemetry.rsam),
      String(v.telemetry.so2Flux),
      `${v.prediction.ensembleConfidence}%`,
    ]),
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252] },
  });

  doc.save(filename);
}
