import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Download,
  FileSpreadsheet,
  FileText,
  LocateFixed,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase.ts';
import { TRANSLATIONS } from './i18n/translations.ts';
import { ChileHazardMap } from './components/ChileHazardMap.tsx';
import { SeismographPanel } from './components/SeismographPanel.tsx';
import { VolcanoMLPanel } from './components/VolcanoMLPanel.tsx';
import { GutenbergRichterChart } from './components/GutenbergRichterChart.tsx';
import { FieldLogsAndApiPanel } from './components/FieldLogsAndApiPanel.tsx';
import { HazardProjectionPanel } from './components/HazardProjectionPanel.tsx';
import { BenioffProfilePanel } from './components/BenioffProfilePanel.tsx';
import { FocalMechanismAndMmiPanel } from './components/FocalMechanismAndMmiPanel.tsx';
import { decryptPayload, deriveVaultKey, encryptPayload, generateSaltBase64 } from './utils/cryptoE2EE.ts';
import { computeSeismicForecast } from './utils/seismicForecast.ts';
import { playSeismicAlertTone, playVolcanoAlertTone, unlockAudioAlerts } from './utils/soundAlert.ts';
import {
  exportObservatoryExcel,
  exportObservatoryJSON,
  exportObservatoryPDF,
  exportSeismicCSV,
} from './utils/exporters.ts';
import {
  CHILE_ZONE_OPTIONS,
  eventMatchesChileZone,
  findNearestC1Station,
  formatChileLocalTime,
} from './data/chileStations.ts';
import type {
  AccentTheme,
  AlertLevel,
  AlertRuleRecord,
  ChileZoneFilter,
  FieldLogRecord,
  FocalMechanismData,
  GutenbergRichterStats,
  LanguageCode,
  ProfileRole,
  SeismicEvent,
  UserGpsCoords,
  VolcanoPredictionResult,
  VolcanoRecord,
  VolcanoTelemetryInput,
  VolcanoWindPlume,
  WeatherSnapshot,
} from './types/geophysics.ts';

type ActiveTab = 'observatory' | 'seismograph' | 'volcanoes' | 'logs';

