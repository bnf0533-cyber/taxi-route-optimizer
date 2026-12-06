import { useState } from 'react';
import { CheckCircle2, ClipboardPaste, Loader2, X, XCircle } from 'lucide-react';
import type { GeocodeBatchItemResult, StopInput } from '../../shared/types';
import { fetchGeocodeBatch } from '../utils/api';
import { parseWhatsAppAddressList } from '../utils/whatsappParser';

interface WhatsAppPasteModalProps {
  onClose: () => void;
  onAddStops: (stops: StopInput[]) => void;
}

const SAMPLE_LIST = `1. דיזנגוף 100 תל אביב - דני (050-1234567)
2. רוטשילד 45 תל אביב - שרה
3. אבן גבירול 70 תל אביב - יוסי
4. יגאל אלון 94 תל אביב - מיכל`;

export function WhatsAppPasteModal({ onClose, onAddStops }: WhatsAppPasteModalProps) {
  const [rawText, setRawText] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GeocodeBatchItemResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAnalyze = async () => {
    setError(null);
    const parsed = parseWhatsAppAddressList(rawText);
    if (parsed.length === 0) {
      setError('לא זוהו כתובות בטקסט. הדבק כתובת אחת בכל שורה.');
      return;
    }

    setLoading(true);
    try {
      const geocoded = await fetchGeocodeBatch(parsed);
      setResults(geocoded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בפענוח הכתובות');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!results) return;
    const validStops: StopInput[] = results
      .filter((r) => r.success && r.lat !== undefined && r.lng !== undefined)
      .map((r, idx) => ({
        id: `wa-${Date.now()}-${idx}`,
        address: r.resolvedAddress || r.query,
        lat: r.lat!,
        lng: r.lng!,
        passengerName: r.passengerName,
        phone: r.phone,
        note: r.note,
      }));
    if (validStops.length > 0) {
      onAddStops(validStops);
    }
    onClose();
  };

  const validCount = results ? results.filter((r) => r.success).length : 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="הדבקת רשימת כתובות">
      <div className="modal-card">
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ClipboardPaste size={20} style={{ color: 'var(--accent-taxi)' }} />
            הדבקת רשימת כתובות מוואטסאפ
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="סגור">
            <X size={18} />
          </button>
        </div>

        {!results ? (
          <>
            <label htmlFor="whatsapp-paste-input" className="field-label">
              הדבק כאן הודעה עם כתובות (שורה לכל תחנה):
            </label>
            <textarea
              id="whatsapp-paste-input"
              className="textarea-input"
              placeholder={'לדוגמה:\n1. דיזנגוף 100 תל אביב - דני (050-1234567)\n2. רוטשילד 45 תל אביב - שרה'}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
            <p className="field-help">
              המערכת מנקה אוטומטית מספורים ואימוג׳ים, ושומרת שמות נוסעים ומספרי טלפון לחיוג מהיר.
            </p>

            <div className="quick-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRawText(SAMPLE_LIST)}
              >
                טען רשימה לדוגמה (תל אביב)
              </button>
            </div>

            {error && (
              <div className="alert alert-error" style={{ marginTop: 12 }}>
                {error}
              </div>
            )}

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                ביטול
              </button>
              <button
                id="btn-analyze-whatsapp"
                type="button"
                className="btn btn-primary"
                onClick={handleAnalyze}
                disabled={loading || rawText.trim().length < 3}
              >
                {loading ? (
                  <>
                    <Loader2 size={18} className="spin" />
                    מאתר כתובות...
                  </>
                ) : (
                  'אתר כתובות ברשימה'
                )}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="field-help" style={{ marginTop: 0, marginBottom: 8 }}>
              זוהו <strong>{validCount}</strong> מתוך <strong>{results.length}</strong> כתובות בהצלחה:
            </p>
            <div className="batch-preview">
              {results.map((item, idx) => (
                <div key={idx} className={`batch-row ${item.success ? 'ok' : 'fail'}`}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>
                      {item.success ? item.resolvedAddress : item.query}
                    </div>
                    {(item.passengerName || item.phone) && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {[item.passengerName, item.phone].filter(Boolean).join(' • ')}
                      </div>
                    )}
                    {!item.success && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--status-red)', marginTop: 2 }}>
                        {item.error}
                      </div>
                    )}
                  </div>
                  {item.success ? (
                    <CheckCircle2 size={20} style={{ color: 'var(--status-green)', flexShrink: 0 }} />
                  ) : (
                    <XCircle size={20} style={{ color: 'var(--status-red)', flexShrink: 0 }} />
                  )}
                </div>
              ))}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setResults(null)}>
                חזור לעריכה
              </button>
              <button
                id="btn-confirm-whatsapp-stops"
                type="button"
                className="btn btn-primary"
                onClick={handleConfirm}
                disabled={validCount === 0}
              >
                הוסף {validCount} תחנות למסלול
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
