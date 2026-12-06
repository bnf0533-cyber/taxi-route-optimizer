import { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import type { PlaceSuggestion } from '../../shared/types';
import { fetchAutocomplete, fetchPlaceDetails } from '../utils/api';

interface AddressAutocompleteProps {
  id: string;
  placeholder: string;
  onSelect: (result: { address: string; lat: number; lng: number }) => void;
  clearOnSelect?: boolean;
  initialValue?: string;
}

export function AddressAutocomplete({
  id,
  placeholder,
  onSelect,
  clearOnSelect = false,
  initialValue = '',
}: AddressAutocompleteProps) {
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetchAutocomplete(trimmed);
        if (!cancelled) {
          setSuggestions(res);
          setOpen(true);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const handlePick = async (item: PlaceSuggestion) => {
    if (item.lat !== undefined && item.lng !== undefined) {
      const fullLabel = item.secondaryText
        ? `${item.label}, ${item.secondaryText}`
        : item.label;
      onSelect({ address: fullLabel, lat: item.lat, lng: item.lng });
      setQuery(clearOnSelect ? '' : fullLabel);
      setSuggestions([]);
      setOpen(false);
      return;
    }

    // Google Place prediction requires fetching lat/lng details
    setResolvingId(item.id);
    try {
      const details = await fetchPlaceDetails(item.id);
      onSelect(details);
      setQuery(clearOnSelect ? '' : details.address);
      setSuggestions([]);
      setOpen(false);
    } catch {
      // Keep menu open if failed
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="autocomplete-wrap" ref={containerRef}>
      <div className="input-row">
        {loading || resolvingId ? (
          <Loader2 size={18} className="spin" style={{ color: 'var(--accent-taxi)', flexShrink: 0 }} />
        ) : (
          <Search size={18} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        )}
        <input
          id={id}
          type="text"
          className="text-input"
          value={query}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            className="clear-input-btn"
            aria-label="נקה חיפוש"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setOpen(false);
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {open && suggestions.length > 0 && (
        <div className="suggestions-menu" role="listbox">
          {suggestions.map((item) => (
            <button
              key={item.id}
              type="button"
              className="suggestion-item"
              onClick={() => handlePick(item)}
              disabled={resolvingId !== null}
            >
              <MapPin
                size={17}
                style={{ color: 'var(--accent-taxi)', marginTop: 2, flexShrink: 0 }}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="suggestion-main">{item.label}</div>
                {item.secondaryText && <div className="suggestion-sub">{item.secondaryText}</div>}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
