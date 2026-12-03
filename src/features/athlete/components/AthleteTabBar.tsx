import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, Platform, LayoutChangeEvent } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GlassTabBarBackground } from '../../../shared/components/GlassTabBarBackground';
import { useTabBarStore } from '../../../shared/hooks/useTabBarSpace';
import { useTheme, universalColors } from '../../../core/theme';
import { tourRef } from '../../onboarding/tourRegistry';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

interface TabConfig {
  name: string;
  label: string;
  /** Outline icon at rest, filled icon when selected (iOS convention, same on Android). */
  icon: IoniconName;
  iconActive: IoniconName;
}

const ATHLETE_TABS: Record<string, TabConfig> = {
  index: { name: 'index', label: 'Accueil', icon: 'home-outline', iconActive: 'home' },
  calendar: { name: 'calendar', label: 'Séances', icon: 'calendar-clear-outline', iconActive: 'calendar-clear' },
  nutrition: { name: 'nutrition', label: 'Nutrition', icon: 'restaurant-outline', iconActive: 'restaurant' },
  message: { name: 'message', label: 'Messages', icon: 'chatbubble-outline', iconActive: 'chatbubble' },
};

/** Floating capsule: margin to the screen edges and height of the bar itself. */
const SIDE = 16;
const BAR_HEIGHT = 64;
const LENS_INSET = 5;

const TabItem = ({
  tab,
  isFocused,
  onPress,
  onLongPress,
  badgeCount,
}: {
  tab: TabConfig;
  isFocused: boolean;
  onPress: () => void;
  onLongPress: () => void;
  badgeCount?: number;
}) => {
  const theme = useTheme();
  const scale = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
    // Small press bounce on the icon only (the lens does the travelling)
    Animated.sequence([
      Animated.timing(scale, { toValue: 0.86, duration: 70, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
    ]).start();
    onPress();
  };

  const color = isFocused ? theme.colors.sprintyBlue : theme.colors.accentSecondary;

  return (
    <Pressable
      ref={tourRef(`athlete.tab.${tab.name}`)}
      accessibilityRole="tab"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={badgeCount ? `${tab.label}, ${badgeCount} non lus` : tab.label}
      testID={`tab-${tab.name}`}
      onPress={handlePress}
      onLongPress={onLongPress}
      style={styles.tabButton}
      android_ripple={{ color: universalColors.accentMuted, borderless: true, radius: 36 }}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={isFocused ? tab.iconActive : tab.icon} size={24} color={color} />
        {!!badgeCount && badgeCount > 0 && (
          <View style={[styles.badge, { backgroundColor: theme.colors.error, borderColor: theme.colors.surface }]}>
            <Text style={[styles.badgeText, { color: theme.colors.onAccent }]}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
          </View>
        )}
      </Animated.View>
      <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>
        {tab.label}
      </Text>
    </Pressable>
  );
};

export const AthleteTabBar: React.FC<BottomTabBarProps> = ({ state, descriptors, navigation }) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const currentRoute = state.routes[state.index];
  const focusedOptions = descriptors[currentRoute?.key]?.options;
  const setTabBarHeight = useTabBarStore((s) => s.setHeight);

  const visibleRoutes = state.routes.filter((r) => ATHLETE_TABS[r.name]);
  const focusedSlot = Math.max(0, visibleRoutes.findIndex((r) => r.key === currentRoute?.key));
  const bottom = Math.max(insets.bottom, 12);

  // Lens that slides under the selected tab (one indicator, spring like iOS)
  const [tabWidth, setTabWidth] = useState(0);
  const lensX = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  useEffect(() => {
    if (!tabWidth) return;
    const to = focusedSlot * tabWidth;
    if (!placed.current) {
      lensX.setValue(to);
      placed.current = true;
    } else {
      Animated.spring(lensX, { toValue: to, friction: 9, tension: 90, useNativeDriver: true }).start();
    }
  }, [focusedSlot, tabWidth]);

  const onListLayout = (e: LayoutChangeEvent) => {
    if (visibleRoutes.length) setTabWidth(e.nativeEvent.layout.width / visibleRoutes.length);
  };

  // Fetch des non-lus
  const [unreadCount, setUnreadCount] = React.useState(0);

  React.useEffect(() => {
    const fetchUnreads = async () => {
      try {
        const { supabase } = require('../../../services/supabase');
        const { useAuthStore } = require('../../../store/authStore');
        const { chatService } = require('../../../services/chatService');
        const user = useAuthStore.getState().user;
        if (!user?.id) return;

        const { data } = await supabase
          .from('team_members')
          .select('team_id, status, teams ( coach_id )')
          .eq('user_id', user.id)
          .eq('status', 'approved')
          .maybeSingle();

        if (data && data.teams) {
          const t = Array.isArray(data.teams) ? data.teams[0] : data.teams;
          const summary = await chatService.getAthleteGroupDiscussions(data.team_id, t.coach_id);
          let count = 0;
          if (summary?.team?.unread_count) count += summary.team.unread_count;
          if (summary?.coach?.unread_count) count += summary.coach.unread_count;
          setUnreadCount(count);
        } else {
          setUnreadCount(0);
        }
      } catch (e) {
        // fail silently
      }
    };

    fetchUnreads();
  }, [state.index]);

  if ((focusedOptions?.tabBarStyle as { display?: string } | undefined)?.display === 'none') {
    return null;
  }

  return (
    // Floating frosted capsule; screens pad their content with useTabBarSpace()
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom }]}
      onLayout={(e) => setTabBarHeight(e.nativeEvent.layout.height + bottom)}
    >
      <View style={[styles.capsule, { borderColor: theme.colors.glassBorder }]} accessibilityRole="tablist">
        <GlassTabBarBackground />
        <View style={styles.tabList} onLayout={onListLayout}>
          {tabWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.lens,
                { width: tabWidth - LENS_INSET * 2, backgroundColor: theme.colors.sprintyMuted, transform: [{ translateX: lensX }] },
              ]}
            />
          )}
          {visibleRoutes.map((route) => {
            const tabConfig = ATHLETE_TABS[route.name];
            const isFocused = route.key === currentRoute?.key;

            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name);
            };
            const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

            return (
              <TabItem
                key={route.key}
                tab={tabConfig}
                isFocused={isFocused}
                onPress={onPress}
                onLongPress={onLongPress}
                badgeCount={route.name === 'message' ? unreadCount : 0}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: SIDE,
    right: SIDE,
  },
  capsule: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    // No shadow/elevation: under a translucent bar it shows through as a grey band (and overflow clips it on iOS)
    backgroundColor: 'transparent',
  },
  tabList: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  lens: {
    position: 'absolute',
    left: LENS_INSET,
    top: LENS_INSET,
    bottom: LENS_INSET,
    borderRadius: (BAR_HEIGHT - LENS_INSET * 2) / 2,
  },
  tabButton: {
    flex: 1,
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    borderRadius: 10,
    borderWidth: 1.5,
    minWidth: 19,
    height: 19,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
});
