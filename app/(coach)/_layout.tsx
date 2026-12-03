import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { universalColors } from '../../src/core/theme';

/**
 * Coach area: a native stack with the tabs at its root.
 * Detail screens (athlete, day, week, analysis, profile, Sprinty memory) are pushed on top:
 * slide from the right and edge swipe back on iOS, slide from the right and system back (predictive back) on Android.
 */
export default function CoachLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // Opaque: a transparent screen would show the one below during the push
        contentStyle: { backgroundColor: universalColors.backdrop },
        animation: Platform.OS === 'android' ? 'slide_from_right' : 'default',
        gestureEnabled: true,
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="analyze" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="week" />
      <Stack.Screen name="sprinty-memory" />
      <Stack.Screen name="day/[date]" />
      <Stack.Screen name="athlete/[id]" />
      <Stack.Screen name="athlete/[id]/calendar" />
      <Stack.Screen name="athlete/[id]/performance" />
      <Stack.Screen name="athlete/[id]/day/[date]" />
    </Stack>
  );
}
