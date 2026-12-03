import React, { useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../core/theme';
import { PressableScale } from '../../../shared/components/PressableScale';

export type RunStripState = 'default' | 'done' | 'now' | 'todo';

export interface RunStripItem {
  distance: number;
  /** Small text above the bar (a chrono, « à toi »…) */
  top?: string;
  state?: RunStripState;
}

export interface RunStripGap {
  label: string;
  /** Rest between series: shown in amber */
  long?: boolean;
}

interface RunStripProps {
  items: RunStripItem[];
  /** One entry between two bars (length = items.length - 1); null hides it */
  gaps?: (RunStripGap | null)[];
  /** Index of the bar being edited: the others are dimmed */
  selectedIndex?: number | null;
  onPressItem?: (index: number) => void;
  /** Accessible name of a bar */
  labelFor?: (index: number) => string;
  /** Tallest bar, in px */
  maxBarHeight?: number;
}

/** Bars are proportional to the distance, never shorter than this share of the tallest */
const MIN_RATIO = 0.3;

/**
 * Runs of a block as bars, each one as tall as its distance, with the rest between them.
 * Shared by the coach builder (edit a run by touching it) and the athlete session (progress, chrono entry).
 * Drawn with plain views so it looks the same on Android and iOS.
 */
export const RunStrip: React.FC<RunStripProps> = ({
  items,
  gaps,
  selectedIndex = null,
  onPressItem,
  labelFor,
  maxBarHeight = 64,
}) => {
  const theme = useTheme();
  const distances = items.map((i) => i.distance);
  const max = Math.max(...distances, 1);
  const ratio = (d: number) => Math.max(MIN_RATIO, d / max);
  const many = items.length > 8;

  const colorFor = (state: RunStripState = 'default') => {
    switch (state) {
      case 'done':
        return theme.colors.success;
      case 'todo':
        return theme.colors.border;
      default:
        return theme.colors.sprintyBlue;
    }
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEnabled={many}
      contentContainerStyle={[styles.row, !many && styles.rowFill]}
    >
      {items.map((item, i) => {
        const dimmed = selectedIndex !== null && selectedIndex !== i;
        const bar = (
          <View style={[styles.col, many ? styles.colFixed : styles.colFlex, dimmed && styles.dimmed]}>
            <Text style={[styles.top, { color: item.state === 'done' ? theme.colors.success : theme.colors.textSecondary }]} numberOfLines={1}>
              {item.top ?? ' '}
            </Text>
            <Bar
              height={Math.round(maxBarHeight * ratio(item.distance))}
              color={colorFor(item.state)}
              ring={item.state === 'now' || selectedIndex === i ? theme.colors.sprintyMuted : undefined}
            />
            <Text style={[styles.dist, { color: theme.colors.text }]} numberOfLines={1}>
              {item.distance}
            </Text>
          </View>
        );
        const gap = gaps?.[i];
        return (
          <React.Fragment key={i}>
            {onPressItem ? (
              <PressableScale
                haptic="selection"
                activeScale={0.94}
                onPress={() => onPressItem(i)}
                accessibilityRole="button"
                accessibilityLabel={labelFor ? labelFor(i) : `Course ${i + 1}, ${item.distance} mètres`}
                accessibilityState={{ selected: selectedIndex === i }}
                containerStyle={many ? undefined : styles.pressFlex}
                style={styles.pressInner}
              >
                {bar}
              </PressableScale>
            ) : (
              <View style={many ? undefined : styles.pressFlex} accessible accessibilityLabel={labelFor ? labelFor(i) : `Course ${i + 1}, ${item.distance} mètres`}>
                {bar}
              </View>
            )}
            {i < items.length - 1 && gap ? (
              <View
                style={[
                  styles.gap,
                  { backgroundColor: gap.long ? theme.colors.warning + '33' : theme.colors.surfaceLight },
                ]}
              >
                <Text style={[styles.gapText, { color: gap.long ? theme.colors.text : theme.colors.textSecondary }]}>{gap.label}</Text>
              </View>
            ) : null}
          </React.Fragment>
        );
      })}
    </ScrollView>
  );
};

/** Grows to its height when it appears or when its distance changes. */
const Bar: React.FC<{ height: number; color: string; ring?: string }> = ({ height, color, ring }) => {
  const h = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(h, { toValue: height, useNativeDriver: false, speed: 18, bounciness: 6 }).start();
  }, [height, h]);
  return (
    <View style={[styles.ringBox, ring ? { backgroundColor: ring } : null]}>
      <Animated.View style={[styles.bar, { height: h, backgroundColor: color }]} />
    </View>
  );
};

/** Mini version for block lists: shape only, no labels. */
export const RunStripMini: React.FC<{ distances: number[]; color?: string }> = ({ distances, color }) => {
  const theme = useTheme();
  if (distances.length < 2) return null;
  const max = Math.max(...distances);
  const ratio = (d: number) => Math.max(MIN_RATIO, d / max);
  return (
    <View style={styles.mini} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {distances.slice(0, 30).map((d, i) => (
        <View
          key={i}
          style={[styles.miniBar, { height: `${Math.round(100 * ratio(d))}%`, backgroundColor: color ?? theme.colors.sprintyBlue }]}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { alignItems: 'flex-end', gap: 4, paddingTop: 2 },
  rowFill: { flexGrow: 1 },
  pressFlex: { flex: 1, maxWidth: 56 },
  pressInner: { alignItems: 'stretch' },
  col: { alignItems: 'center', gap: 4 },
  colFlex: { flex: 1 },
  colFixed: { width: 30 },
  dimmed: { opacity: 0.35 },
  top: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dist: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ringBox: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end', borderRadius: 9, padding: 3 },
  bar: { alignSelf: 'stretch', borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
  gap: { alignSelf: 'center', borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2, marginBottom: 14 },
  gapText: { fontSize: 9.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  mini: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 16, marginTop: 6, maxWidth: 220 },
  miniBar: { flex: 1, maxWidth: 14, borderRadius: 2, opacity: 0.55 },
});
