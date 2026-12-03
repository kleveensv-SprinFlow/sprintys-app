import { Tabs } from 'expo-router';
import { AthleteTabBar } from '../../../src/features/athlete/components/AthleteTabBar';

/** The four athlete tabs. Detail screens live in the stack above (../_layout.tsx) so they push and swipe back natively. */
export default function AthleteTabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <AthleteTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="nutrition" />
      <Tabs.Screen name="message" />
    </Tabs>
  );
}
