import React from 'react';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useCoachStore } from '../../../store/coach/coachStore';
import { CapsuleTab, CapsuleTabBar } from '../../../shared/components/CapsuleTabBar';

const COACH_TABS: Record<string, CapsuleTab> = {
  index: { name: 'index', label: 'Accueil', icon: 'grid-outline', iconActive: 'grid' },
  group: { name: 'group', label: 'Équipe', icon: 'people-outline', iconActive: 'people' },
  calendar: { name: 'calendar', label: 'Calendrier', icon: 'calendar-clear-outline', iconActive: 'calendar-clear' },
  chat: { name: 'chat', label: 'Sprinty', icon: 'flash-outline', iconActive: 'flash' },
};

export const CoachTabBar: React.FC<BottomTabBarProps> = (props) => {
  // Pending join requests show on the Team tab
  const pendingCount = useCoachStore((s) => s.pendingMembers.length);
  return <CapsuleTabBar {...props} tabs={COACH_TABS} badges={{ group: pendingCount }} tourPrefix="coach" />;
};
