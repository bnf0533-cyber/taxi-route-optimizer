import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  ExternalLink,
  Navigation,
  Phone,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import type { OptimizeRouteResponse } from '../../shared/types';
import type { PreferredNavApp } from '../utils/api';
import {
  buildGoogleMapsFullRouteUrl,
  buildGoogleMapsSingleUrl,
  buildWazeUrl,
  formatDistanceHe,
  formatDurationHe,
  formatTimeHe,
  getTrafficLabelHe,
} from '../utils/navigation';
import { RouteMap } from './RouteMap';

interface DriveModeViewProps {
  route: OptimizeRouteResponse;
  completedIds: Set<string>;
  preferredNav: PreferredNavApp;
  refreshing: boolean;
  onToggleComplete: (stopId: string) => void;
  onRefreshTraffic: () => void;
  onBackToEdit: () => void;
}

export function DriveModeView({
  route,
  completedIds,
  preferredNav,
  refreshing,
  onToggleComplete,
  onRefreshTraffic,
  onBackToEdit,
}: DriveModeViewProps) {
  const finalStop = route.orderedStops[route.orderedStops.length - 1];
  const remainingWaypoints = route.orderedStops.filter(
    (s) => s.role !== 'start' && !completedIds.has(s.id)
  );
  const nextActiveStopId = remainingWaypoints[0]?.id;

  const fullGoogleUrl = buildGoogleMapsFullRouteUrl(route.orderedStops);

  return (
    <div className="drive-layout">
      <div className="drive-list-column" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Summary Card */}
        <section className="panel summary-panel">
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <button
              id="btn-back-to-planner"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onBackToEdit}
            >
              <ArrowRight size={16} />
              ערוך כתובות
            </button>
            <span className={`engine-badge ${route.liveTraffic ? 'live' : ''}`}>
              {route.liveTraffic
                ? route.provider === 'tomtom'
                  ? 'תנועה בזמן אמת (TomTom)'
                  : 'תנועה בזמן אמת (Google)'
                : 'מסלול כבישים רגיל (חינמי)'}
            </span>
          </div>

          {route.warning && (
            <div className="alert alert-warn">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{route.warning}</span>
            </div>
          )}

          {!route.liveTraffic && !route.warning && (
            <div className="alert alert-info">
              <span>
                המסלול מסודר לפי כבישים וזמן נסיעה רגיל. לחישוב לפי פקקים בזמן אמת (חינם ללא כרטיס אשראי) — הזן מפתח TomTom בהגדרות (למעלה משמאל).
              </span>
            </div>
          )}

          <div className="summary-stats">
            <div className="stat-box">
              <div className="stat-value">{formatDurationHe(route.totalDurationSeconds)}</div>
              <div className="stat-label">זמן כולל</div>
            </div>
            <div className="stat-box">
              <div className="stat-value">{formatDistanceHe(route.totalDistanceMeters)}</div>
              <div className="stat-label">מרחק כולל</div>
            </div>
            <div className="stat-box">
              <div className="stat-value">{finalStop ? formatTimeHe(finalStop.arrivalEtaIso) : '--:--'}</div>
              <div className="stat-label">סיום משוער</div>
            </div>
          </div>

          {route.savedDurationSeconds >= 60 && (
            <div className="savings-banner">
              <Sparkles size={18} />
              <span>
                חסכת {formatDurationHe(route.savedDurationSeconds)}
                {route.savedDistanceMeters >= 300
                  ? ` ו-${formatDistanceHe(route.savedDistanceMeters)}`
                  : ''}{' '}
                לעומת הסדר המקורי!
              </span>
            </div>
          )}

          <div className="drive-toolbar">
            <button
              id="btn-refresh-traffic"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRefreshTraffic}
              disabled={refreshing || remainingWaypoints.length === 0}
              style={{ flex: '1 1 auto' }}
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
              {refreshing ? 'מחשב מחדש...' : 'רענן מסלול לתחנות הנותרות'}
            </button>
            <a
              id="btn-full-google-route"
              href={fullGoogleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost btn-sm"
              style={{ flex: '1 1 auto' }}
            >
              <ExternalLink size={15} />
              כל המסלול ב-Google Maps
            </a>
          </div>
        </section>

        {/* Ordered Timeline */}
        <section className="timeline" aria-label="סדר תחנות מומלץ">
          {route.orderedStops.map((stop) => {
            const isStart = stop.role === 'start';
            const isDone = completedIds.has(stop.id);
            const isNext = stop.id === nextActiveStopId;
            const leg = stop.legFromPrevious;

            const wazeUrl = buildWazeUrl(stop.lat, stop.lng);
            const googleUrl = buildGoogleMapsSingleUrl(stop.lat, stop.lng);

            return (
              <article
                key={stop.id}
                className={`drive-stop-card ${isNext ? 'active-next' : ''} ${isDone ? 'completed' : ''}`}
              >
                <div className="drive-stop-top">
                  <div className={`drive-badge ${isStart ? 'start' : isDone ? 'done' : 'waypoint'}`}>
                    {isStart ? 'מ' : isDone ? <Check size={18} /> : stop.orderIndex}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: isNext ? 'var(--accent-taxi)' : 'var(--text-secondary)' }}>
                        {isStart
                          ? 'נקודת יציאה'
                          : isNext
                            ? `התחנה הבאה • #${stop.orderIndex}`
                            : stop.role === 'end'
                              ? `יעד סופי • #${stop.orderIndex}`
                              : `תחנה #${stop.orderIndex}`}
                      </span>
                      {!isStart && (
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={13} />
                          הגעה {formatTimeHe(stop.arrivalEtaIso)}
                        </span>
                      )}
                    </div>

                    <div className="stop-address" style={{ marginTop: 3, fontSize: '1.02rem' }}>
                      {stop.address}
                    </div>

                    {(stop.passengerName || stop.phone || stop.note) && (
                      <div className="stop-tags" style={{ marginTop: 6 }}>
                        {stop.passengerName && (
                          <span className="tag">
                            <User size={12} />
                            {stop.passengerName}
                          </span>
                        )}
                        {stop.note && <span className="tag">{stop.note}</span>}
                        {stop.phone && (
                          <a
                            href={`tel:${stop.phone}`}
                            className="tag"
                            style={{ color: 'var(--accent-taxi)', textDecoration: 'none', fontWeight: 700 }}
                          >
                            <Phone size={12} />
                            {stop.phone}
                          </a>
                        )}
                      </div>
                    )}

                    {leg && (
                      <div className="drive-stop-meta">
                        <span>{formatDurationHe(leg.durationSeconds)}</span>
                        <span>•</span>
                        <span>{formatDistanceHe(leg.distanceMeters)}</span>
                        <span className={`traffic-pill ${leg.trafficLevel}`}>
                          {getTrafficLabelHe(leg.trafficLevel, leg.delaySeconds)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {!isStart && (
                  <div className="drive-stop-actions">
                    {preferredNav === 'waze' ? (
                      <>
                        <a
                          href={wazeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-waze btn-sm"
                        >
                          <Navigation size={16} />
                          נווט ב-Waze
                        </a>
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          Google Maps
                        </a>
                      </>
                    ) : (
                      <>
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-primary btn-sm"
                        >
                          <Navigation size={16} />
                          נווט ב-Google Maps
                        </a>
                        <a
                          href={wazeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-waze btn-sm"
                        >
                          Waze
                        </a>
                      </>
                    )}

                    <button
                      type="button"
                      className={`btn btn-sm ${isDone ? 'btn-ghost' : 'btn-success'}`}
                      onClick={() => onToggleComplete(stop.id)}
                    >
                      <Check size={16} />
                      {isDone ? 'בטל סימון' : 'הגעתי'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      </div>

      {/* Interactive Map Column */}
      <div className="drive-map-column">
        <RouteMap
          stops={route.orderedStops}
          polyline={route.polyline}
          completedIds={completedIds}
        />
      </div>
    </div>
  );
}
