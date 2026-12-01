import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ConnectionState } from '../adapters/socketClient';
import type { RenderMode } from '../domain/renderScheduler';
import type { StatsSnapshot } from './liveStats';

type Props = { stats: StatsSnapshot; connection: ConnectionState; mode: RenderMode };

/** Proves the design: messages in can exceed map updates out, and idle means zero updates. */
export const StatsOverlay = memo(function StatsOverlay({ stats, connection, mode }: Props) {
  const c = stats.counts;
  return (
    <View style={styles.card}>
      {connection !== 'connected' && (
        <Text style={styles.banner}>{connection === 'reconnecting' ? 'Reconnecting…' : 'Offline'}</Text>
      )}
      <View style={styles.row}>
        <Metric label="msgs in /s" value={stats.msgsPerSec} />
        <Metric label="map updates /s" value={stats.mapUpdatesPerSec} highlight={mode === 'perMessage'} />
        <Metric label="JS fps" value={stats.jsFps} />
      </View>
      <View style={styles.row}>
        <Dot color="#22c55e" text={`${c.fresh} live`} />
        <Dot color="#a3a3a3" text={`${c.stale} stale`} />
        <Dot color="#525252" text={`${c.lost} lost`} />
        <Dot color="#3b82f6" text={`${c.stationary} still`} />
        <Text style={styles.small}>late fixes {stats.lateFixes}</Text>
      </View>
    </View>
  );
});

function Metric({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <View style={styles.metric}>
      <Text style={[styles.value, highlight && styles.warn]}>{value}</Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

function Dot({ color, text }: { color: string; text: string }) {
  return (
    <View style={styles.dotRow}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.small}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  banner: { color: '#b45309', fontWeight: '600', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  metric: { alignItems: 'center', flex: 1 },
  value: { fontSize: 22, fontWeight: '700', color: '#111827', fontVariant: ['tabular-nums'] },
  warn: { color: '#dc2626' },
  label: { fontSize: 11, color: '#6b7280' },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  small: { fontSize: 12, color: '#374151' },
});
