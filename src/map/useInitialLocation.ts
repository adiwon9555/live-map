import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { config } from '../config';
import type { LatLng } from '../protocol/messages';

const FIX_TIMEOUT_MS = 6000;

/**
 * Resolves once to where the user is, so the camera and the simulated crowd start there.
 * Falls back to the demo venue if permission is denied or no fix arrives in time.
 * Returns null while waiting.
 */
export function useInitialLocation(): LatLng | null {
  const [origin, setOrigin] = useState<LatLng | null>(null);

  useEffect(() => {
    let cancelled = false;
    const done = (p: LatLng) => {
      if (!cancelled) setOrigin((prev) => prev ?? p);
    };
    const timer = setTimeout(() => done(config.venue), FIX_TIMEOUT_MS);

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return done(config.venue);
      const last = await Location.getLastKnownPositionAsync();
      if (last) return done({ lat: last.coords.latitude, lng: last.coords.longitude });
      const cur = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      done({ lat: cur.coords.latitude, lng: cur.coords.longitude });
    })().catch(() => done(config.venue));

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  return origin;
}
