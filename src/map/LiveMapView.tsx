// The only file that imports the map SDK (MapLibre). Swapping to Mapbox means rewriting this
// file and layers.ts; the domain only ever talks to the MapAdapter interface.
import { Camera, GeoJSONSource, Layer, Map } from '@maplibre/maplibre-react-native';
import type { FeatureCollection as GeoFC } from 'geojson';
import { memo, useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ComponentType } from 'react';
import { StyleSheet } from 'react-native';
import type { LayerSink, SinkMapAdapter } from '../adapters/mapAdapter';
import type { Bounds } from '../domain/geo';
import type { LatLng } from '../protocol/messages';
import type { FeatureCollection } from '../domain/geojson';
import {
  clusterBubble,
  clusterCount,
  friendDot,
  friendInitial,
  MAP_STYLE_URL,
  selectionFill,
  selectionOutline,
  trailLine,
} from './layers';
import { MyLocation } from './MyLocation';

// Layer styles are plain style-spec JSON objects (see layers.ts); typed loosely here on purpose.
const StyleLayer = Layer as unknown as ComponentType<Record<string, unknown>>;

type SourcePress = NonNullable<ComponentProps<typeof GeoJSONSource>['onPress']>;
type MapPress = NonNullable<ComponentProps<typeof Map>['onPress']>;
type RegionChange = NonNullable<ComponentProps<typeof Map>['onRegionDidChange']>;

/** Subscribes a leaf component to one source's data. Only this leaf re-renders on updates. */
function useSink(sink: LayerSink<FeatureCollection>): GeoFC {
  const [data, setData] = useState(sink.current);
  useEffect(() => sink.attach(setData), [sink]);
  return data as unknown as GeoFC;
}

const TrailsSource = memo(function TrailsSource({ sink }: { sink: LayerSink<FeatureCollection> }) {
  const data = useSink(sink);
  return (
    <GeoJSONSource id="trails" data={data}>
      <StyleLayer {...trailLine} source="trails" />
    </GeoJSONSource>
  );
});

const SelectionSource = memo(function SelectionSource({ sink }: { sink: LayerSink<FeatureCollection> }) {
  const data = useSink(sink);
  return (
    <GeoJSONSource id="selection" data={data}>
      <StyleLayer {...selectionFill} source="selection" />
      <StyleLayer {...selectionOutline} source="selection" />
    </GeoJSONSource>
  );
});

const FriendsSource = memo(function FriendsSource({
  sink,
  onPress,
}: {
  sink: LayerSink<FeatureCollection>;
  onPress: SourcePress;
}) {
  const data = useSink(sink);
  return (
    <GeoJSONSource id="friends" data={data} cluster clusterRadius={40} clusterMaxZoom={16} onPress={onPress}>
      <StyleLayer {...clusterBubble} source="friends" />
      <StyleLayer {...clusterCount} source="friends" />
      <StyleLayer {...friendDot} source="friends" />
      <StyleLayer {...friendInitial} source="friends" />
    </GeoJSONSource>
  );
});

/** Accepts [west, south, east, north] or [[lng, lat], [lng, lat]]. */
function toBounds(b: unknown): Bounds | null {
  if (!Array.isArray(b)) return null;
  if (b.length === 4 && b.every((n) => typeof n === 'number')) {
    const [w, s, e, n] = b as number[];
    return { sw: { lng: w, lat: s }, ne: { lng: e, lat: n } };
  }
  if (b.length === 2 && Array.isArray(b[0]) && Array.isArray(b[1])) {
    const [[x1, y1], [x2, y2]] = b as [number, number][];
    return {
      sw: { lng: Math.min(x1, x2), lat: Math.min(y1, y2) },
      ne: { lng: Math.max(x1, x2), lat: Math.max(y1, y2) },
    };
  }
  return null;
}

type Props = {
  adapter: SinkMapAdapter;
  /** Where the camera starts; the user's own location when available. */
  center: LatLng;
  onSelect: (userId: string | null) => void;
};

/** Renders once. After that, pins and trails change only through the adapter's sinks. */
export const LiveMapView = memo(function LiveMapView({ adapter, center, onSelect }: Props) {
  const camera = useRef<ComponentRef<typeof Camera>>(null);
  const zoom = useRef(15.3);

  const onRegionDidChange = useCallback<RegionChange>(
    (e) => {
      const ev = e.nativeEvent as { bounds?: unknown; zoom?: number };
      adapter.setBounds(toBounds(ev.bounds));
      if (typeof ev.zoom === 'number') zoom.current = ev.zoom;
    },
    [adapter],
  );

  const onFriendPress = useCallback<SourcePress>(
    (e) => {
      e.stopPropagation?.();
      const ev = e.nativeEvent as { features?: { properties?: Record<string, unknown>; geometry?: { coordinates?: number[] } }[] };
      const feature = ev.features?.[0];
      if (!feature) return;
      if (feature.properties?.cluster) {
        // tap a group bubble → zoom in on it
        const c = feature.geometry?.coordinates;
        if (c) (camera.current as any)?.easeTo?.({ center: [c[0], c[1]], zoom: zoom.current + 2, duration: 400 });
        return;
      }
      const id = feature.properties?.userId;
      if (typeof id === 'string') onSelect(id);
    },
    [onSelect],
  );

  const onMapPress = useCallback<MapPress>(() => onSelect(null), [onSelect]);

  return (
    <Map
      style={StyleSheet.absoluteFill}
      mapStyle={MAP_STYLE_URL}
      compass={false}
      logo={false}
      onRegionDidChange={onRegionDidChange}
      onPress={onMapPress}
    >
      <Camera ref={camera} initialViewState={{ center: [center.lng, center.lat] as [number, number], zoom: 15.3 }} />
      <TrailsSource sink={adapter.trails} />
      <SelectionSource sink={adapter.selection} />
      <FriendsSource sink={adapter.friends} onPress={onFriendPress} />
      <MyLocation />
    </Map>
  );
});
