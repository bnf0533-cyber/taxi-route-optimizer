import { useEffect, useState } from 'react';
import {
  CarTaxiFront,
  ClipboardPaste,
  Crosshair,
  Flag,
  Loader2,
  MapPin,
  Phone,
  Route,
  Settings,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { OptimizeRouteResponse, StopInput } from '../shared/types';
import { AddressAutocomplete } from './components/AddressAutocomplete';
import { DriveModeView } from './components/DriveModeView';
import { SettingsModal } from './components/SettingsModal';
import { WhatsAppPasteModal } from './components/WhatsAppPasteModal';
import {
  fetchOptimizeRoute,
  fetchReverseGeocode,
  fetchServerConfig,
  getPreferredNavApp,
  getStoredGoogleApiKey,
  getStoredTomTomApiKey,
  type PreferredNavApp,
} from './utils/api';

const DEMO_START: StopInput = {
  id: 'demo-start',
  address: 'כיכר רבין, תל אביב-יפו',
  lat: 32.0809,
  lng: 34.7806,
};

const DEMO_STOPS: StopInput[] = [
  {
    id: 'demo-1',
    address: 'שדרות רוטשילד 45, תל אביב-יפו',
    lat: 32.0637,
    lng: 34.7734,
    passengerName: 'דני כהן',
    phone: '050-1234567',
  },
  {
    id: 'demo-2',
    address: 'דרך נמיר 150, תל אביב-יפו',
    lat: 32.1045,
    lng: 34.7924,
    passengerName: 'שרה לוי',
  },
  {
    id: 'demo-3',
    address: 'רחוב יגאל אלון 94, תל אביב-יפו',
    lat: 32.0699,
    lng: 34.7937,
    passengerName: 'יוסי מזרחי',
    phone: '054-7654321',
  },
  {
    id: 'demo-4',
    address: 'רחוב דיזנגוף 220, תל אביב-יפו',
    lat: 32.0882,
    lng: 34.7745,
    passengerName: 'מיכל אברהם',
  },
];

export function App() {
  const [hasServerGoogleKey, setHasServerGoogleKey] = useState(false);
  const [hasServerTomTomKey, setHasServerTomTomKey] = useState(false);
  const [hasClientTomTomKey, setHasClientTomTomKey] = useState(() => Boolean(getStoredTomTomApiKey()));
  const [hasClientGoogleKey, setHasClientGoogleKey] = useState(() => Boolean(getStoredGoogleApiKey()));
  const [preferredNav, setPreferredNav] = useState<PreferredNavApp>(getPreferredNavApp);

  const [startPoint, setStartPoint] = useState<StopInput | null>(null);
  const [stops, setStops] = useState<StopInput[]>([]);
  const [useFixedEnd, setUseFixedEnd] = useState(false);
  const [endPoint, setEndPoint] = useState<StopInput | null>(null);

  const [gpsLoading, setGpsLoading] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [routeResult, setRouteResult] = useState<OptimizeRouteResponse | null>(null);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());

  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const hasTomTomLive = hasServerTomTomKey || hasClientTomTomKey;
  const hasGoogleLive = hasServerGoogleKey || hasClientGoogleKey;
  const hasAnyLiveTraffic = hasTomTomLive || hasGoogleLive;

  useEffect(() => {
    fetchServerConfig()
      .then((cfg) => {
        setHasServerGoogleKey(cfg.hasServerGoogleKey);
        setHasServerTomTomKey(Boolean(cfg.hasServerTomTomKey));
      })
      .catch(() => {});
  }, []);

  const handleUseCurrentGps = () => {
    setError(null);
    if (!navigator.geolocation) {
      setError('הדפדפן אינו תומך באיתור מיקום GPS. ניתן להקליד כתובת יציאה ידנית.');
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        try {
          const address = await fetchReverseGeocode(latitude, longitude);
          setStartPoint({
            id: `gps-${Date.now()}`,
            address,
            lat: latitude,
            lng: longitude,
          });
        } catch {
          setStartPoint({
            id: `gps-${Date.now()}`,
            address: `המיקום שלי (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
            lat: latitude,
            lng: longitude,
          });
        } finally {
          setGpsLoading(false);
        }
      },
      () => {
        setGpsLoading(false);
        setError('לא התקבלה הרשאת מיקום GPS. אשר גישה למיקום או הקלד את כתובת היציאה.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleAddStop = (res: { address: string; lat: number; lng: number }) => {
    setStops((prev) => [
      ...prev,
      {
        id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        address: res.address,
        lat: res.lat,
        lng: res.lng,
      },
    ]);
    setError(null);
  };

  const handleRemoveStop = (id: string) => {
    setStops((prev) => prev.filter((s) => s.id !== id));
  };

  const handleLoadDemo = () => {
    setStartPoint(DEMO_START);
    setStops(DEMO_STOPS);
    setUseFixedEnd(false);
    setEndPoint(null);
    setError(null);
  };

  const handleOptimize = async () => {
    setError(null);
    if (!startPoint) {
      setError('יש לבחור נקודת יציאה (מיקום GPS נוכחי או כתובת).');
      return;
    }
    if (stops.length === 0) {
      setError('יש להוסיף לפחות תחנה אחת למסלול.');
      return;
    }
    if (useFixedEnd && !endPoint) {
      setError('בחרת "יעד סופי קבוע" — יש לבחור כתובת סיום או לכבות את האפשרות.');
      return;
    }

    setOptimizing(true);
    try {
      const result = await fetchOptimizeRoute({
        start: startPoint,
        stops,
        end: useFixedEnd ? endPoint : null,
      });
      setRouteResult(result);
      setCompletedIds(new Set());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בחישוב המסלול');
    } finally {
      setOptimizing(false);
    }
  };

  const handleToggleComplete = (stopId: string) => {
    setCompletedIds((prev) => {
      const next = new Set(prev);
      if (next.has(stopId)) {
        next.delete(stopId);
      } else {
        next.add(stopId);
      }
      return next;
    });
  };

  const handleRefreshRemainingTraffic = async () => {
    if (!routeResult) return;

    const remainingStops = routeResult.orderedStops.filter(
      (s) => s.role !== 'start' && !completedIds.has(s.id)
    );
    if (remainingStops.length === 0) return;

    // Start from the most recently completed stop, or the original start
    const completedInOrder = routeResult.orderedStops.filter((s) => completedIds.has(s.id));
    const newStart: StopInput =
      completedInOrder.length > 0
        ? completedInOrder[completedInOrder.length - 1]
        : routeResult.orderedStops[0];

    const fixedEndStop = remainingStops.find((s) => s.role === 'end') || null;
    const midStops = remainingStops.filter((s) => s.role !== 'end');

    setRefreshing(true);
    setError(null);
    try {
      const updated = await fetchOptimizeRoute({
        start: newStart,
        stops: midStops.length > 0 ? midStops : fixedEndStop ? [fixedEndStop] : [],
        end: midStops.length > 0 ? fixedEndStop : null,
      });
      setRouteResult(updated);
      setCompletedIds(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה ברענון המסלול');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <CarTaxiFront size={22} />
            </div>
            <div>
              <h1 className="brand-title">מונית חכמה</h1>
              <p className="brand-subtitle">סידור תחנות מהיר לפי תנועה</p>
            </div>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className={`engine-badge ${hasAnyLiveTraffic ? 'live' : ''}`}
              onClick={() => setShowSettingsModal(true)}
              title="הגדרות מנוע תנועה"
            >
              {hasTomTomLive
                ? 'תנועה חיה (TomTom)'
                : hasGoogleLive
                  ? 'תנועה חיה (Google)'
                  : 'מצב חינמי'}
            </button>
            <button
              id="btn-open-settings"
              type="button"
              className="icon-btn"
              onClick={() => setShowSettingsModal(true)}
              aria-label="הגדרות"
            >
              <Settings size={20} />
            </button>
          </div>
        </div>
      </header>

      <main className="app-main">
        {error && (
          <div className="alert alert-error" style={{ maxWidth: routeResult ? '100%' : 680, margin: '0 auto 14px' }}>
            <span>{error}</span>
          </div>
        )}

        {routeResult ? (
          <DriveModeView
            route={routeResult}
            completedIds={completedIds}
            preferredNav={preferredNav}
            refreshing={refreshing}
            onToggleComplete={handleToggleComplete}
            onRefreshTraffic={handleRefreshRemainingTraffic}
            onBackToEdit={() => setRouteResult(null)}
          />
        ) : (
          <div className="planner-layout">
            {/* Step 1: Start Location */}
            <section className="panel" aria-label="נקודת יציאה">
              <div className="panel-header">
                <h2 className="panel-title">
                  <span className="step-dot start" />
                  נקודת יציאה
                </h2>
                <button
                  id="btn-use-gps"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleUseCurrentGps}
                  disabled={gpsLoading}
                >
                  {gpsLoading ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Crosshair size={15} style={{ color: 'var(--status-green)' }} />
                  )}
                  המיקום שלי (GPS)
                </button>
              </div>

              {startPoint ? (
                <div className="selected-point">
                  <MapPin size={18} style={{ color: 'var(--status-green)', flexShrink: 0 }} />
                  <div className="selected-point-text">
                    <div className="selected-point-address">{startPoint.address}</div>
                    <div className="selected-point-meta">נקודת התחלה מוגדרת</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setStartPoint(null)}
                  >
                    החלף
                  </button>
                </div>
              ) : (
                <AddressAutocomplete
                  id="input-start-address"
                  placeholder="הקלד כתובת יציאה (למשל: כיכר רבין תל אביב)..."
                  onSelect={(res) => {
                    setStartPoint({
                      id: `start-${Date.now()}`,
                      address: res.address,
                      lat: res.lat,
                      lng: res.lng,
                    });
                    setError(null);
                  }}
                />
              )}
            </section>

            {/* Step 2: Stops List */}
            <section className="panel" aria-label="תחנות לעצירה">
              <div className="panel-header">
                <h2 className="panel-title">
                  <span className="step-dot stop" />
                  תחנות וכתובות ({stops.length})
                </h2>
                <div style={{ display: 'flex', gap: 6 }}>
                  {stops.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setStops([])}
                    >
                      נקה
                    </button>
                  )}
                  <button
                    id="btn-open-whatsapp-paste"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowWhatsAppModal(true)}
                  >
                    <ClipboardPaste size={15} style={{ color: 'var(--accent-taxi)' }} />
                    הדבק מוואטסאפ
                  </button>
                </div>
              </div>

              <AddressAutocomplete
                id="input-add-stop"
                placeholder="חפש והוסף כתובת עצירה..."
                clearOnSelect
                onSelect={handleAddStop}
              />

              {stops.length === 0 ? (
                <div className="empty-stops">
                  <p style={{ margin: '0 0 10px' }}>
                    הוסף 2 כתובות או יותר כדי שהאפליקציה תסדר אותן בסדר הכי מהיר.
                  </p>
                  <button
                    id="btn-load-demo"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleLoadDemo}
                  >
                    <Sparkles size={15} style={{ color: 'var(--accent-taxi)' }} />
                    טען נסיעה לדוגמה (4 תחנות בתל אביב)
                  </button>
                </div>
              ) : (
                <div className="stops-list">
                  {stops.map((stop, idx) => (
                    <div key={stop.id} className="stop-row">
                      <div className="stop-num">{idx + 1}</div>
                      <div className="stop-info">
                        <div className="stop-address">{stop.address}</div>
                        {(stop.passengerName || stop.phone || stop.note) && (
                          <div className="stop-tags">
                            {stop.passengerName && (
                              <span className="tag">
                                <User size={11} />
                                {stop.passengerName}
                              </span>
                            )}
                            {stop.phone && (
                              <span className="tag">
                                <Phone size={11} />
                                {stop.phone}
                              </span>
                            )}
                            {stop.note && <span className="tag">{stop.note}</span>}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="remove-btn"
                        aria-label={`הסר את ${stop.address}`}
                        onClick={() => handleRemoveStop(stop.id)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Step 3: Optional Fixed Final Destination */}
            <section className="panel" aria-label="יעד סופי קבוע">
              <div className="toggle-row">
                <h2 className="panel-title">
                  <span className="step-dot end" />
                  יעד סופי קבוע?
                </h2>
                <button
                  id="btn-toggle-fixed-end"
                  type="button"
                  className={`toggle-btn ${useFixedEnd ? 'active' : ''}`}
                  onClick={() => {
                    setUseFixedEnd((prev) => !prev);
                    if (useFixedEnd) setEndPoint(null);
                  }}
                >
                  <Flag size={14} />
                  {useFixedEnd ? 'מופעל (איסוף ליעד)' : 'כבוי (פיזור חופשי)'}
                </button>
              </div>

              {useFixedEnd ? (
                <div style={{ marginTop: 12 }}>
                  {endPoint ? (
                    <div className="selected-point">
                      <Flag size={18} style={{ color: 'var(--status-red)', flexShrink: 0 }} />
                      <div className="selected-point-text">
                        <div className="selected-point-address">{endPoint.address}</div>
                        <div className="selected-point-meta">המסלול תמיד יסתיים כאן</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEndPoint(null)}
                      >
                        החלף
                      </button>
                    </div>
                  ) : (
                    <AddressAutocomplete
                      id="input-end-address"
                      placeholder="הקלד יעד סופי (למשל: נמל התעופה בן גוריון)..."
                      onSelect={(res) => {
                        setEndPoint({
                          id: `end-${Date.now()}`,
                          address: res.address,
                          lat: res.lat,
                          lng: res.lng,
                        });
                        setError(null);
                      }}
                    />
                  )}
                </div>
              ) : (
                <p className="field-help" style={{ marginTop: 8 }}>
                  במצב פיזור חופשי האפליקציה בוחרת אוטומטית איזו תחנה הכי משתלם להשאיר לסוף.
                </p>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Sticky Primary CTA in Planner Mode */}
      {!routeResult && (
        <div className="sticky-cta">
          <div className="sticky-cta-inner">
            <button
              id="btn-optimize-route"
              type="button"
              className="btn btn-primary btn-lg"
              onClick={handleOptimize}
              disabled={optimizing || !startPoint || stops.length === 0}
            >
              {optimizing ? (
                <>
                  <Loader2 size={21} className="spin" />
                  בודק תנועה ומסדר תחנות...
                </>
              ) : (
                <>
                  <Route size={21} />
                  חשב מסלול אופטימלי ({stops.length} תחנות)
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {showWhatsAppModal && (
        <WhatsAppPasteModal
          onClose={() => setShowWhatsAppModal(false)}
          onAddStops={(added) => setStops((prev) => [...prev, ...added])}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          hasServerGoogleKey={hasServerGoogleKey}
          hasServerTomTomKey={hasServerTomTomKey}
          onClose={() => setShowSettingsModal(false)}
          onSaved={(nav, hasTomTomKey, hasGoogleKey) => {
            setPreferredNav(nav);
            setHasClientTomTomKey(hasTomTomKey);
            setHasClientGoogleKey(hasGoogleKey);
          }}
        />
      )}
    </div>
  );
}

export default App;
