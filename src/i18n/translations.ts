import { LanguageCode, ProfileRole } from '../types/geophysics.ts';

export interface TranslationBundle {
  navObservatory: string;
  navSeismograph: string;
  navVolcanoes: string;
  navLogsApi: string;
  syncAccount: string;
  signOut: string;
  cloudSynced: string;
  localMode: string;
  chileAlertTitle: string;
  enablePush: string;
  pushEnabled: string;
  pushBlocked: string;
  roleLabel: string;
  roles: Record<ProfileRole, string>;
  langLabel: string;
  themeLabel: string;
  exportCsv: string;
  exportJson: string;
  exportExcel: string;
  exportPdf: string;
  kpiEvents14d: string;
  kpiMaxMag: string;
  kpiBValue: string;
  kpiVolcanoAlerts: string;
  mapTitle: string;
  heatmapLayer: string;
  faultsLayer: string;
  volcanoLayer: string;
  recentEventsTitle: string;
  seismographTitle: string;
  spectrogramTitle: string;
  filterBand: string;
  gainLabel: string;
  pauseStream: string;
  resumeStream: string;
  injectWave: string;
  volcanoMlTitle: string;
  eruptionProb7d: string;
  eruptionProb24h: string;
  eruptionProb30d: string;
  mlConfidence: string;
  featureImportanceTitle: string;
  simulateTelemetry: string;
  saveSnapshot: string;
  logsTitle: string;
  e2eeTitle: string;
  e2eeUnlockBtn: string;
  e2eeActive: string;
  e2eeLocked: string;
  newLogBtn: string;
  apiTitle: string;
  gutenbergTitle: string;
}

