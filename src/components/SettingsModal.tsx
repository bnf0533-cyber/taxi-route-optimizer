import { useState } from 'react';
import { ExternalLink, KeyRound, Navigation, Settings, Sparkles, X } from 'lucide-react';
import {
  getPreferredNavApp,
  getStoredGoogleApiKey,
  getStoredTomTomApiKey,
  setPreferredNavApp,
  setStoredGoogleApiKey,
  setStoredTomTomApiKey,
  type PreferredNavApp,
} from '../utils/api';

interface SettingsModalProps {
  hasServerGoogleKey: boolean;
  hasServerTomTomKey: boolean;
  onClose: () => void;
  onSaved: (
    preferredNav: PreferredNavApp,
    hasClientTomTomKey: boolean,
    hasClientGoogleKey: boolean
  ) => void;
}

export function SettingsModal({
  hasServerGoogleKey,
  hasServerTomTomKey,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [tomtomKey, setTomtomKey] = useState(getStoredTomTomApiKey);
  const [googleKey, setGoogleKey] = useState(getStoredGoogleApiKey);
  const [navApp, setNavApp] = useState<PreferredNavApp>(getPreferredNavApp);

  const handleSave = () => {
    setStoredTomTomApiKey(tomtomKey);
    setStoredGoogleApiKey(googleKey);
    setPreferredNavApp(navApp);
    onSaved(navApp, Boolean(tomtomKey.trim()), Boolean(googleKey.trim()));
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="הגדרות">
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={20} style={{ color: 'var(--accent-taxi)' }} />
            הגדרות תנועה וניווט
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="סגור">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* TomTom (Free, No Credit Card) */}
          <div>
            <label
              htmlFor="tomtom-api-key-input"
              className="field-label"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={16} style={{ color: 'var(--status-green)' }} />
                מפתח TomTom API (תנועה חיה — ללא כרטיס אשראי!)
              </span>
            </label>
            {hasServerTomTomKey && (
              <div className="alert alert-info" style={{ marginBottom: 8 }}>
                כבר מוגדר מפתח TomTom בשרת! אפשר להשאיר ריק.
              </div>
            )}
            <div className="input-row">
              <input
                id="tomtom-api-key-input"
                type="password"
                dir="ltr"
                className="text-input"
                placeholder="הדבק כאן מפתח TomTom..."
                value={tomtomKey}
                onChange={(e) => setTomtomKey(e.target.value)}
              />
            </div>
            <p className="field-help">
              <strong>מומלץ (חינמי ללא כרטיס אשראי):</strong> נרשמים בדקה עם אימייל ב-
              <a
                href="https://developer.tomtom.com/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--accent-taxi)', marginInline: 4, display: 'inline-flex', alignItems: 'center', gap: 3 }}
              >
                developer.tomtom.com
                <ExternalLink size={12} />
              </a>
              ← נכנסים ל-Dashboard ← מעתיקים את ה-API Key ומדביקים כאן. כולל אלפי חישובי מסלול
              בחודש עם פקקים ועומסי תנועה בזמן אמת בישראל.
            </p>
          </div>

          {/* Google Maps (Optional alternative) */}
          <div>
            <label
              htmlFor="google-api-key-input"
              className="field-label"
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <KeyRound size={16} style={{ color: 'var(--text-secondary)' }} />
              או: מפתח Google Maps API (אופציונלי)
            </label>
            {hasServerGoogleKey && (
              <div className="alert alert-info" style={{ marginBottom: 8 }}>
                כבר מוגדר מפתח Google Maps בשרת!
              </div>
            )}
            <div className="input-row">
              <input
                id="google-api-key-input"
                type="password"
                dir="ltr"
                className="text-input"
                placeholder="AIzaSy..."
                value={googleKey}
                onChange={(e) => setGoogleKey(e.target.value)}
              />
            </div>
            <p className="field-help">
              דורש Routes API ו-Places API (New) ב-Google Cloud. אם לא מוזן אף מפתח, האפליקציה
              עובדת אוטומטית במנוע החינמי של OpenStreetMap.
            </p>
          </div>

          <div>
            <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Navigation size={16} style={{ color: 'var(--accent-taxi)' }} />
              כפתור הניווט הראשי בכל תחנה
            </span>
            <div className="radio-group">
              <button
                type="button"
                className={`radio-card ${navApp === 'waze' ? 'selected' : ''}`}
                onClick={() => setNavApp('waze')}
              >
                Waze (מומלץ)
              </button>
              <button
                type="button"
                className={`radio-card ${navApp === 'google' ? 'selected' : ''}`}
                onClick={() => setNavApp('google')}
              >
                Google Maps
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            ביטול
          </button>
          <button id="btn-save-settings" type="button" className="btn btn-primary" onClick={handleSave}>
            שמור הגדרות
          </button>
        </div>
      </div>
    </div>
  );
}
