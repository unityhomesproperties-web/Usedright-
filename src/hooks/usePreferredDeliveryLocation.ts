import { useCallback, useEffect, useState } from 'react';
import { matchCanonicalNigerianState } from '../utils/nigerianStates';

export interface PreferredDeliveryLocation {
  state: string;
  city: string;
  suggestionsEnabled: boolean;
  confirmed: boolean;
}

const STORAGE_KEY = 'urplug_preferred_delivery_location_v1';
const SYNC_EVENT = 'urplug:preferred-location-changed';

function readStoredLocation(): PreferredDeliveryLocation | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PreferredDeliveryLocation>;
    const canonical = matchCanonicalNigerianState(parsed.state);
    if (!canonical) return null;
    return {
      state: canonical,
      city: typeof parsed.city === 'string' ? parsed.city : '',
      suggestionsEnabled: parsed.suggestionsEnabled ?? true,
      confirmed: Boolean(parsed.confirmed),
    };
  } catch {
    return null;
  }
}

export function getGlobalPreferredDeliveryLocation(): PreferredDeliveryLocation {
  if (typeof window === 'undefined') {
    return { state: 'Lagos State', city: '', suggestionsEnabled: true, confirmed: false };
  }
  return (
    readStoredLocation() || {
      state: 'Lagos State',
      city: '',
      suggestionsEnabled: true,
      confirmed: false,
    }
  );
}

export function setGlobalPreferredDeliveryLocation(
  next: PreferredDeliveryLocation,
  persistToServer = false
) {
  const canonical = matchCanonicalNigerianState(next.state) || 'Lagos State';
  const normalized: PreferredDeliveryLocation = {
    state: canonical,
    city: (next.city || '').trim(),
    suggestionsEnabled: next.suggestionsEnabled ?? true,
    confirmed: true,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: normalized }));

  if (persistToServer) {
    void fetch('/api/customer/delivery-preferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        preferredDeliveryState: normalized.state,
        preferredDeliveryCity: normalized.city || null,
        locationSuggestionsEnabled: normalized.suggestionsEnabled,
      }),
    }).catch(() => {
      // Non-fatal for offline/guest mode
    });
  }
}

export function usePreferredDeliveryLocation(isAuthenticated?: boolean) {
  const [location, setLocation] = useState<PreferredDeliveryLocation>(() =>
    getGlobalPreferredDeliveryLocation()
  );

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<PreferredDeliveryLocation>).detail;
      if (detail?.state) setLocation(detail);
    };
    window.addEventListener(SYNC_EVENT, handler);
    return () => window.removeEventListener(SYNC_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    fetch('/api/customer/delivery-preferences', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.preferredDeliveryState) return;
        const canonical = matchCanonicalNigerianState(data.preferredDeliveryState);
        if (!canonical) return;
        const next: PreferredDeliveryLocation = {
          state: canonical,
          city: data.preferredDeliveryCity || '',
          suggestionsEnabled: data.locationSuggestionsEnabled ?? true,
          confirmed: Boolean(data.preferredLocationConfirmedAt),
        };
        setLocation(next);
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const updateLocation = useCallback(
    (patch: Partial<PreferredDeliveryLocation>, syncServer = Boolean(isAuthenticated)) => {
      const current = getGlobalPreferredDeliveryLocation();
      const next: PreferredDeliveryLocation = {
        ...current,
        ...patch,
        state: matchCanonicalNigerianState(patch.state || current.state) || current.state,
        confirmed: true,
      };
      setLocation(next);
      setGlobalPreferredDeliveryLocation(next, syncServer);
    },
    [isAuthenticated]
  );

  return { location, updateLocation };
}

/**
 * Explicitly invoked reverse-geocode flow ONLY on user button click.
 * Never persists raw GPS coordinates.
 */
export async function detectApproximateNigerianLocation(): Promise<{
  ok: boolean;
  state?: string;
  city?: string;
  approximateLabel?: string;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return { ok: false, error: 'Location detection is not supported on this browser.' };
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const resp = await fetch('/api/location/reverse-geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            }),
          });
          if (!resp.ok) {
            resolve({ ok: false, error: 'Could not determine your state right now.' });
            return;
          }
          const data = await resp.json();
          if (!data.inNigeria || !data.state) {
            resolve({
              ok: false,
              error: 'Your device appears outside Nigeria. Please select a Nigerian delivery state manually.',
            });
            return;
          }
          resolve({
            ok: true,
            state: data.state,
            city: data.city || '',
            approximateLabel: data.approximateLabel || data.state,
          });
        } catch {
          resolve({ ok: false, error: 'Network error while detecting approximate location.' });
        }
      },
      () => {
        resolve({
          ok: false,
          error: 'Location permission declined. Please pick your delivery state from the list.',
        });
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
    );
  });
}