export const TRANSLATIONS: Record<LanguageCode, TranslationBundle> = {
  es: {
    navObservatory: 'Observatorio',
    navSeismograph: 'Sismógrafo',
    navVolcanoes: 'Volcanes ML',
    navLogsApi: 'Bitácora y API',
    syncAccount: 'Sincronizar Nube',
    signOut: 'Cerrar Sesión',
    cloudSynced: 'Sincronizado en Nube',
    localMode: 'Modo Local',
    chileAlertTitle: 'Red Nacional de Vigilancia Sísmica y Volcánica — Chile',
    enablePush: 'Activar Alertas Push',
    pushEnabled: 'Alertas Push Activas',
    pushBlocked: 'Notificaciones Bloqueadas',
    roleLabel: 'Perfil',
    roles: {
      volcanologist: 'Vulcanólogo de Campo',
      seismologist: 'Analista Sísmico',
      early_warning: 'Operador Alerta Temprana',
    },
    langLabel: 'Idioma',
    themeLabel: 'Acento',
    exportCsv: 'CSV',
    exportJson: 'JSON',
    exportExcel: 'Excel',
    exportPdf: 'Reporte PDF',
    kpiEvents14d: 'Sismos Registrados (14d)',
    kpiMaxMag: 'Magnitud Máxima',
    kpiBValue: 'Valor-b Gutenberg-Richter',
    kpiVolcanoAlerts: 'Volcanes en Alerta',
    mapTitle: 'Mapa de Calor Geológico y Subducción Nazca-Sudamérica',
    heatmapLayer: 'Mapa de Calor',
    faultsLayer: 'Fallas y Fosa',
    volcanoLayer: 'Volcanes',
    recentEventsTitle: 'Catálogo Sísmico en Tiempo Real',
    seismographTitle: 'Sismógrafo Banda Ancha 3 Componentes (BHZ / BHN / BHE)',
    spectrogramTitle: 'Espectrograma STFT (0–25 Hz)',
    filterBand: 'Filtro Pasa-Banda',
    gainLabel: 'Ganancia',
    pauseStream: 'Pausar',
    resumeStream: 'Reanudar',
    injectWave: 'Simular Arribo P/S',
    volcanoMlTitle: 'Predicción Volcánica Machine Learning (Ensamble RF + LSTM + Logístico)',
    eruptionProb7d: 'Probabilidad Eruptiva 7 días',
    eruptionProb24h: 'Prob. 24 horas',
    eruptionProb30d: 'Prob. 30 días',
    mlConfidence: 'Confianza del Ensamble',
    featureImportanceTitle: 'Contribución de Variables Geofísicas',
    simulateTelemetry: 'Simulación de Telemetría en Tiempo Real',
    saveSnapshot: 'Guardar Evaluación en Nube',
    logsTitle: 'Bitácora Diaria Cifrada (E2EE AES-256-GCM)',
    e2eeTitle: 'Bóveda Criptográfica Extremo a Extremo',
    e2eeUnlockBtn: 'Desbloquear / Definir Clave',
    e2eeActive: 'Cifrado E2EE Activo',
    e2eeLocked: 'Clave E2EE Requerida',
    newLogBtn: 'Registrar Observación',
    apiTitle: 'API REST & Integración Externa',
    gutenbergTitle: 'Distribución Frecuencia-Magnitud (Gutenberg-Richter)',
  },
  en: {
    navObservatory: 'Observatory',
    navSeismograph: 'Seismograph',
    navVolcanoes: 'Volcano ML',
    navLogsApi: 'Logs & API',
    syncAccount: 'Cloud Sync',
    signOut: 'Sign Out',
    cloudSynced: 'Cloud Synced',
    localMode: 'Local Mode',
    chileAlertTitle: 'National Seismic & Volcanic Monitoring Network — Chile',
    enablePush: 'Enable Push Alerts',
    pushEnabled: 'Push Alerts Active',
    pushBlocked: 'Notifications Blocked',
    roleLabel: 'Profile',
    roles: {
      volcanologist: 'Field Volcanologist',
      seismologist: 'Seismic Analyst',
      early_warning: 'Early Warning Operator',
    },
    langLabel: 'Language',
    themeLabel: 'Accent',
    exportCsv: 'CSV',
    exportJson: 'JSON',
    exportExcel: 'Excel',
    exportPdf: 'PDF Report',
    kpiEvents14d: 'Recorded Earthquakes (14d)',
    kpiMaxMag: 'Peak Magnitude',
    kpiBValue: 'Gutenberg-Richter b-Value',
    kpiVolcanoAlerts: 'Elevated Volcanoes',
    mapTitle: 'Geological Risk Heatmap & Nazca–South America Subduction',
    heatmapLayer: 'Heatmap',
    faultsLayer: 'Faults & Trench',
    volcanoLayer: 'Volcanoes',
    recentEventsTitle: 'Real-Time Seismic Catalog',
    seismographTitle: '3-Component Broadband Seismograph (BHZ / BHN / BHE)',
    spectrogramTitle: 'STFT Spectrogram (0–25 Hz)',
    filterBand: 'Bandpass Filter',
    gainLabel: 'Gain',
    pauseStream: 'Pause',
    resumeStream: 'Resume',
    injectWave: 'Trigger P/S Arrival',
    volcanoMlTitle: 'Volcanic ML Prediction (RF + LSTM + Logistic Ensemble)',
    eruptionProb7d: '7-Day Eruption Probability',
    eruptionProb24h: '24h Prob.',
    eruptionProb30d: '30d Prob.',
    mlConfidence: 'Ensemble Confidence',
    featureImportanceTitle: 'Geophysical Feature Contributions',
    simulateTelemetry: 'Live Telemetry Sensitivity Simulator',
    saveSnapshot: 'Save Assessment to Cloud',
    logsTitle: 'Encrypted Daily Field Log (E2EE AES-256-GCM)',
    e2eeTitle: 'End-to-End Cryptographic Vault',
    e2eeUnlockBtn: 'Unlock / Set Passphrase',
    e2eeActive: 'E2EE Active',
    e2eeLocked: 'E2EE Key Required',
    newLogBtn: 'Log Observation',
    apiTitle: 'REST API & Third-Party Integration',
    gutenbergTitle: 'Frequency-Magnitude Distribution (Gutenberg-Richter)',
  },
  pt: {
    navObservatory: 'Observatório',
    navSeismograph: 'Sismógrafo',
    navVolcanoes: 'Vulcões ML',
    navLogsApi: 'Diário e API',
    syncAccount: 'Sincronizar Nuvem',
    signOut: 'Sair',
    cloudSynced: 'Sincronizado na Nuvem',
    localMode: 'Modo Local',
    chileAlertTitle: 'Rede Nacional de Monitoramento Sísmico e Vulcânico — Chile',
    enablePush: 'Ativar Alertas Push',
    pushEnabled: 'Alertas Push Ativos',
    pushBlocked: 'Notificações Bloqueadas',
    roleLabel: 'Perfil',
    roles: {
      volcanologist: 'Vulcanólogo de Campo',
      seismologist: 'Analista Sísmico',
      early_warning: 'Operador Alerta Precoce',
    },
    langLabel: 'Idioma',
    themeLabel: 'Acento',
    exportCsv: 'CSV',
    exportJson: 'JSON',
    exportExcel: 'Excel',
    exportPdf: 'Relatório PDF',
    kpiEvents14d: 'Sismos Registrados (14d)',
    kpiMaxMag: 'Magnitude Máxima',
    kpiBValue: 'Valor-b Gutenberg-Richter',
    kpiVolcanoAlerts: 'Vulcões em Alerta',
    mapTitle: 'Mapa de Calor Geológico e Subducção Nazca–Sul-Americana',
    heatmapLayer: 'Mapa de Calor',
    faultsLayer: 'Falhas e Fossa',
    volcanoLayer: 'Vulcões',
    recentEventsTitle: 'Catálogo Sísmico em Tempo Real',
    seismographTitle: 'Sismógrafo Banda Larga 3 Componentes (BHZ / BHN / BHE)',
    spectrogramTitle: 'Espectrograma STFT (0–25 Hz)',
    filterBand: 'Filtro Passa-Banda',
    gainLabel: 'Ganho',
    pauseStream: 'Pausar',
    resumeStream: 'Retomar',
    injectWave: 'Simular Chegada P/S',
    volcanoMlTitle: 'Previsão Vulcânica Machine Learning (Ensemble RF + LSTM + Logístico)',
    eruptionProb7d: 'Probabilidade Eruptiva 7 dias',
    eruptionProb24h: 'Prob. 24 horas',
    eruptionProb30d: 'Prob. 30 dias',
    mlConfidence: 'Confiança do Ensemble',
    featureImportanceTitle: 'Contribuição de Variáveis Geofísicas',
    simulateTelemetry: 'Simulador de Telemetria em Tempo Real',
    saveSnapshot: 'Salvar Avaliação na Nuvem',
    logsTitle: 'Diário de Campo Criptografado (E2EE AES-256-GCM)',
    e2eeTitle: 'Cofre Criptográfico Ponta a Ponta',
    e2eeUnlockBtn: 'Desbloquear / Definir Chave',
    e2eeActive: 'E2EE Ativo',
    e2eeLocked: 'Chave E2EE Necessária',
    newLogBtn: 'Registrar Observação',
    apiTitle: 'API REST e Integração Externa',
    gutenbergTitle: 'Distribuição Frequência-Magnitude (Gutenberg-Richter)',
  },
};
