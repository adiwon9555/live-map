import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { FriendSummary } from './liveStats';

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const ago = (sec: number) => (sec < 60 ? `${sec} s ago` : `${Math.round(sec / 60)} min ago`);

function describe(f: FriendSummary): string {
  switch (f.status) {
    case 'fresh':
      return `Live · updated ${ago(f.ageSec)}`;
    case 'stale':
      return `Updated ${ago(f.ageSec)}`;
    case 'lost':
      return `Last seen ${ago(f.ageSec)}`;
    case 'stationary':
      return f.stationarySince ? `Here since ${time(f.stationarySince)}` : 'Not moving';
    case 'paused':
      return 'Location paused';
  }
}

export const FriendCard = memo(function FriendCard({ friend, onClose }: { friend: FriendSummary; onClose: () => void }) {
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={[styles.avatar, { backgroundColor: friend.color }]}>
        <Text style={styles.initial}>{friend.name.charAt(0)}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.name}>
          {friend.name}
          {friend.lowBattery ? '  🔋 low' : ''}
        </Text>
        <Text style={styles.sub}>
          {describe(friend)} · ±{friend.acc} m
        </Text>
      </View>
      <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
        <Text style={styles.close}>✕</Text>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#fff', fontWeight: '700', fontSize: 16 },
  body: { flex: 1 },
  name: { fontSize: 16, fontWeight: '700', color: '#111827' },
  sub: { fontSize: 13, color: '#4b5563', marginTop: 2 },
  close: { fontSize: 18, color: '#6b7280', paddingHorizontal: 4 },
});