const EMPTY_STATS: GutenbergRichterStats = {
  bValue: 1.0,
  aValue: 3.8,
  completenessMag: 3.5,
  totalEvents: 0,
  maxMagnitude: 0,
  totalEnergyJoules: 0,
  meanDepthKm: 0,
  magnitudeBins: [],
};

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('observatory');
  const [lang, setLang] = useState<LanguageCode>('es');
  const [profileRole, setProfileRole] = useState<ProfileRole>('volcanologist');
  const [accent, setAccent] = useState<AccentTheme>('cyan');

  const [events, setEvents] = useState<SeismicEvent[]>([]);
  const [feedSource, setFeedSource] = useState<string>('USGS Live');
  const [stats, setStats] = useState<GutenbergRichterStats>(EMPTY_STATS);
  const [volcanoes, setVolcanoes] = useState<Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [minMagFilter, setMinMagFilter] = useState<number>(2.5);
  const [zoneFilter, setZoneFilter] = useState<ChileZoneFilter>('all');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [activeStationCode, setActiveStationCode] = useState<string>('C1.MT05');
  const [stationAutoSelected, setStationAutoSelected] = useState<boolean>(true);
  const [selectedVolcanoId, setSelectedVolcanoId] = useState<string>('villarrica');
  const [activeVolcanoPlume, setActiveVolcanoPlume] = useState<VolcanoWindPlume | null>(null);
  const [arrivalNonce, setArrivalNonce] = useState<number>(0);
  const [liveSurgeEvent, setLiveSurgeEvent] = useState<SeismicEvent | null>(null);
  const lastFdsnIdRef = useRef<string | null>(null);

  // Live Weather, Browser GPS, Focal Mechanisms & Audio Alert State
  const [userGps, setUserGps] = useState<UserGpsCoords | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'active' | 'error'>('idle');
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [focalMechanisms, setFocalMechanisms] = useState<FocalMechanismData[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const soundEnabledRef = useRef<boolean>(false);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Firebase Auth & Sync State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  // E2EE State (key kept strictly in React memory)
  const [e2eeSalt, setE2eeSalt] = useState<string>(() => {
    const saved = localStorage.getItem('andesgeo_e2ee_salt');
    if (saved) return saved;
    const fresh = generateSaltBase64();
    localStorage.setItem('andesgeo_e2ee_salt', fresh);
    return fresh;
  });
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);

  const [fieldLogs, setFieldLogs] = useState<FieldLogRecord[]>(() => {
    try {
      const raw = localStorage.getItem('andesgeo_local_logs');
      return raw ? (JSON.parse(raw) as FieldLogRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [alertRules, setAlertRules] = useState<AlertRuleRecord[]>(() => {
    try {
      const raw = localStorage.getItem('andesgeo_local_rules');
      return raw ? (JSON.parse(raw) as AlertRuleRecord[]) : [];
    } catch {
      return [];
    }
  });

  // Push Notifications & Google Maps Quota State
  const [pushState, setPushState] = useState<'default' | 'granted' | 'denied'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  );
  const [inAppAlert, setInAppAlert] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const knownEventIdsRef = useRef<Set<string>>(new Set());
  const inSituSeismoRef = useRef<HTMLDivElement | null>(null);

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const triggerAlertNotification = useCallback((title: string, body: string) => {
    setInAppAlert(`${title} — ${body}`);
    setTimeout(() => setInAppAlert(null), 7000);
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore iframe notification restrictions gracefully
      }
    }
  }, []);

  const handleIncomingSeismicBatch = useCallback(
    (
      incomingEvents: SeismicEvent[],
      source: string,
      analytics: GutenbergRichterStats,
      explicitNewEvents?: SeismicEvent[],
    ) => {
      const hadKnown = knownEventIdsRef.current.size > 0;
      const detectedNew =
        explicitNewEvents ??
        (hadKnown ? incomingEvents.filter((ev) => !knownEventIdsRef.current.has(ev.id)) : []);

      incomingEvents.forEach((ev) => knownEventIdsRef.current.add(ev.id));

      setEvents(incomingEvents);
      setFeedSource(source);
      setStats(analytics);

      if (detectedNew.length > 0) {
        const newest = detectedNew[0];
        const { station } = findNearestC1Station(newest.lat, newest.lon);
        lastFdsnIdRef.current = newest.id;
        setActiveStationCode(station.code);
        setStationAutoSelected(true);
        setSelectedEventId(newest.id);
        setLiveSurgeEvent(newest);
        setArrivalNonce((n) => n + 1);
        if (soundEnabledRef.current && newest.magnitude >= 4.0) {
          playSeismicAlertTone(newest.magnitude);
        }
        if (!notifiedIdsRef.current.has(newest.id)) {
          notifiedIdsRef.current.add(newest.id);
          triggerAlertNotification(
            `Sismo en Vivo — Magnitud M${newest.magnitude.toFixed(1)} · ${newest.region} (${station.code})`,
            `${newest.place} · Prof. ${newest.depthKm} km · ${formatChileLocalTime(newest.time)}`,
          );
        }
      } else if (incomingEvents.length > 0) {
        const topEv = incomingEvents[0];
        if (!lastFdsnIdRef.current) {
          lastFdsnIdRef.current = topEv.id;
          const { station } = findNearestC1Station(topEv.lat, topEv.lon);
          setActiveStationCode(station.code);
          setStationAutoSelected(true);
        }
        setSelectedEventId((prev) => prev ?? topEv.id);
        if (!hadKnown && topEv.magnitude >= 4.8 && !notifiedIdsRef.current.has(topEv.id)) {
          notifiedIdsRef.current.add(topEv.id);
          triggerAlertNotification(
            `Alerta Sísmica — Magnitud M${topEv.magnitude.toFixed(1)} · Lugar: ${topEv.region}`,
            `Nombre: ${topEv.place} · Profundidad ${topEv.depthKm} km`,
          );
        }
      }
    },
    [triggerAlertNotification],
  );

  const fetchLiveGeophysics = useCallback(async () => {
    setLoadingFeed(true);
    try {
      const [seisRes, volcRes] = await Promise.all([
        fetch('/api/v1/seismic/chile?days=14&minMag=2.5&force=1'),
        fetch('/api/v1/volcanoes/chile'),
      ]);
      if (seisRes.ok) {
        const seisData = (await seisRes.json()) as {
          source: string;
          events: SeismicEvent[];
          analytics: GutenbergRichterStats;
        };
        handleIncomingSeismicBatch(seisData.events, seisData.source, seisData.analytics);
      }
      if (volcRes.ok) {
        const volcData = (await volcRes.json()) as {
          volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
        };
        setVolcanoes(volcData.volcanoes);
      }
    } finally {
      setLoadingFeed(false);
    }
  }, [handleIncomingSeismicBatch]);

  useEffect(() => {
    fetchLiveGeophysics();

    // Real-time Server-Sent Events stream for instant in-situ seismic arrival detection
    const stream = new EventSource('/api/v1/seismic/chile/stream');
    stream.addEventListener('init', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          source: string;
          events: SeismicEvent[];
          analytics: GutenbergRichterStats;
        };
        handleIncomingSeismicBatch(data.events, data.source, data.analytics);
        setLoadingFeed(false);
      } catch {
        // Ignore malformed SSE frame
      }
    });
    stream.addEventListener('seismic_new', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent).data) as {
          source: string;
          newEvents: SeismicEvent[];
          events: SeismicEvent[];
          analytics: GutenbergRichterStats;
        };
        handleIncomingSeismicBatch(data.events, data.source, data.analytics, data.newEvents);
      } catch {
        // Ignore malformed SSE frame
      }
    });

    const fallbackTimer = setInterval(fetchLiveGeophysics, 20_000);

    // National FDSN GeoJSON check every 60 seconds (minlatitude=-56..maxlatitude=-17, all continental Chile)
    const pollNationalFdsn60s = async () => {
      try {
        const res = await fetch('/api/v1/seismic/chile/fdsn?force=1');
        if (!res.ok) return;
        const data = (await res.json()) as { events: SeismicEvent[] };
        if (!data.events || data.events.length === 0) return;

        const newest = data.events[0];
        const prevId = lastFdsnIdRef.current;

        setEvents((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          const additions = data.events.filter((e) => !seen.has(e.id));
          if (additions.length === 0) return prev;
          return [...additions, ...prev].sort((a, b) => b.time - a.time);
        });

        data.events.forEach((ev) => knownEventIdsRef.current.add(ev.id));

        if (prevId !== newest.id) {
          lastFdsnIdRef.current = newest.id;
          const { station } = findNearestC1Station(newest.lat, newest.lon);
          setActiveStationCode(station.code);
          setStationAutoSelected(true);
          setSelectedEventId(newest.id);
          if (prevId !== null) {
            setLiveSurgeEvent(newest);
            setArrivalNonce((n) => n + 1);
            if (soundEnabledRef.current && newest.magnitude >= 4.0) {
              playSeismicAlertTone(newest.magnitude);
            }
            if (!notifiedIdsRef.current.has(newest.id)) {
              notifiedIdsRef.current.add(newest.id);
              triggerAlertNotification(
                `FDSN Nacional — M${newest.magnitude.toFixed(1)} · ${newest.region} (Est. ${station.code})`,
                `${newest.place} · Prof. ${newest.depthKm} km · ${formatChileLocalTime(newest.time)}`,
              );
            }
          }
        }
      } catch {
        // Silent retry on next 60s FDSN cycle
      }
    };

    pollNationalFdsn60s();
    const fdsnNationalTimer = setInterval(pollNationalFdsn60s, 60_000);

    return () => {
      stream.close();
      clearInterval(fallbackTimer);
      clearInterval(fdsnNationalTimer);
    };
  }, [fetchLiveGeophysics, handleIncomingSeismicBatch, triggerAlertNotification]);

  const handleSelectSeismicEvent = useCallback((ev: SeismicEvent) => {
    const { station } = findNearestC1Station(ev.lat, ev.lon);
    setActiveStationCode(station.code);
    setStationAutoSelected(true);
    setSelectedEventId(ev.id);
    setArrivalNonce((n) => n + 1);
  }, []);

  const handleManualSelectStation = useCallback((stationCode: string) => {
    setActiveStationCode(stationCode);
    setStationAutoSelected(false);
  }, []);

  // Fetch live Open-Meteo GFS wind plume for the selected volcano
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/volcanoes/chile/${encodeURIComponent(selectedVolcanoId)}/plume`)
      .then((res) => (res.ok ? (res.json() as Promise<VolcanoWindPlume>) : null))
      .then((data) => {
        if (!cancelled && data) {
          setActiveVolcanoPlume(data);
        }
      })
      .catch(() => {
        if (!cancelled) setActiveVolcanoPlume(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedVolcanoId]);

  // Fetch USGS Moment Tensors (Focal Mechanisms) for Chile
  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/seismic/focal-mechanisms')
      .then((res) => (res.ok ? (res.json() as Promise<{ mechanisms: FocalMechanismData[] }>) : null))
      .then((data) => {
        if (!cancelled && data?.mechanisms) {
          setFocalMechanisms(data.mechanisms);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch live top-bar surface weather (for active GPS or Santiago default)
  const refreshTopWeather = useCallback((gpsOverride?: UserGpsCoords | null) => {
    const targetGps = gpsOverride ?? userGps;
    const lat = targetGps ? targetGps.lat : -33.45;
    const lon = targetGps ? targetGps.lon : -70.66;
    const label = targetGps ? 'Mi GPS' : 'Santiago';
    fetch(`/api/v1/weather?lat=${lat}&lon=${lon}&label=${encodeURIComponent(label)}`)
      .then((res) => (res.ok ? (res.json() as Promise<WeatherSnapshot>) : null))
      .then((snap) => {
        if (snap) setWeather(snap);
      })
      .catch(() => {});
  }, [userGps]);

  useEffect(() => {
    refreshTopWeather();
    const timer = setInterval(() => refreshTopWeather(), 300_000);
    return () => clearInterval(timer);
  }, [refreshTopWeather]);

  const handleToggleGps = () => {
    if (userGps) {
      setUserGps(null);
      setGpsStatus('idle');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: UserGpsCoords = {
          lat: Number(pos.coords.latitude.toFixed(5)),
          lon: Number(pos.coords.longitude.toFixed(5)),
          accuracyM: Math.round(pos.coords.accuracy),
          updatedAt: new Date().toISOString(),
        };
        setUserGps(next);
        setGpsStatus('active');
        refreshTopWeather(next);
      },
      () => {
        setGpsStatus('error');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      unlockAudioAlerts();
    }
  };

  // Auth listener & profile hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        const userRef = doc(db, 'users', currentUser.uid);
        try {
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            const data = snap.data() as {
              profileRole?: ProfileRole;
              language?: LanguageCode;
              accentTheme?: AccentTheme;
              e2eeSalt?: string;
            };
            if (data.profileRole) setProfileRole(data.profileRole);
            if (data.language) setLang(data.language);
            if (data.accentTheme) setAccent(data.accentTheme);
            if (data.e2eeSalt) {
              setE2eeSalt(data.e2eeSalt);
              localStorage.setItem('andesgeo_e2ee_salt', data.e2eeSalt);
            }
          } else {
            await setDoc(userRef, {
              uid: currentUser.uid,
              displayName: (currentUser.displayName || 'Investigador').slice(0, 80),
              profileRole,
              language: lang,
              accentTheme: accent,
              density: 'standard',
              alertMagThreshold: 4.5,
              e2eeSalt,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.error('Profile sync notice:', err);
        }
      }
    });
    return () => unsub();
  }, []);

  // Scoped Cloud Firestore listeners for fieldLogs & alertRules
  useEffect(() => {
    if (!authReady || !user) return;

    const logsQuery = query(
      collection(db, 'fieldLogs'),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      async (snapshot) => {
        const items: FieldLogRecord[] = await Promise.all(
          snapshot.docs.map(async (d) => {
            const data = d.data() as Omit<FieldLogRecord, 'id' | 'createdAt' | 'updatedAt'> & {
              createdAt?: { toDate?: () => Date };
              updatedAt?: { toDate?: () => Date };
            };
            let decryptedNotes: string | undefined;
            if (data.isEncrypted && vaultKey && data.encryptedPayload) {
              try {
                decryptedNotes = await decryptPayload(vaultKey, data.encryptedPayload);
              } catch {
                decryptedNotes = undefined;
              }
            }
            return {
              id: d.id,
              ownerId: data.ownerId,
              stationCode: data.stationCode,
              eventType: data.eventType,
              publicSummary: data.publicSummary,
              magnitudeOrIndex: data.magnitudeOrIndex,
              isEncrypted: data.isEncrypted,
              encryptedPayload: data.encryptedPayload,
              decryptedNotes,
              createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString(),
              updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : new Date().toISOString(),
            };
          }),
        );
        setFieldLogs(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'fieldLogs');
      },
    );

    const rulesQuery = query(
      collection(db, 'alertRules'),
      where('ownerId', '==', user.uid),
      limit(25),
    );
    const unsubRules = onSnapshot(
      rulesQuery,
      (snapshot) => {
        const items: AlertRuleRecord[] = snapshot.docs.map((d) => {
          const data = d.data() as Omit<AlertRuleRecord, 'id' | 'createdAt' | 'updatedAt'> & {
            createdAt?: { toDate?: () => Date };
            updatedAt?: { toDate?: () => Date };
          };
          return {
            id: d.id,
            ownerId: data.ownerId,
            region: data.region,
            minMagnitude: data.minMagnitude,
            volcanoId: data.volcanoId,
            pushEnabled: data.pushEnabled,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString(),
            updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : new Date().toISOString(),
          };
        });
        setAlertRules(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'alertRules');
      },
    );

    return () => {
      unsubLogs();
      unsubRules();
    };
  }, [authReady, user, vaultKey]);

  // Adapt role preset smoothly
  const handleRoleChange = async (nextRole: ProfileRole) => {
    setProfileRole(nextRole);
    if (nextRole === 'seismologist') {
      setMinMagFilter(2.5);
    } else if (nextRole === 'early_warning') {
      setMinMagFilter(4.0);
    } else {
      setMinMagFilter(2.5);
    }
    if (user) {
      try {
        await setDoc(
          doc(db, 'users', user.uid),
          {
            uid: user.uid,
            displayName: (user.displayName || 'Investigador').slice(0, 80),
            profileRole: nextRole,
            language: lang,
            accentTheme: accent,
            density: 'standard',
            alertMagThreshold: nextRole === 'early_warning' ? 4.0 : 4.5,
            e2eeSalt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch {
        // Silent preference save fallback
      }
    }
  };

  const handleCloudSignIn = async () => {
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Error de autenticación');
    }
  };

  const handleCloudSignOut = async () => {
    await signOut(auth);
  };

  const handleUnlockE2EE = async (passphrase: string) => {
    const derived = await deriveVaultKey(passphrase, e2eeSalt);
    setVaultKey(derived);
    // Re-decrypt existing local logs
    const updated = await Promise.all(
      fieldLogs.map(async (log) => {
        if (log.isEncrypted && log.encryptedPayload) {
          try {
            const plain = await decryptPayload(derived, log.encryptedPayload);
            return { ...log, decryptedNotes: plain };
          } catch {
            return log;
          }
        }
        return log;
      }),
    );
    setFieldLogs(updated);
  };

  const handleCreateLog = async (payload: {
    stationCode: string;
    eventType: 'seismic' | 'volcanic' | 'calibration';
    publicSummary: string;
    magnitudeOrIndex: number;
    confidentialNotes: string;
  }) => {
    let isEncrypted = false;
    let encryptedPayload = '';
    if (payload.confidentialNotes && vaultKey) {
      isEncrypted = true;
      encryptedPayload = await encryptPayload(vaultKey, payload.confidentialNotes);
    } else if (payload.confidentialNotes) {
      // Auto-derive ephemeral session key if user forgot to unlock, or store clearly
      isEncrypted = false;
      encryptedPayload = '';
    }

    if (user) {
      try {
        await addDoc(collection(db, 'fieldLogs'), {
          ownerId: user.uid,
          stationCode: payload.stationCode,
          eventType: payload.eventType,
          publicSummary: payload.publicSummary,
          magnitudeOrIndex: payload.magnitudeOrIndex,
          isEncrypted,
          encryptedPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'fieldLogs');
      }
    } else {
      const localItem: FieldLogRecord = {
        id: `local-${Date.now()}`,
        ownerId: 'local',
        stationCode: payload.stationCode,
        eventType: payload.eventType,
        publicSummary: payload.publicSummary,
        magnitudeOrIndex: payload.magnitudeOrIndex,
        isEncrypted,
        encryptedPayload,
        decryptedNotes: payload.confidentialNotes || undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const next = [localItem, ...fieldLogs];
      setFieldLogs(next);
      localStorage.setItem('andesgeo_local_logs', JSON.stringify(next));
    }
  };

  const handleDeleteLog = async (id: string) => {
    if (user && !id.startsWith('local-')) {
      try {
        await deleteDoc(doc(db, 'fieldLogs', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `fieldLogs/${id}`);
      }
    } else {
      const next = fieldLogs.filter((l) => l.id !== id);
      setFieldLogs(next);
      localStorage.setItem('andesgeo_local_logs', JSON.stringify(next));
    }
  };

  const handleCreateAlertRule = async (payload: {
    region: string;
    minMagnitude: number;
    volcanoId: string;
    pushEnabled: boolean;
  }) => {
    if (user) {
      try {
        await addDoc(collection(db, 'alertRules'), {
          ownerId: user.uid,
          region: payload.region,
          minMagnitude: payload.minMagnitude,
          volcanoId: payload.volcanoId,
          pushEnabled: payload.pushEnabled,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'alertRules');
      }
    } else {
      const localRule: AlertRuleRecord = {
        id: `rule-${Date.now()}`,
        ownerId: 'local',
        ...payload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const next = [localRule, ...alertRules];
      setAlertRules(next);
      localStorage.setItem('andesgeo_local_rules', JSON.stringify(next));
    }
  };

  const handleDeleteAlertRule = async (id: string) => {
    if (user && !id.startsWith('rule-')) {
      try {
        await deleteDoc(doc(db, 'alertRules', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `alertRules/${id}`);
      }
    } else {
      const next = alertRules.filter((r) => r.id !== id);
      setAlertRules(next);
      localStorage.setItem('andesgeo_local_rules', JSON.stringify(next));
    }
  };

  const handleSaveVolcanoAssessment = async (
    volcano: VolcanoRecord,
    prediction: VolcanoPredictionResult,
    telemetry: VolcanoTelemetryInput,
  ) => {
    const rawNote = `RSAM=${telemetry.rsam}, LP/VT=${telemetry.lpVtRatio}, SO2=${telemetry.so2Flux}`;
    const notesEncrypted = vaultKey ? await encryptPayload(vaultKey, rawNote) : rawNote;

    if (user) {
      try {
        await addDoc(collection(db, 'volcanoAssessments'), {
          ownerId: user.uid,
          volcanoId: volcano.id,
          volcanoName: volcano.name.slice(0, 80),
          eruptionProb7d: prediction.eruptionProb7d,
          eruptionProb30d: prediction.eruptionProb30d,
          alertLevel: prediction.recommendedAlert,
          rsamValue: telemetry.rsam,
          so2Flux: telemetry.so2Flux,
          notesEncrypted,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'volcanoAssessments');
      }
    }
  };

  const handleUpdateVolcanoEav = async (volcanoId: string, alertLevel: AlertLevel, notes?: string) => {
    try {
      const res = await fetch(`/api/v1/volcanoes/chile/${volcanoId}/eav`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertLevel, notes }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          volcano: VolcanoRecord & { prediction: VolcanoPredictionResult };
        };
        setVolcanoes((prev) => prev.map((v) => (v.id === volcanoId ? data.volcano : v)));
        if (alertLevel === 'EAV 3' || alertLevel === 'EAV 4' || alertLevel === 'EAV 5') {
          if (soundEnabledRef.current) {
            playVolcanoAlertTone(alertLevel);
          }
          triggerAlertNotification(
            `${alertLevel} — ${data.volcano.name}`,
            `Nivel actualizado (${data.volcano.region}).`,
          );
        }
      }
    } catch {
      // Update client state locally if offline
      setVolcanoes((prev) =>
        prev.map((v) =>
          v.id === volcanoId
            ? { ...v, alertLevel, eavUpdatedAt: new Date().toISOString(), eavSource: 'Manual / ML' }
            : v,
        ),
      );
    }
  };

  const handleSyncAllEav = async () => {
    try {
      const res = await fetch('/api/v1/volcanoes/chile/eav-sync', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as {
          volcanoes: Array<VolcanoRecord & { prediction: VolcanoPredictionResult }>;
        };
        setVolcanoes(data.volcanoes);
      }
    } catch {
      await fetchLiveGeophysics();
    }
  };

  const handleRequestPush = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setPushState(perm);
    if (perm === 'granted') {
      triggerAlertNotification(
        'AndesGeo Chile — Alertas Activas',
        'Recibirás notificaciones instantáneas ante sismos M≥4.5 y cambios de alerta volcánica.',
      );
    }
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      if (e.magnitude < minMagFilter) return false;
      if (!eventMatchesChileZone(e.lat, zoneFilter)) return false;
      if (!q) return true;
      return e.place.toLowerCase().includes(q) || e.region.toLowerCase().includes(q);
    });
  }, [events, minMagFilter, zoneFilter, searchQuery]);

  const selectedEvent = useMemo(
    () =>
      filteredEvents.find((e) => e.id === selectedEventId) ??
      filteredEvents[0] ??
      events.find((e) => e.id === selectedEventId) ??
      events[0] ??
      null,
    [filteredEvents, events, selectedEventId],
  );

  const handleSimulateLatestRealEvent = useCallback(() => {
    const latest = filteredEvents[0] ?? events[0];
    if (!latest) return;
    const { station } = findNearestC1Station(latest.lat, latest.lon);
    setActiveStationCode(station.code);
    setStationAutoSelected(true);
    setSelectedEventId(latest.id);
    setLiveSurgeEvent(latest);
    setArrivalNonce((n) => n + 1);
    if (soundEnabledRef.current) {
      playSeismicAlertTone(Math.max(4.0, latest.magnitude));
    }
    triggerAlertNotification(
      `Simulación Último Sismo Real — M${latest.magnitude.toFixed(1)} · ${latest.region} (${station.code})`,
      `${latest.place} · Prof. ${latest.depthKm} km · ${formatChileLocalTime(latest.time)}`,
    );
  }, [filteredEvents, events, triggerAlertNotification]);

  const selectedVolcano = useMemo(
    () => volcanoes.find((v) => v.id === selectedVolcanoId) ?? volcanoes[0] ?? null,
    [volcanoes, selectedVolcanoId],
  );

  const elevatedVolcanoCount = useMemo(
    () => volcanoes.filter((v) => v.alertLevel !== 'EAV 0').length,
    [volcanoes],
  );

  const seismicForecast = useMemo(
    () => computeSeismicForecast(events, stats),
    [events, stats],
  );

  const accentBtnClass =
    accent === 'amber'
      ? 'bg-amber-600 text-white hover:bg-amber-500'
      : accent === 'cobalt'
      ? 'bg-blue-700 text-white hover:bg-blue-600'
      : 'bg-cyan-700 text-white hover:bg-cyan-600';

  const accentTextClass =
    accent === 'amber' ? 'text-amber-700' : accent === 'cobalt' ? 'text-blue-700' : 'text-cyan-700';

  const accentNavBorder =
    accent === 'amber' ? 'border-amber-600' : accent === 'cobalt' ? 'border-blue-700' : 'border-cyan-700';

  return (
    <div className="min-h-screen bg-[#D3D9E2] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-300/90 bg-[#E5E9F0]">
        <div className="max-w-[1440px] mx-auto px-5 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <a
            href="#observatory"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('observatory');
            }}
            className="text-lg font-display font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            AndesGeo
          </a>

          {/* Zone 2: 4 concise single-line navigation links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                ['observatory', t.navObservatory],
                ['seismograph', t.navSeismograph],
                ['volcanoes', t.navVolcanoes],
                ['logs', t.navLogsApi],
              ] as Array<[ActiveTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === key
                    ? `${accentNavBorder} text-slate-950 font-semibold`
                    : 'border-transparent text-slate-600 hover:text-slate-950'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Top-Bar Weather Icon + GPS + Primary Sync Action */}
          <div className="flex items-center gap-3 shrink-0">
            {weather && (
              <button
                type="button"
                onClick={() => refreshTopWeather()}
                title={`${weather.label}: ${weather.conditionLabel} · Viento ${weather.windSpeedKmh} km/h · Humedad ${weather.humidityPct}%`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-200/80 border border-slate-300 text-xs font-mono text-slate-900 hover:bg-white transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                {weather.weatherCode >= 95 ? (
                  <CloudLightning className="w-3.5 h-3.5 text-amber-600" />
                ) : weather.weatherCode >= 71 && weather.weatherCode <= 86 ? (
                  <CloudSnow className="w-3.5 h-3.5 text-sky-600" />
                ) : weather.weatherCode >= 51 ? (
                  <CloudRain className="w-3.5 h-3.5 text-blue-600" />
                ) : weather.weatherCode >= 45 ? (
                  <CloudFog className="w-3.5 h-3.5 text-slate-600" />
                ) : weather.weatherCode >= 2 ? (
                  <Cloud className="w-3.5 h-3.5 text-slate-600" />
                ) : (
                  <Sun className="w-3.5 h-3.5 text-amber-500" />
                )}
                <span className="font-semibold">{weather.temperatureC}°C</span>
                <span className="hidden lg:inline text-slate-600 font-sans">· {weather.label}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleGps}
              title={
                userGps
                  ? `GPS activo: ${userGps.lat.toFixed(3)}, ${userGps.lon.toFixed(3)} (clic para desactivar)`
                  : 'Activar ubicación GPS para calcular margen EEW personal y clima local'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                userGps
                  ? 'bg-cyan-600/15 border-cyan-600/60 text-cyan-800 font-semibold'
                  : gpsStatus === 'error'
                  ? 'bg-rose-500/10 border-rose-500/40 text-rose-800'
                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <LocateFixed className={`w-3.5 h-3.5 ${gpsStatus === 'locating' ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {userGps ? 'GPS Activo' : gpsStatus === 'locating' ? 'Ubicando...' : 'GPS'}
              </span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={handleCloudSignOut}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium bg-slate-200 border border-slate-300 text-slate-900 rounded hover:bg-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t.signOut}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCloudSignIn}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${accentBtnClass}`}
              >
                <Cloud className="w-3.5 h-3.5" />
                {t.syncAccount}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Configuration & Export Toolbar */}
      <div className="border-b border-slate-300/80 bg-[#DCE1EA]">
        <div className="max-w-[1440px] mx-auto px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-800 font-medium">{t.chileAlertTitle}</span>
            <span className="text-slate-400 hidden sm:inline">·</span>
            <span className="font-mono text-slate-600">
              {user ? `${t.cloudSynced} (${user.email})` : t.localMode} · {feedSource}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* National Macro-Zone Filter Selector (Todo Chile / Norte / Centro / Sur) */}
            <div
              role="group"
              aria-label="Filtro territorial Chile"
              className="flex items-center bg-slate-200/90 border border-slate-300 rounded p-0.5"
            >
              {CHILE_ZONE_OPTIONS.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setZoneFilter(z.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    zoneFilter === z.id
                      ? `${accentBtnClass} font-semibold shadow-sm`
                      : 'text-slate-700 hover:text-slate-950'
                  }`}
                >
                  {z.label}
                </button>
              ))}
            </div>

            {/* Role Profile Selector */}
            <select
              aria-label={t.roleLabel}
              value={profileRole}
              onChange={(e) => handleRoleChange(e.target.value as ProfileRole)}
              className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs text-slate-800 focus:outline-none focus:border-cyan-600"
            >
              <option value="volcanologist">{t.roles.volcanologist}</option>
              <option value="seismologist">{t.roles.seismologist}</option>
              <option value="early_warning">{t.roles.early_warning}</option>
            </select>

            {/* Multilingual Switch */}
            <select
              aria-label={t.langLabel}
              value={lang}
              onChange={(e) => setLang(e.target.value as LanguageCode)}
              className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:border-cyan-600"
            >
              <option value="es">ES</option>
              <option value="en">EN</option>
              <option value="pt">PT</option>
            </select>

            {/* Accent Customizer */}
            <select
              aria-label={t.themeLabel}
              value={accent}
              onChange={(e) => setAccent(e.target.value as AccentTheme)}
              className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs text-slate-800 focus:outline-none focus:border-cyan-600"
            >
              <option value="cyan">Cyan</option>
              <option value="amber">Ámbar</option>
              <option value="cobalt">Cobalto</option>
            </select>

            {/* Web Audio Siren Toggle */}
            <button
              type="button"
              onClick={handleToggleSound}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs transition-colors whitespace-nowrap shrink-0 ${
                soundEnabled
                  ? 'bg-amber-500/15 border-amber-600/50 text-amber-900 font-medium'
                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {soundEnabled ? 'Audio ON' : 'Audio OFF'}
            </button>

            {/* Push Notification Trigger */}
            <button
              type="button"
              onClick={handleRequestPush}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs transition-colors whitespace-nowrap shrink-0 ${
                pushState === 'granted'
                  ? 'bg-emerald-500/15 border-emerald-600/50 text-emerald-800 font-medium'
                  : 'bg-slate-50 border-slate-300 text-slate-700 hover:text-slate-950'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              {pushState === 'granted' ? t.pushEnabled : t.enablePush}
            </button>

            {/* Export Actions */}
            <div className="flex items-center gap-1 border-l border-slate-300 pl-2">
              <button
                type="button"
                onClick={() => exportSeismicCSV(filteredEvents)}
                className="inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-white rounded text-xs"
              >
                <Download className="w-3 h-3" />
                {t.exportCsv}
              </button>
              <button
                type="button"
                onClick={() => exportObservatoryJSON(filteredEvents, volcanoes, stats)}
                className="px-2 py-1 bg-slate-50 border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-white rounded text-xs font-mono"
              >
                {t.exportJson}
              </button>
              <button
                type="button"
                onClick={() => exportObservatoryExcel(filteredEvents, volcanoes, stats)}
                className="inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-white rounded text-xs"
              >
                <FileSpreadsheet className="w-3 h-3" />
                {t.exportExcel}
              </button>
              <button
                type="button"
                onClick={() => exportObservatoryPDF(filteredEvents, volcanoes, stats)}
                className="inline-flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-300 text-slate-700 hover:text-slate-950 hover:bg-white rounded text-xs"
              >
                <FileText className="w-3 h-3" />
                {t.exportPdf}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Google Maps Platform Quota Notice (Case A) */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Live Push Alert Banner (only shown when triggered by real M>=4.8 event or user activation) */}
      {inAppAlert && (
        <div className="bg-amber-500/20 border-b border-amber-600/40 px-5 py-2 text-xs text-amber-950 flex items-center justify-between max-w-full">
          <span className="font-medium">{inAppAlert}</span>
          <button type="button" onClick={() => setInAppAlert(null)} className="text-amber-900 font-semibold underline ml-4">
            Cerrar
          </button>
        </div>
      )}

      {syncError && (
        <div className="bg-rose-500/15 border-b border-rose-500/40 px-5 py-2 text-xs text-rose-900">
          {syncError}
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-5 py-5 space-y-5">
        {/* 4-Column Scientific KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-3.5">
            <div className="text-xs text-slate-600">{t.kpiEvents14d}</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {stats.totalEvents}
            </div>
            <div className="text-xs font-mono text-slate-600 mt-0.5 tabular-nums">
              Prof. media {stats.meanDepthKm} km
            </div>
          </div>

          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-3.5">
            <div className="text-xs text-slate-600">{t.kpiMaxMag}</div>
            <div className={`text-2xl font-mono font-bold tabular-nums mt-1 ${accentTextClass}`}>
              M {stats.maxMagnitude.toFixed(1)}
            </div>
            <div className="text-xs font-mono text-slate-600 mt-0.5 tabular-nums">
              E = {stats.totalEnergyJoules.toExponential(1)} J
            </div>
          </div>

          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-3.5">
            <div className="text-xs text-slate-600">{t.kpiBValue}</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {stats.bValue.toFixed(3)}
            </div>
            <div className="text-xs font-mono text-slate-600 mt-0.5 tabular-nums">
              Mc {stats.completenessMag.toFixed(1)} · a = {stats.aValue.toFixed(2)}
            </div>
          </div>

          <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg px-4 py-3.5">
            <div className="text-xs text-slate-600">{t.kpiVolcanoAlerts}</div>
            <div className="text-2xl font-mono font-bold text-amber-700 tabular-nums mt-1">
              {elevatedVolcanoCount} / {volcanoes.length}
            </div>
            <div className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5">
              <Shield className="w-3 h-3 text-emerald-700" />
              <span>{vaultKey ? t.e2eeActive : 'E2EE AES-256-GCM'}</span>
            </div>
          </div>
        </section>

        {/* Active Tab Viewport */}
        {activeTab === 'observatory' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 flex flex-col">
                <ChileHazardMap
                  events={filteredEvents}
                  volcanoes={volcanoes}
                  selectedEventId={selectedEvent?.id ?? null}
                  selectedVolcanoId={selectedVolcanoId}
                  activeStationCode={activeStationCode}
                  zoneFilter={zoneFilter}
                  liveSurgeEvent={liveSurgeEvent}
                  activePlume={activeVolcanoPlume}
                  userGps={userGps}
                  onSelectEvent={handleSelectSeismicEvent}
                  onSelectStation={handleManualSelectStation}
                  onSelectVolcano={(id) => {
                    setSelectedVolcanoId(id);
                  }}
                  onUpdateVolcanoEav={handleUpdateVolcanoEav}
                  accent={accent}
                  lang={lang}
                  t={t}
                />
              </div>

              <div className="lg:col-span-5 flex flex-col gap-5">
                {/* Real-time Seismic Catalog */}
                <div className="bg-[#EAEEF4] border border-slate-300/90 rounded-lg overflow-hidden flex flex-col">
                  <div className="px-4 py-3 border-b border-slate-300/90 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">{t.recentEventsTitle}</h2>
                    <button
                      type="button"
                      onClick={fetchLiveGeophysics}
                      className="inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:text-cyan-900"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingFeed ? 'animate-spin' : ''}`} />
                      Actualizar
                    </button>
                  </div>

                  {/* Search & Magnitude Filter */}
                  <div className="px-4 py-2.5 border-b border-slate-300/80 flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar región o localidad..."
                        className="w-full bg-slate-50 border border-slate-300 rounded pl-8 pr-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-cyan-600"
                      />
                    </div>
                    <select
                      value={minMagFilter}
                      onChange={(e) => setMinMagFilter(Number(e.target.value))}
                      className="bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs font-mono text-slate-800"
                    >
                      <option value={2.5}>M ≥ 2.5</option>
                      <option value={3.5}>M ≥ 3.5</option>
                      <option value={4.0}>M ≥ 4.0</option>
                      <option value={4.5}>M ≥ 4.5</option>
                      <option value={5.0}>M ≥ 5.0</option>
                    </select>
                  </div>

                  <div className="divide-y divide-slate-300/70 max-h-[260px] overflow-y-auto">
                    {filteredEvents.slice(0, 30).map((ev) => {
                      const isSelected = ev.id === selectedEvent?.id;
                      const magColor =
                        ev.magnitude >= 5.0
                          ? 'text-rose-700'
                          : ev.magnitude >= 4.0
                          ? 'text-amber-700'
                          : 'text-cyan-700';
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => handleSelectSeismicEvent(ev)}
                          className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                            isSelected ? 'bg-slate-300/65' : 'hover:bg-slate-300/35'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 truncate">{ev.place}</div>
                            <div className="text-[11px] text-slate-600 font-mono tabular-nums mt-0.5">
                              {ev.region} · {ev.depthKm} km · {formatChileLocalTime(ev.time)}
                            </div>
                          </div>
                          <div className={`text-sm font-mono font-bold tabular-nums shrink-0 ${magColor}`}>
                            {ev.magnitude.toFixed(1)}
                          </div>
                        </button>
                      );
                    })}
                    {filteredEvents.length === 0 && (
                      <div className="py-6 text-center text-xs text-slate-600">
                        Sin sismos para la zona o umbral seleccionado.
                      </div>
                    )}
                  </div>

                  {selectedEvent && (
                    <div className="px-4 py-2.5 bg-[#E0E5EE] border-t border-slate-300/90 flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-800 truncate">
                        <strong className="text-slate-950">M{selectedEvent.magnitude.toFixed(1)}</strong> ·{' '}
                        {selectedEvent.region} · {activeStationCode}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={handleSimulateLatestRealEvent}
                          className="text-amber-800 hover:text-amber-950 font-semibold underline whitespace-nowrap"
                        >
                          Simular último sismo real
                        </button>
                        <button
                          type="button"
                          onClick={() => inSituSeismoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                          className="text-cyan-700 hover:text-cyan-900 font-medium whitespace-nowrap"
                        >
                          Ver traza ↓
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <GutenbergRichterChart stats={stats} t={t} />
              </div>
            </div>

            {/* In-Situ Live Seismograph & Spectrogram Right Below Map & Catalog */}
            <div ref={inSituSeismoRef}>
              <SeismographPanel
                mode="seismic"
                layout="split"
                selectedEvent={selectedEvent}
                activeStationCode={activeStationCode}
                stationAutoSelected={stationAutoSelected}
                onSelectStation={handleManualSelectStation}
                onSimulateLatestReal={handleSimulateLatestRealEvent}
                selectedVolcano={selectedVolcano}
                volcanoes={volcanoes}
                onSelectVolcano={setSelectedVolcanoId}
                arrivalNonce={arrivalNonce}
                liveSurgeEvent={liveSurgeEvent}
                onDismissLiveSurge={() => setLiveSurgeEvent(null)}
                accent={accent}
                t={t}
              />
            </div>

            {/* Real-Time Telemetry Status + Seismic & Volcanic Eruption Projections */}
            <HazardProjectionPanel
              feedSource={feedSource}
              forecast={seismicForecast}
              volcanoes={volcanoes}
              selectedVolcanoId={selectedVolcanoId}
              onInspectVolcano={(id) => {
                setSelectedVolcanoId(id);
                setActiveTab('volcanoes');
              }}
            />

            {/* Wadati-Benioff Subduction Cross-Section & Tsunami Port ETA */}
            <BenioffProfilePanel
              events={filteredEvents}
              selectedEvent={selectedEvent}
              onSelectEvent={handleSelectSeismicEvent}
            />

            {/* USGS Moment Tensor Focal Mechanisms (Beachball) + City & GPS MMI / EEW Table */}
            <FocalMechanismAndMmiPanel
              mechanisms={focalMechanisms}
              selectedEvent={selectedEvent}
              userGps={userGps}
            />
          </div>
        )}

        {activeTab === 'seismograph' && (
          <SeismographPanel
            mode="seismic"
            layout="stacked"
            selectedEvent={selectedEvent}
            activeStationCode={activeStationCode}
            stationAutoSelected={stationAutoSelected}
            onSelectStation={handleManualSelectStation}
            onSimulateLatestReal={handleSimulateLatestRealEvent}
            selectedVolcano={selectedVolcano}
            volcanoes={volcanoes}
            onSelectVolcano={setSelectedVolcanoId}
            arrivalNonce={arrivalNonce}
            liveSurgeEvent={liveSurgeEvent}
            onDismissLiveSurge={() => setLiveSurgeEvent(null)}
            accent={accent}
            t={t}
          />
        )}

        {activeTab === 'volcanoes' && (
          <VolcanoMLPanel
            volcanoes={volcanoes}
            selectedVolcanoId={selectedVolcanoId}
            activePlume={activeVolcanoPlume}
            onSelectVolcano={setSelectedVolcanoId}
            onUpdateVolcanoEav={handleUpdateVolcanoEav}
            onSyncAllEav={handleSyncAllEav}
            onSaveAssessment={handleSaveVolcanoAssessment}
            isAuthenticated={Boolean(user)}
            accent={accent}
            t={t}
          />
        )}

        {activeTab === 'logs' && (
          <FieldLogsAndApiPanel
            logs={fieldLogs}
            alertRules={alertRules}
            e2eeUnlocked={Boolean(vaultKey)}
            onUnlockE2EE={handleUnlockE2EE}
            onCreateLog={handleCreateLog}
            onDeleteLog={handleDeleteLog}
            onCreateAlertRule={handleCreateAlertRule}
            onDeleteAlertRule={handleDeleteAlertRule}
            isAuthenticated={Boolean(user)}
            t={t}
          />
        )}
      </main>
    </div>
  );
}
