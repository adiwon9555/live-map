// "You are here" marker: a blue arrow that points where the phone is facing.
// Position comes from GPS, direction from the compass (falls back to GPS course while moving).
import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import type { Feature, Point } from 'geojson';
import { memo, useEffect, useState, type ComponentType } from 'react';
import { myAccuracy, myArrow } from './layers';

const StyleLayer = Layer as unknown as ComponentType<Record<string, unknown>>;
const ARROW_IMAGE = require('../../assets/user-arrow.png');

type Me = { lng: number; lat: number; accuracy: number; heading: number };

function useMyLocation(): Me | null {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let cancelled = false;
    const subs: Location.LocationSubscription[] = [];
    let compass = -1; // -1 = no compass reading yet
    let course = -1; // GPS direction of travel

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted' || cancelled) return;

      const position = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 2, timeInterval: 1000 },
        (loc) => {
          const c = loc.coords.heading;
          if (typeof c === 'number' && c >= 0) course = c;
          setMe((prev) => ({
            lng: loc.coords.longitude,
            lat: loc.coords.latitude,
            accuracy: loc.coords.accuracy ?? 0,
            heading: compass >= 0 ? compass : course >= 0 ? course : (prev?.heading ?? 0),
          }));
        },
      );
      if (cancelled) return position.remove();
      subs.push(position);

      const heading = await Location.watchHeadingAsync((h) => {
        const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
        if (deg < 0) return;
        compass = deg;
        setMe((prev) => (prev ? { ...prev, heading: deg } : prev));
      });
      if (cancelled) return heading.remove();
      subs.push(heading);
    })().catch(() => {
      // permission/sensor unavailable (e.g. simulator without a compass) → just no arrow
    });

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
    };
  }, []);

  return me;
}

export const MyLocation = memo(function MyLocation() {
  const me = useMyLocation();
  if (!me) return null;

  const data: Feature<Point> = {
    type: 'Feature',
    properties: { heading: me.heading, accuracy: me.accuracy },
    geometry: { type: 'Point', coordinates: [me.lng, me.lat] },
  };

  return (
    <>
      <Images images={{ 'my-arrow': ARROW_IMAGE }} />
      <GeoJSONSource id="me" data={data}>
        <StyleLayer {...myAccuracy} source="me" />
        <StyleLayer {...myArrow} source="me" />
      </GeoJSONSource>
    </>
  );
});
