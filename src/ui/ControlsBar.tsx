import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RenderMode } from '../domain/renderScheduler';

const COUNTS = [10, 25, 50, 100];

type Props = {
  friendCount: number;
  paused: boolean;
  mode: RenderMode;
  onFriendCount: (n: number) => void;
  onTogglePause: () => void;
  onBurst: () => void;
  onToggleMode: () => void;
};

export const ControlsBar = memo(function ControlsBar(p: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Friends</Text>
        <View style={styles.segment}>
          {COUNTS.map((n) => (
            <Pressable
              key={n}
              onPress={() => p.onFriendCount(n)}
              style={[styles.seg, p.friendCount === n && styles.segOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: p.friendCount === n }}
            >
              <Text style={[styles.segText, p.friendCount === n && styles.segTextOn]}>{n}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.row}>
        <Button title={p.paused ? 'Resume' : 'Pause'} onPress={p.onTogglePause} />
        <Button title="Burst ×200" onPress={p.onBurst} />
        <Button
          title={p.mode === 'scheduled' ? 'Redraw per message: off' : 'Redraw per message: ON'}
          onPress={p.onToggleMode}
          active={p.mode === 'perMessage'}
        />
      </View>
    </View>
  );
});

function Button({ title, onPress, active }: { title: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.btn, active && styles.btnActive, pressed && styles.pressed]}
      accessibilityRole="button"
    >
      <Text style={[styles.btnText, active && styles.btnTextActive]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 14,
    padding: 10,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', width: 56 },
  segment: { flexDirection: 'row', flex: 1, backgroundColor: '#f3f4f6', borderRadius: 10, padding: 2 },
  seg: { flex: 1, paddingVertical: 6, borderRadius: 8, alignItems: 'center' },
  segOn: { backgroundColor: '#111827' },
  segText: { fontSize: 13, color: '#374151', fontWeight: '600' },
  segTextOn: { color: '#fff' },
  btn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
  },
  btnActive: { backgroundColor: '#fee2e2' },
  pressed: { opacity: 0.6 },
  btnText: { fontSize: 12, fontWeight: '600', color: '#111827', textAlign: 'center' },
  btnTextActive: { color: '#b91c1c' },
});
