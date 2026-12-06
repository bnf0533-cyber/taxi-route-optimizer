import { useState } from 'react';
import { KeyRound, Navigation, Settings, X } from 'lucide-react';
import {
  getPreferredNavApp,
  getStoredGoogleApiKey,
  setPreferredNavApp,
  setStoredGoogleApiKey,
  type PreferredNavApp,
} from '../utils/api';

interface SettingsModalProps {
  hasServerGoogleKey: boolean;
  onClose: () => void;
  onSaved: (preferredNav: PreferredNavApp, hasClientKey: boolean) => void;
}

export function SettingsModal({ hasServerGoogleKey, onClose, onSaved }: SettingsModalProps) {
  const [apiKey, setApiKey] = useState(getStoredGoogleApiKey);
  const [navApp, setNavApp] = useState<PreferredNavApp>(getPreferredNavApp);

  const handleSave = () => {
    setStoredGoogleApiKey(apiKey);
    setPreferredNavApp(navApp);
    onSaved(navApp, Boolean(apiKey.trim()));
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
          <div>
            <label htmlFor="google-api-key-input" className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={16} style={{ color: 'var(--accent-taxi)' }} />
              מפתח Google Maps API (לעומסי תנועה בזמן אמת)
            </label>
            {hasServerGoogleKey && (
              <div className="alert alert-info" style={{ marginBottom: 8 }}>
                כבר מוגדר מפתח Google Maps בשרת! אפשר להשאיר את השדה ריק.
              </div>
            )}
            <div className="input-row">
              <input
                id="google-api-key-input"
                type="password"
                dir="ltr"
                className="text-input"
                placeholder="AIzaSy..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
            <p className="field-help">
              כאשר מוזן מפתח מ-Google Cloud (עם הרשאות <strong>Routes API</strong>,{' '}
              <strong>Places API New</strong> ו-<strong>Geocoding API</strong>), האפליקציה מחשבת
              את סדר התחנות לפי עומסי התנועה והפקקים בזמן אמת. ללא מפתח, האפליקציה פועלת מיד במנוע
              החינמי לפי כבישים וזמן נסיעה רגיל.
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
