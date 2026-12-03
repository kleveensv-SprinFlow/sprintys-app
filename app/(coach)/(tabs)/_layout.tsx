import { Tabs } from 'expo-router';
import { CoachTabBar } from '../../../src/features/coach/components/CoachTabBar';

/** The four coach tabs. Detail screens live in the stack above (../_layout.tsx) so they push and swipe back natively. */
export default function CoachTabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <CoachTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="group" />
      <Tabs.Screen name="calendar" />
      {/* Sprinty takes the full screen: no tab bar over the conversation */}
      <Tabs.Screen name="chat" options={{ tabBarStyle: { display: 'none' } }} />
    </Tabs>
  );
}
