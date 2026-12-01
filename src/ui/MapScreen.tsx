import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createLiveMap, SESSION_ID } from '../app/createLiveMap';
import type { ConnectionState } from '../adapters/socketClient';
import type { RenderMode } from '../domain/renderScheduler';
import { useInitialLocation } from '../map/useInitialLocation';
import type { LatLng } from '../protocol/messages';
import { LiveMapView } from '../map/LiveMapView';
import { ControlsBar } from './ControlsBar';
import { FriendCard } from './FriendCard';
import { StatsOverlay } from './StatsOverlay';

const BACKGROUND_GRACE_MS = 30_000; // keep the socket for quick app switches (doc §7)

function LiveMapScreen({ origin }: { origin: LatLng }) {
  // Created once. Nothing in here is React state, so live updates never re-render this screen.
  const live = useMemo(() => createLiveMap(25, origin), [origin]);
  const insets = useSafeAreaInsets();

  const [selected, setSelected] = useState<string | null>(null);
  const [friendCount, setFriendCount] = useState(25);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<RenderMode>('scheduled');
  const [connection, setConnection] = useState<ConnectionState>('offline');

  // Low-frequency numbers for the overlay and friend card (≤ 1 Hz)
  const stats = useSyncExternalStore(live.stats.subscribe, live.stats.getSnapshot);

  // Lifecycle: connect + render only while the screen is visible and the app is active.
  const bgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const { socket, scheduler, stats: liveStats } = live;
    const offState = socket.onStateChange(setConnection);
    const resume = () => {
      if (bgTimer.current) clearTimeout(bgTimer.current);
      bgTimer.current = null;
      socket.subscribe(SESSION_ID);
      scheduler.start();
      liveStats.start();
    };
    const pause = () => {
      scheduler.stop();
      liveStats.stop();
      bgTimer.current = setTimeout(() => socket.unsubscribe(SESSION_ID), BACKGROUND_GRACE_MS);
    };
    resume();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? resume() : pause()));
    return () => {
      sub.remove();
      offState();
      if (bgTimer.current) clearTimeout(bgTimer.current);
      scheduler.stop();
      liveStats.stop();
      socket.unsubscribe(SESSION_ID);
    };
  }, [live]);

  const onSelect = useCallback(
    (id: string | null) => {
      setSelected(id);
      live.scheduler.select(id);
    },
    [live],
  );

  const onFriendCount = useCallback(
    (n: number) => {
      setFriendCount(n);
      live.socket.setFriendCount(n);
    },
    [live],
  );

  const onTogglePause = useCallback(() => {
    live.socket.setPaused(!paused);
    setPaused(!paused);
  }, [live, paused]);

  const onBurst = useCallback(() => live.socket.burst(200), [live]);

  const onToggleMode = useCallback(() => {
    const next: RenderMode = mode === 'scheduled' ? 'perMessage' : 'scheduled';
    live.scheduler.setMode(next);
    setMode(next);
  }, [live, mode]);

  const selectedSummary = selected ? stats.friends.get(selected) : undefined;

  return (
    <View style={styles.root}>
      <LiveMapView adapter={live.map} center={origin} onSelect={onSelect} />
      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <StatsOverlay stats={stats} connection={connection} mode={mode} />
      </View>
      <View style={[styles.bottom, { bottom: insets.bottom + 8 }]} pointerEvents="box-none">
        {selectedSummary && <FriendCard friend={selectedSummary} onClose={() => onSelect(null)} />}
        <ControlsBar
          friendCount={friendCount}
          paused={paused}
          mode={mode}
          onFriendCount={onFriendCount}
          onTogglePause={onTogglePause}
          onBurst={onBurst}
          onToggleMode={onToggleMode}
        />
      </View>
    </View>
  );
}

/** Waits for a first location fix (or a short timeout) so the map and the crowd start where the user is. */
export function MapScreen() {
  const origin = useInitialLocation();
  if (!origin) {
    return (
      <View style={[styles.root, styles.loading]}>
        <ActivityIndicator />
      </View>
    );
  }
  return <LiveMapScreen origin={origin} />;
}

const styles = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center' },
  root: { flex: 1, backgroundColor: '#eef0f2' },
  top: { position: 'absolute', left: 12, right: 12 },
  bottom: { position: 'absolute', left: 12, right: 12, gap: 8 },
});
