import React from 'react';
import { Animated, View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../core/theme';
import { Feather } from '@expo/vector-icons';
import { glassSurface } from '../../core/glass';
import { FrostedBar } from './FrostedBar';
import { PressableScale } from './PressableScale';

interface HeaderProps {
  title: string;
  rightComponent?: React.ReactNode;
  showBackButton?: boolean;
  onBackPress?: () => void;
  /** Tab roots: big left-aligned title (iOS large title). Pushed screens keep a centered title. */
  large?: boolean;
  /** Scroll position of the content below: the frosted bar fades in once content slides under it. */
  scrollY?: Animated.Value;
  /**
   * Pushed screens with a <LargeTitle> at the top of their content: the centered title stays hidden
   * until the large one has scrolled under the bar (iOS large title collapse, drawn by us so Android matches).
   */
  collapsible?: boolean;
}

/** Scroll offset at which the large title has slid under the bar. */
const COLLAPSE_START = 24;
const COLLAPSE_END = 40;

export const Header: React.FC<HeaderProps> = ({ title, rightComponent, showBackButton, onBackPress, large, scrollY, collapsible }) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  // Transparent over the glows at rest (no white band); frosted only when content is under it
  const barOpacity = scrollY
    ? scrollY.interpolate({ inputRange: [0, 16], outputRange: [0, 1], extrapolate: 'clamp' })
    : 0;
  const titleOpacity =
    collapsible && scrollY
      ? scrollY.interpolate({ inputRange: [COLLAPSE_START, COLLAPSE_END], outputRange: [0, 1], extrapolate: 'clamp' })
      : 1;

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 16) + 6 }]}>
      <FrostedBar opacity={barOpacity} />

      {large ? (
        <View style={styles.largeRow}>
          <Text style={[styles.largeTitle, { color: theme.colors.text }]} numberOfLines={1}>
            {title}
          </Text>
          {rightComponent}
        </View>
      ) : (
        <View style={styles.row}>
          <View style={styles.side}>
            {showBackButton && (
              <PressableScale onPress={onBackPress} haptic="selection" hitSlop={8} style={[styles.backButton, glassSurface]} accessibilityRole="button" accessibilityLabel="Retour">
                <Feather name="chevron-left" size={22} color={theme.colors.text} />
              </PressableScale>
            )}
          </View>
          <Animated.Text
            style={[styles.title, { color: theme.colors.text, opacity: titleOpacity }]}
            numberOfLines={1}
            // The large title already announces the screen; avoid reading it twice
            importantForAccessibility={collapsible ? 'no' : 'auto'}
            accessibilityElementsHidden={collapsible}
          >
            {title}
          </Animated.Text>
          <View style={[styles.side, styles.sideRight]}>{rightComponent}</View>
        </View>
      )}
    </View>
  );
};

/** Large title at the top of a pushed screen's scroll content, paired with <Header collapsible />. */
export const LargeTitle: React.FC<{ title: string; subtitle?: string; style?: StyleProp<ViewStyle> }> = ({ title, subtitle, style }) => {
  const theme = useTheme();
  return (
    <View style={[styles.largeBlock, style]}>
      <Text style={[styles.largeBlockTitle, { color: theme.colors.text }]} numberOfLines={2} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={[styles.largeSubtitle, { color: theme.colors.textSecondary }]}>{subtitle}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 10,
    paddingHorizontal: 16,
    zIndex: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
  },
  side: {
    minWidth: 76,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sideRight: {
    justifyContent: 'flex-end',
  },
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  largeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    minHeight: 44,
  },
  largeTitle: {
    flex: 1,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.8,
    marginRight: 12,
  },
  largeBlock: {
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  largeBlockTitle: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  largeSubtitle: {
    fontSize: 15,
    marginTop: 2,
  },
});
